/**
 * Two servers, one Redis: this server still holds the board it saved an hour
 * ago when another one puts a new player on it. The shared board has to win,
 * or the old one goes back into the shared cache and the rank stays missing
 * for hours. Uses the real metrics-cache, whose own copies are the trap.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "token";
  return { redis: new Map<string, unknown>(), down: false };
});

vi.mock("server-only", () => ({}));
vi.mock("@upstash/redis", () => ({
  Redis: vi.fn(function () {
    const read = (key: string) => {
      if (mocks.down) throw new Error("Redis is down");
      return mocks.redis.get(key) ?? null;
    };
    return {
      get: async (key: string) => read(key),
      mget: async (...keys: string[]) => keys.map(read),
      set: async (key: string, value: unknown) => {
        if (mocks.down) throw new Error("Redis is down");
        mocks.redis.set(key, value);
      },
      scan: async () => ["0", []],
      del: async (key: string) => mocks.redis.delete(key),
    };
  }),
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/github-request", () => ({
  githubRequest: vi.fn().mockRejectedValue(new Error("not stubbed")),
}));
vi.mock("@/lib/crypto", () => ({ decryptToken: vi.fn(() => null) }));
vi.mock("@/lib/github-app", () => ({
  resolveServerGitHubToken: vi.fn(async () => undefined),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: async () => ({ githubId: "7" }),
}));
vi.mock("@/lib/supabase", async () => {
  const { supabaseQueryStub } = await import("./supabase-query-stub");
  return {
    supabaseAdmin: {
      from: (table: string) => {
        const listed = ["ada", "bob", "cy", "newbie"].map((name) => ({
          id: `id-${name}`,
          github_login: name,
        }));
        const query = supabaseQueryStub({
          data: table === "users" ? listed : [],
          error: null,
        });
        query.maybeSingle = async () => ({
          data: { id: "id-newbie", is_public: true, leaderboard_opt_in: true },
          error: null,
        });
        return query;
      },
    },
  };
});

import { GET as getBoard } from "@/app/api/leaderboard/route";
import { GET } from "@/app/api/leaderboard/me/route";
import {
  addPlayerToBoards,
  clearLeaderboardCache,
  readSavedBoard,
  saveRebuiltLeaderboard,
  type LeaderboardEntry,
  type LeaderboardPayload,
} from "@/lib/leaderboard";
import { cacheSet } from "@/lib/metrics-cache";

const KEY = "leaderboard:v1:month";

function board(names: string[], outdated = false): LeaderboardPayload {
  const rows: LeaderboardEntry[] = names.map((username, i) => ({
    id: `id-${username}`,
    rank: i + 1,
    username,
    avatarUrl: "",
    profileUrl: `/u/${username}`,
    streak: 2,
    commits: 10 - i,
    prs: 1,
    score: 10 - i,
    isSponsor: false,
    activeDays: 3,
    reviews: 0,
    repos: 1,
  }));
  return {
    generatedAt: new Date(Date.now() - 3_600_000).toISOString(),
    refreshSeconds: 10_800,
    leaders: { streak: rows, commits: rows, prs: rows },
    ...(outdated ? { outdated } : {}),
  };
}

const ask = async () =>
  (
    await GET(
      new NextRequest("http://localhost/api/leaderboard/me?board=month")
    )
  ).json();
const names = () =>
  (mocks.redis.get(KEY) as LeaderboardPayload).leaders.commits.map(
    (row) => row.username
  );

beforeEach(async () => {
  mocks.down = false;
  mocks.redis.clear();
  // This server saved the board; its copies are still fresh.
  await saveRebuiltLeaderboard("month", board(["ada", "bob"]));
});

describe("a board another server has changed", () => {
  it("answers from the shared board, not this server's older copy", async () => {
    expect(await ask()).toEqual({ state: "pending" });
    mocks.redis.set(KEY, board(["ada", "newbie", "bob"], true));
    expect(await ask()).toEqual({ state: "ready" });
  });

  it("doesn't put back someone who was hidden meanwhile", async () => {
    // "ghost" is no longer listed, but this copy was read before they left.
    mocks.redis.set(KEY, board(["ada", "ghost", "bob"]));
    await clearLeaderboardCache();
    expect(names()).toEqual(["ada", "bob"]);
  });

  it("falls back to this server's copy when Redis is down", async () => {
    await saveRebuiltLeaderboard("month", board(["ada", "newbie"]));
    mocks.down = true;
    expect(await ask()).toEqual({ state: "ready" });
  });

  it("keeps the other server's new player when adding one here", async () => {
    mocks.redis.set(KEY, board(["ada", "newbie", "bob"], true));
    mocks.redis.set("leaderboard:player:last-good:month:cy", {
      stats: {
        streak: 1,
        commits: 4,
        prs: 0,
        activeDays: 1,
        reviews: 0,
        repos: 1,
      },
      savedAt: Date.now(),
    });
    await addPlayerToBoards({
      id: "id-cy",
      github_login: "cy",
      is_sponsor: false,
    });
    expect(names().sort()).toEqual(["ada", "bob", "cy", "newbie"]);
  });

  it("keeps the other server's new player when someone leaves", async () => {
    mocks.redis.set(KEY, board(["ada", "newbie", "bob"], true));
    await clearLeaderboardCache({ remove: ["bob"] });
    expect(names()).toEqual(["ada", "newbie"]);
  });

  it("takes off a player whose row still has their old username", async () => {
    await clearLeaderboardCache({
      remove: ["new-name"],
      removeIds: ["id-bob"],
    });
    expect(names()).toEqual(["ada"]);
  });
});

describe("GET /api/leaderboard after a player was hidden elsewhere", () => {
  const LANGUAGE_KEY = "leaderboard:v1:month:public:rust";

  it("serves the shared board, not this server's fresh copy", async () => {
    mocks.redis.set(KEY, board(["ada"]));
    const response = await getBoard(
      new NextRequest("http://localhost/api/leaderboard?period=month")
    );
    const { leaders } = await response.json();
    expect(
      leaders.commits.map((row: LeaderboardEntry) => row.username)
    ).toEqual(["ada"]);
  });

  it("drops its own language board once it is gone from Redis", async () => {
    await cacheSet(LANGUAGE_KEY, board(["bob"]), 3600);
    expect(await readSavedBoard(LANGUAGE_KEY)).not.toBeNull();
    mocks.redis.delete(LANGUAGE_KEY);
    expect(await readSavedBoard(LANGUAGE_KEY)).toBeNull();
  });

  it("uses its own copy when Redis is down", async () => {
    mocks.down = true;
    expect(
      (await readSavedBoard(KEY))?.leaders.commits.map((row) => row.username)
    ).toEqual(["ada", "bob"]);
  });
});
