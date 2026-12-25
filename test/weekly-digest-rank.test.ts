/**
 * The weekly digest email shows the member's place on the weekly board. It
 * must be the same place the leaderboard shows (rankV2), including when
 * members are tied on score v2.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

const mocks = vi.hoisted(() => ({
  supabaseFrom: vi.fn(),
  fetchGlobal: vi.fn(),
  savedLeaderboard: vi.fn(),
}));

vi.mock("@/lib/leaderboard", () => ({
  savedLeaderboard: mocks.savedLeaderboard,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));

vi.stubGlobal("fetch", mocks.fetchGlobal);

type BoardEntry = {
  id: string;
  username: string;
  streak: number;
  commits: number;
  prs: number;
  score: number;
  scoreV2?: number;
  tier?: "bronze" | "silver" | "gold";
  activeDays: number;
};

/** A weekly-board row. The legacy score is streak*5 + commits + prs*3. */
function entry(
  id: string,
  stats: { commits: number; streak: number; prs: number },
  scoreV2?: number
): BoardEntry {
  return {
    id,
    username: id,
    ...stats,
    score: stats.streak * 5 + stats.commits + stats.prs * 3,
    ...(scoreV2 === undefined ? {} : { scoreV2, tier: "gold" as const }),
    activeDays: 3,
  };
}

/** Serve the weekly board with the commits list in the given order. */
function stubBoard(commits: BoardEntry[]) {
  mocks.savedLeaderboard.mockResolvedValue({
    generatedAt: new Date().toISOString(),
    leaders: { streak: commits, commits, prs: commits },
  });
}

function stubUsers(ids: string[]) {
  mocks.supabaseFrom.mockReturnValue(
    supabaseQueryStub({
      data: ids.map((id) => ({
        id,
        github_login: id,
        email: `${id}@example.com`,
      })),
      error: null,
    })
  );
}

/** Run the cron and return each member's plain-text email, keyed by id. */
async function runDigest(): Promise<Record<string, string>> {
  const { GET } = await import("@/app/api/cron/weekly-digest/route");
  await GET(
    new Request("http://localhost/api/cron/weekly-digest", {
      headers: { authorization: "Bearer secret" },
    })
  );
  const texts: Record<string, string> = {};
  for (const [, init] of mocks.fetchGlobal.mock.calls) {
    const body = JSON.parse(init.body as string);
    texts[String(body.to).replace("@example.com", "")] = body.text;
  }
  return texts;
}

describe("weekly digest rank matches the leaderboard", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", "secret");
    vi.stubEnv("NEXTAUTH_SECRET", "test-secret");
    vi.stubEnv("RESEND_API_KEY", "resend-key");
    vi.stubEnv("GITHUB_TOKEN", "");
    mocks.fetchGlobal.mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("breaks a score v2 tie by legacy score, like the site", async () => {
    // The commits board lists "a" first (more commits), but "b" has the higher
    // legacy score (76 vs 50), so the site ranks "b" first.
    stubBoard([
      entry("a", { commits: 50, streak: 0, prs: 0 }, 500),
      entry("b", { commits: 20, streak: 10, prs: 2 }, 500),
    ]);
    stubUsers(["a", "b"]);

    const texts = await runDigest();

    expect(texts.b).toContain("Weekly rank: #1 of 2");
    expect(texts.a).toContain("Weekly rank: #2 of 2");
  });

  it("breaks a tie on both scores by username, like the site", async () => {
    // Equal score v2 and equal legacy score (30). The commits board lists "z"
    // first; the site falls back to username, so "m" is ahead of "z".
    stubBoard([
      entry("z", { commits: 30, streak: 0, prs: 0 }, 400),
      entry("m", { commits: 30, streak: 0, prs: 0 }, 400),
    ]);
    stubUsers(["z", "m"]);

    const texts = await runDigest();

    expect(texts.m).toContain("Weekly rank: #1 of 2");
    expect(texts.z).toContain("Weekly rank: #2 of 2");
  });

  it("leaves members without a score v2 off the ranking, like the site", async () => {
    // A board cached before score v2 has rows with no scoreV2 or tier. The site
    // leaves them out of the ranking, so they are neither ranked nor counted.
    stubBoard([
      entry("old", { commits: 90, streak: 0, prs: 0 }),
      entry("new", { commits: 10, streak: 0, prs: 0 }, 300),
    ]);
    stubUsers(["old", "new"]);

    const texts = await runDigest();

    expect(texts.new).toContain("Weekly rank: #1 of 1");
    expect(texts.old).not.toContain("Weekly rank");
  });

  it("keeps the order of members with different scores", async () => {
    // A regression guard: this also held before the fix. The commits board
    // lists the lower score first; scores decide the place.
    stubBoard([
      entry("low", { commits: 80, streak: 0, prs: 0 }, 200),
      entry("mid", { commits: 40, streak: 0, prs: 0 }, 350),
      entry("top", { commits: 10, streak: 0, prs: 0 }, 700),
    ]);
    stubUsers(["low", "mid", "top"]);

    const texts = await runDigest();

    expect(texts.top).toContain("Weekly rank: #1 of 3");
    expect(texts.mid).toContain("Weekly rank: #2 of 3");
    expect(texts.low).toContain("Weekly rank: #3 of 3");
  });

  it("counts a member listed twice once, using the first row", async () => {
    // The site keeps the first row for an id. "a" first appears with 300, so
    // "b" (500) is ahead of it and there are two players, not three.
    stubBoard([
      entry("a", { commits: 10, streak: 0, prs: 0 }, 300),
      entry("a", { commits: 10, streak: 0, prs: 0 }, 900),
      entry("b", { commits: 10, streak: 0, prs: 0 }, 500),
    ]);
    stubUsers(["a", "b"]);

    const texts = await runDigest();

    expect(texts.b).toContain("Weekly rank: #1 of 2");
    expect(texts.a).toContain("Weekly rank: #2 of 2");
  });

  it("reads the saved week board without building one", async () => {
    // Building it here took longer than Netlify allows: every digest call
    // returned 504 while the week board was missing (2026-12-12).
    stubBoard([entry("a", { commits: 3, streak: 1, prs: 0 }, 500)]);
    stubUsers(["a"]);

    await runDigest();

    expect(mocks.savedLeaderboard).toHaveBeenCalledExactlyOnceWith("week", {
      allowStale: true,
    });
  });

  it("does not use a board from yesterday's window", async () => {
    mocks.savedLeaderboard.mockResolvedValue({
      generatedAt: new Date(Date.now() - 86_400_000).toISOString(),
      leaders: { commits: [entry("a", { commits: 90, streak: 1, prs: 0 }, 500)] },
    });
    stubUsers(["a"]);
    const texts = await runDigest();
    expect(texts.a).toBeDefined();
    expect(texts.a).not.toContain("Weekly rank");
    expect(texts.a).not.toContain("90 commits");
  });

  it("gives no rank to a member who is not on the board", async () => {
    stubBoard([entry("on", { commits: 10, streak: 0, prs: 0 }, 300)]);
    stubUsers(["on", "ghost"]);

    const texts = await runDigest();

    expect(texts.on).toContain("Weekly rank: #1 of 1");
    expect(texts.ghost).toBeDefined();
    expect(texts.ghost).not.toContain("Weekly rank");
  });

  it.each([
    ["unavailable", () => mocks.savedLeaderboard.mockResolvedValue(null)],
    [
      "failing",
      () => mocks.savedLeaderboard.mockRejectedValue(new Error("boom")),
    ],
  ])(
    "still sends the email, without a rank, when the board is %s",
    async (_label, setup) => {
      setup();
      stubUsers(["a"]);

      const texts = await runDigest();

      expect(texts.a).toBeDefined();
      expect(texts.a).not.toContain("Weekly rank");
    }
  );
});
