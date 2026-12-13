import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// The real transport, so rate limits and cooldowns behave as in production.
vi.unmock("@/lib/github-request");

// A tiny stand-in for the Next data cache: a value is kept only when the
// cached function resolves, which is how unstable_cache behaves.
const { dataCache, redis } = vi.hoisted(() => ({
  dataCache: new Map<string, unknown>(),
  redis: new Map<string, unknown>(),
}));

vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => Promise<unknown>, keys: string[]) => async () => {
    const key = keys.join("|");
    if (dataCache.has(key)) return dataCache.get(key);
    const value = await fn();
    dataCache.set(key, value);
    return value;
  },
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({ in: () => Promise.resolve({ data: [], error: null }) }),
    }),
  },
}));
vi.mock("@/lib/metrics-cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/metrics-cache")>()),
  cacheGet: vi.fn(async (key: string) => redis.get(key) ?? null),
  cacheGetMany: vi.fn(async (keys: string[]) =>
    keys.map((k) => redis.get(k) ?? null)
  ),
  cacheSet: vi.fn(async (key: string, value: unknown) => {
    redis.set(key, value);
  }),
  cacheDelete: vi.fn(async (key: string) => {
    redis.delete(key);
  }),
}));
vi.mock("@/lib/leaderboard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/leaderboard")>()),
  getLeaderboardData: vi.fn(),
}));

import {
  filterLeaderboardByLanguage,
  getLeaderboardData,
  type LeaderboardEntry,
  type LeaderboardPayload,
} from "@/lib/leaderboard";
import { resetGitHubRequestState } from "@/lib/github-request";
import { LEADERBOARD_LANGUAGES } from "@/lib/leaderboard-languages";
import { GET } from "@/app/api/leaderboard/route";

function entry(id: string, rank: number): LeaderboardEntry {
  return {
    id,
    rank,
    username: id,
    avatarUrl: "",
    profileUrl: "",
    streak: 0,
    commits: 10 - rank,
    prs: 0,
    score: 10 - rank,
    isSponsor: false,
  };
}

function board(...ids: string[]): LeaderboardPayload {
  const rows = () => ids.map((id, i) => entry(id, i + 1));
  return {
    generatedAt: new Date().toISOString(),
    refreshSeconds: 3600,
    leaders: { streak: rows(), commits: rows(), prs: rows() },
  };
}

const json = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
const match = () => json({ items: [{ full_name: "x/y" }] });
const noMatch = () => json({ items: [] });
const rateLimited = () =>
  json({ message: "API rate limit exceeded" }, 403, {
    "x-ratelimit-remaining": "0",
    "x-ratelimit-reset": String(Math.ceil(Date.now() / 1000) + 60),
  });
const serverError = () => json({ message: "Server Error" }, 502);
const timeout = () =>
  Promise.reject(new DOMException("The operation timed out.", "TimeoutError"));

/** Answers each player's search with the handler named for them. */
function github(byUser: Record<string, () => Response | Promise<Response>>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const user = /user:([^ +]+)/.exec(decodeURIComponent(String(url)))![1];
      return byUser[user]();
    })
  );
}

const names = (p: LeaderboardPayload) =>
  p.leaders.commits.map((e) => `${e.rank}:${e.username}`);
// What the fix adds: how many players could not be checked.
const unchecked = (p: LeaderboardPayload) =>
  (p as LeaderboardPayload & { uncheckedPlayers?: number }).uncheckedPlayers ??
  0;

let lang = 0;
// A language per test, so GitHub responses stored by earlier tests don't apply.
// Only listed languages are accepted (see leaderboard-languages.ts).
const nextLang = () =>
  LEADERBOARD_LANGUAGES[lang++ % LEADERBOARD_LANGUAGES.length].value;

beforeEach(() => {
  dataCache.clear();
  redis.clear();
  resetGitHubRequestState();
  vi.mocked(getLeaderboardData).mockReset();
});

describe("filterLeaderboardByLanguage input", () => {
  it("never sends an unlisted language to GitHub", async () => {
    const fetchSpy = vi.fn(async () => match());
    vi.stubGlobal("fetch", fetchSpy);
    const input = board("alice", "bob");
    const out = await filterLeaderboardByLanguage(
      input,
      "python is:private payments in:name"
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(names(out)).toEqual(names(input));
  });
});

describe("filterLeaderboardByLanguage searches public repositories only", () => {
  it("adds is:public, since the search can run with the player's own token", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(decodeURIComponent(String(url)));
        return match();
      })
    );
    await filterLeaderboardByLanguage(board("alice"), nextLang());
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) expect(url).toMatch(/is:public/);
  });
});

describe("filterLeaderboardByLanguage when GitHub can't answer", () => {
  it("keeps a player whose search finds a repository", async () => {
    github({ alice: match });
    const out = await filterLeaderboardByLanguage(board("alice"), nextLang());
    expect(names(out)).toEqual(["1:alice"]);
    expect(unchecked(out)).toBe(0);
  });

  it("drops a confirmed mismatch without flagging it", async () => {
    github({ alice: match, bob: noMatch });
    const out = await filterLeaderboardByLanguage(
      board("bob", "alice"),
      nextLang()
    );
    expect(names(out)).toEqual(["1:alice"]);
    expect(unchecked(out)).toBe(0);
  });

  it("treats an empty search result as a mismatch", async () => {
    github({ alice: noMatch, bob: noMatch });
    const out = await filterLeaderboardByLanguage(
      board("alice", "bob"),
      nextLang()
    );
    expect(names(out)).toEqual([]);
    expect(unchecked(out)).toBe(0);
  });

  it("flags a rate-limited player as unchecked, not as a mismatch", async () => {
    github({ alice: rateLimited });
    const out = await filterLeaderboardByLanguage(board("alice"), nextLang());
    expect(names(out)).toEqual([]);
    expect(unchecked(out)).toBe(1);
  });

  it("flags a timed-out search as unchecked", async () => {
    github({ alice: timeout });
    const out = await filterLeaderboardByLanguage(board("alice"), nextLang());
    expect(names(out)).toEqual([]);
    expect(unchecked(out)).toBe(1);
  });

  it("flags a GitHub 5xx as unchecked", async () => {
    github({ alice: serverError });
    const out = await filterLeaderboardByLanguage(board("alice"), nextLang());
    expect(names(out)).toEqual([]);
    expect(unchecked(out)).toBe(1);
  });

  it("re-ranks the players it could check and counts the rest", async () => {
    github({ alice: serverError, bob: match, carol: noMatch, dan: match });
    const out = await filterLeaderboardByLanguage(
      board("alice", "bob", "carol", "dan"),
      nextLang()
    );
    expect(names(out)).toEqual(["1:bob", "2:dan"]);
    expect(unchecked(out)).toBe(1);
  });

  it("one rate limit on the shared token stops every later search", async () => {
    // Players without their own token share GITHUB_TOKEN; the cooldown set by
    // the first 403 then answers every later search for that token.
    const fetchSpy = vi.fn(async () => rateLimited());
    vi.stubGlobal("fetch", fetchSpy);
    const out = await filterLeaderboardByLanguage(
      board("alice", "bob", "carol"),
      nextLang()
    );
    expect(names(out)).toEqual([]);
    expect(unchecked(out)).toBe(3);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("keeps a player whose earlier answer is still cached", async () => {
    const language = nextLang();
    github({ alice: match, bob: match });
    await filterLeaderboardByLanguage(board("alice"), language);
    github({ alice: serverError, bob: serverError });
    const out = await filterLeaderboardByLanguage(
      board("alice", "bob"),
      language
    );
    expect(names(out)).toEqual(["1:alice"]);
    expect(unchecked(out)).toBe(1);
  });

  it("does not cache a failed lookup", async () => {
    const language = nextLang();
    github({ alice: serverError });
    await filterLeaderboardByLanguage(board("alice"), language);
    resetGitHubRequestState();
    github({ alice: match });
    const out = await filterLeaderboardByLanguage(board("alice"), language);
    expect(names(out)).toEqual(["1:alice"]);
  });
});

describe("GET /api/leaderboard?lang= when lookups fail", () => {
  const request = (language: string) =>
    new NextRequest(`http://localhost/api/leaderboard?lang=${language}`, {
      headers: { "x-real-ip": `ip-${language}` },
    });

  it("caches a board where every player was checked", async () => {
    const language = nextLang();
    vi.mocked(getLeaderboardData).mockResolvedValue(board("alice", "bob"));
    github({ alice: match, bob: noMatch });
    await GET(request(language));
    expect([...redis.keys()].some((k) => k.endsWith(`:${language}`))).toBe(
      true
    );
  });

  it("does not cache a board with unchecked players", async () => {
    const language = nextLang();
    vi.mocked(getLeaderboardData).mockResolvedValue(board("alice", "bob"));
    github({ alice: serverError, bob: match });
    const res = await GET(request(language));
    expect((await res.json()).leaders.commits).toHaveLength(1);
    expect([...redis.keys()].some((k) => k.endsWith(`:${language}`))).toBe(
      false
    );
  });

  it("does not cache an empty board when every lookup failed", async () => {
    const language = nextLang();
    vi.mocked(getLeaderboardData).mockResolvedValue(board("alice", "bob"));
    github({ alice: timeout, bob: timeout });
    const res = await GET(request(language));
    const body = await res.json();
    expect(body.leaders.commits).toEqual([]);
    expect(body.uncheckedPlayers).toBe(2);
    expect([...redis.keys()].some((k) => k.endsWith(`:${language}`))).toBe(
      false
    );
  });

  it("serves the next request from GitHub again once it recovers", async () => {
    const language = nextLang();
    vi.mocked(getLeaderboardData).mockResolvedValue(board("alice"));
    github({ alice: serverError });
    await GET(request(language));
    resetGitHubRequestState();
    github({ alice: match });
    const body = await (await GET(request(language))).json();
    expect(
      body.leaders.commits.map((e: LeaderboardEntry) => e.username)
    ).toEqual(["alice"]);
  });
});
