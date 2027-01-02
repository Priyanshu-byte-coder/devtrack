/**
 * A saved board must never disappear: a build calls GitHub for every player
 * and takes longer than Netlify lets a request run, so a visitor (or the
 * weekly digest) that has to build one gets a 504. Until 2026-12 every
 * sign-up deleted all boards; now they're kept, marked outdated, and the
 * leaderboard-refresh job rebuilds them.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

const mocks = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  cacheSet: vi.fn(),
  invalidateLeaderboardCache: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({ githubRequest: vi.fn() }));
vi.mock("@/lib/crypto", () => ({ decryptToken: vi.fn(() => null) }));
vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: vi.fn(async (key: string) => mocks.store.get(key) ?? null),
  cacheSet: mocks.cacheSet,
  cacheDelete: vi.fn(),
  invalidateLeaderboardCache: mocks.invalidateLeaderboardCache,
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: mocks.from } }));

import {
  clearLeaderboardCache,
  getLeaderboardData,
  isFresh,
  LEADERBOARD_KEEP_SECONDS,
  type LeaderboardEntry,
  type LeaderboardPayload,
} from "@/lib/leaderboard";

function row(username: string, rank: number): LeaderboardEntry {
  return {
    id: `id-${username}`,
    rank,
    username,
    avatarUrl: "",
    profileUrl: `/u/${username}`,
    streak: 1,
    commits: 1,
    prs: 1,
    score: 10 - rank,
    isSponsor: false,
  };
}

function board(): LeaderboardPayload {
  const rows = [row("ada", 1), row("Bob", 2), row("cy", 3)];
  return {
    generatedAt: new Date().toISOString(),
    refreshSeconds: 10_800,
    leaders: { streak: rows, commits: rows, prs: rows },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.store.clear();
  mocks.cacheSet.mockResolvedValue(undefined);
  // Deleting keys must not be how boards are cleared any more.
  mocks.invalidateLeaderboardCache.mockImplementation(async () => {
    mocks.store.clear();
  });
  mocks.from.mockImplementation(() => {
    throw new Error("built a board in the visitor's request");
  });
});

describe("clearLeaderboardCache", () => {
  it("keeps every saved board, marked outdated, for two days", async () => {
    mocks.store.set("leaderboard:v1:week", board());
    mocks.store.set("leaderboard:v1:all", board());

    await clearLeaderboardCache();

    const written = new Map(
      mocks.cacheSet.mock.calls.map(([key, value, ttl]) => [
        key,
        { value: value as LeaderboardPayload, ttl },
      ])
    );
    expect([...written.keys()].sort()).toEqual([
      "leaderboard:v1:all",
      "leaderboard:v1:week",
    ]);
    for (const { value, ttl } of written.values()) {
      expect(ttl).toBe(LEADERBOARD_KEEP_SECONDS);
      expect(value.outdated).toBe(true);
      expect(isFresh(value)).toBe(false);
      expect(value.leaders.commits.map((r) => r.username)).toEqual([
        "ada",
        "Bob",
        "cy",
      ]);
    }
  });

  it("takes a player who left off at once and moves the rest up", async () => {
    mocks.store.set("leaderboard:v1:month", board());

    await clearLeaderboardCache({ remove: ["bob"] });

    const [, saved] = mocks.cacheSet.mock.calls[0] as [
      string,
      LeaderboardPayload,
    ];
    for (const metric of ["streak", "commits", "prs"] as const) {
      expect(saved.leaders[metric].map((r) => [r.username, r.rank])).toEqual([
        ["ada", 1],
        ["cy", 2],
      ]);
    }
  });

  it("serves the outdated board to visitors instead of building one", async () => {
    mocks.store.set("leaderboard:v1:week", board());
    await clearLeaderboardCache({ remove: ["cy"] });
    // Clearing looks up who is listed. Only the visit counts here.
    mocks.from.mockClear();
    const [key, saved] = mocks.cacheSet.mock.calls[0];
    mocks.store.set(key as string, saved);

    const served = await getLeaderboardData(false, { period: "week" });

    expect(served?.outdated).toBe(true);
    expect(served?.leaders.commits.map((r) => r.username)).toEqual([
      "ada",
      "Bob",
    ]);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});

describe("a board built because none was saved", () => {
  it("is saved for two days so the next visitor doesn't build again", async () => {
    mocks.from.mockReturnValue(supabaseQueryStub({ data: [], error: null }));

    const built = await getLeaderboardData(false, { period: "month" });

    expect(built).not.toBeNull();
    expect(mocks.cacheSet).toHaveBeenCalledWith(
      "leaderboard:v1:month",
      built,
      LEADERBOARD_KEEP_SECONDS
    );
  });
});
