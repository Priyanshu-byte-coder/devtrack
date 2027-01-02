/**
 * A new player used to wait for the leaderboard-refresh job (up to ~10 hours
 * overnight) before showing on the boards, so their dashboard said "you're
 * not on the leaderboard, join it" with every setting already on, and their
 * profile had no rank. addPlayerToBoards puts them on the saved boards at
 * once, from their own stats only.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

const mocks = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  cacheSet: vi.fn(),
  githubRequest: vi.fn(),
  revalidateTag: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/crypto", () => ({ decryptToken: vi.fn(() => null) }));
vi.mock("@/lib/github-app", () => ({
  resolveServerGitHubToken: vi.fn(async () => undefined),
}));
vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: vi.fn(async (key: string) => mocks.store.get(key) ?? null),
  cacheGetMany: vi.fn(async (keys: string[]) =>
    keys.map((key) => mocks.store.get(key) ?? null)
  ),
  cacheSet: mocks.cacheSet,
  cacheDelete: vi.fn(),
  invalidateLeaderboardCache: vi.fn(),
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: mocks.revalidateTag,
}));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: mocks.from } }));

import {
  addPlayerToBoards,
  type LeaderboardEntry,
  type LeaderboardPayload,
  type UserStats,
} from "@/lib/leaderboard";

const NEWBIE = { id: "id-newbie", github_login: "newbie", is_sponsor: false };

function row(username: string, commits: number): LeaderboardEntry {
  return {
    id: `id-${username}`,
    rank: 0,
    username,
    avatarUrl: "",
    profileUrl: `/u/${username}`,
    streak: 2,
    commits,
    prs: 1,
    score: commits,
    isSponsor: false,
    activeDays: 3,
    reviews: 0,
    repos: 1,
  };
}

/** Who is listed in the database; nobody has a stored token. */
function listPlayers(...usernames: string[]) {
  mocks.from.mockImplementation((table: string) =>
    supabaseQueryStub({
      data:
        table === "users"
          ? usernames.map((name) => ({ id: `id-${name}`, github_login: name }))
          : [],
      error: null,
    })
  );
}

const GENERATED_AT = "2026-12-27T03:37:00.000Z";

function board(rows: LeaderboardEntry[]): LeaderboardPayload {
  return {
    generatedAt: GENERATED_AT,
    refreshSeconds: 10_800,
    leaders: { streak: rows, commits: rows, prs: rows },
  };
}

/** The new player's stats, saved as fresh so no GitHub call is needed. */
function saveNewbieStats(stats: Partial<UserStats>) {
  const full: UserStats = {
    streak: 1,
    commits: 0,
    prs: 0,
    activeDays: 1,
    reviews: 0,
    repos: 1,
    ...stats,
  };
  for (const period of ["all", "month", "week"]) {
    mocks.store.set(`leaderboard:player:last-good:${period}:newbie`, {
      stats: full,
      savedAt: Date.now(),
    });
  }
}

function written(): Map<string, LeaderboardPayload> {
  return new Map(
    mocks.cacheSet.mock.calls
      .filter(([key]) => String(key).startsWith("leaderboard:v1:"))
      .map(([key, value]) => [String(key), value as LeaderboardPayload])
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.store.clear();
  mocks.cacheSet.mockResolvedValue(undefined);
  listPlayers("ada", "bob", "newbie");
  mocks.githubRequest.mockRejectedValue(new Error("GitHub not stubbed"));
});

describe("addPlayerToBoards", () => {
  it("adds the new player to every saved board, ranked among the others", async () => {
    mocks.store.set(
      "leaderboard:v1:month",
      board([row("ada", 50), row("bob", 5)])
    );
    mocks.store.set("leaderboard:v1:week", board([row("ada", 9)]));
    saveNewbieStats({ commits: 20, prs: 1, activeDays: 4 });

    await addPlayerToBoards(NEWBIE);

    const boards = written();
    expect([...boards.keys()].sort()).toEqual([
      "leaderboard:v1:month",
      "leaderboard:v1:week",
    ]);
    const month = boards.get("leaderboard:v1:month")!;
    expect(month.leaders.commits.map((r) => [r.username, r.rank])).toEqual([
      ["ada", 1],
      ["newbie", 2],
      ["bob", 3],
    ]);
    const newbie = month.leaders.commits.find((r) => r.id === NEWBIE.id)!;
    expect(newbie.commits).toBe(20);
    expect(newbie.scoreV2).toEqual(expect.any(Number));
    expect(newbie.tier).toEqual(expect.any(String));
    // Every list has every player once.
    for (const metric of ["streak", "commits", "prs"] as const) {
      expect(month.leaders[metric]).toHaveLength(3);
    }
  });

  it("keeps the board outdated and its build time, so the refresh job still rebuilds it", async () => {
    mocks.store.set("leaderboard:v1:month", board([row("ada", 50)]));
    saveNewbieStats({ commits: 3 });

    await addPlayerToBoards(NEWBIE);

    const month = written().get("leaderboard:v1:month")!;
    expect(month.outdated).toBe(true);
    expect(month.generatedAt).toBe(GENERATED_AT);
    expect(mocks.revalidateTag).toHaveBeenCalledWith("leaderboard", {
      expire: 0,
    });
  });

  it("leaves a board alone when the player is already on it", async () => {
    mocks.store.set(
      "leaderboard:v1:month",
      board([row("ada", 50), row("newbie", 3)])
    );
    saveNewbieStats({ commits: 3 });

    await addPlayerToBoards(NEWBIE);

    expect(written().size).toBe(0);
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  });

  it("builds nothing for a period with no saved board", async () => {
    saveNewbieStats({ commits: 3 });

    await addPlayerToBoards(NEWBIE);

    expect(written().size).toBe(0);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("leaves off anyone hidden while the stats were loading", async () => {
    mocks.store.set(
      "leaderboard:v1:month",
      board([row("ada", 50), row("bob", 5)])
    );
    saveNewbieStats({ commits: 20 });
    listPlayers("ada", "newbie");

    await addPlayerToBoards(NEWBIE);

    const month = written().get("leaderboard:v1:month")!;
    for (const metric of ["streak", "commits", "prs"] as const)
      expect(month.leaders[metric].map((r) => r.username).sort()).toEqual([
        "ada",
        "newbie",
      ]);
  });

  it("writes nothing when the new player isn't listed any more", async () => {
    mocks.store.set("leaderboard:v1:month", board([row("ada", 50)]));
    saveNewbieStats({ commits: 20 });
    listPlayers("ada");

    await addPlayerToBoards(NEWBIE);

    expect(written().size).toBe(0);
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  });

  it("writes nothing when it can't tell who is listed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.store.set("leaderboard:v1:month", board([row("ada", 50)]));
    saveNewbieStats({ commits: 20 });
    mocks.from.mockImplementation((table: string) =>
      supabaseQueryStub(
        table === "users"
          ? { data: null, error: { message: "down" } }
          : { data: [], error: null }
      )
    );

    await expect(addPlayerToBoards(NEWBIE)).rejects.toThrow();
    expect(written().size).toBe(0);
  });

  it("starts from the board as it is after the stats loaded", async () => {
    mocks.store.set(
      "leaderboard:v1:month",
      board([row("ada", 50), row("bob", 5)])
    );
    saveNewbieStats({ commits: 20 });
    // Bob leaves, and Cy joins on another server, during the stats fetch.
    mocks.from.mockImplementation((table: string) => {
      if (table === "user_tokens")
        mocks.store.set(
          "leaderboard:v1:month",
          board([row("ada", 50), row("cy", 8)])
        );
      return supabaseQueryStub({
        data:
          table === "users"
            ? ["ada", "bob", "cy", "newbie"].map((name) => ({
                id: `id-${name}`,
                github_login: name,
              }))
            : [],
        error: null,
      });
    });

    await addPlayerToBoards(NEWBIE);

    const month = written().get("leaderboard:v1:month")!;
    expect(month.leaders.commits.map((r) => r.username)).toEqual([
      "ada",
      "newbie",
      "cy",
    ]);
  });

  it("counts a player listed twice on the saved board once", async () => {
    mocks.store.set(
      "leaderboard:v1:week",
      board([row("ada", 9), row("ada", 9), row("bob", 1)])
    );
    saveNewbieStats({ commits: 4 });

    await addPlayerToBoards(NEWBIE);

    const week = written().get("leaderboard:v1:week")!;
    expect(week.leaders.commits.map((r) => r.username)).toEqual([
      "ada",
      "newbie",
      "bob",
    ]);
  });
});
