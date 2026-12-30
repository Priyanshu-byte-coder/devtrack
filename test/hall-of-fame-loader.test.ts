import { beforeEach, describe, expect, it, vi } from "vitest";

type Call = {
  table: string;
  columns: string;
  filters: unknown[][];
};
type Result = { data?: unknown; error?: unknown; count?: number };

const mocks = vi.hoisted(() => ({
  calls: [] as Call[],
  respond: (() => ({ data: null })) as (call: Call) => Result,
  getSavedPlayerStats: vi.fn(),
  cacheKeys: [] as { key: string[]; tags: string[] }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (
    fn: unknown,
    key: string[],
    { tags }: { tags: string[] }
  ) => {
    mocks.cacheKeys.push({ key, tags });
    return fn;
  },
}));
vi.mock("@/lib/leaderboard", () => ({
  getSavedPlayerStats: mocks.getSavedPlayerStats,
}));
vi.mock("@/lib/supabase-admin", () => ({
  isSupabaseAdminAvailable: true,
  supabaseAdmin: {
    from: (table: string) => {
      const call: Call = { table, columns: "", filters: [] };
      mocks.calls.push(call);
      const done = () =>
        Promise.resolve({ error: null, ...mocks.respond(call) });
      const builder = {
        select: (columns: string) => {
          call.columns = columns;
          return builder;
        },
        ilike: (...a: unknown[]) => (
          call.filters.push(["ilike", ...a]),
          builder
        ),
        eq: (...a: unknown[]) => (call.filters.push(["eq", ...a]), builder),
        order: (...a: unknown[]) => (
          call.filters.push(["order", ...a]),
          builder
        ),
        limit: () => builder,
        maybeSingle: done,
        then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
          done().then(res, rej),
      };
      return builder;
    },
  },
}));

import {
  getHallOfFameForLogin,
  getHallOfFameForOwner,
} from "@/lib/gamification/hall-of-fame";

const contribution = (
  owner: string,
  repo: string,
  merged_prs: number,
  stars: number
) => ({
  owner,
  owner_type: "Organization",
  repo,
  stars,
  merged_prs,
  first_merged_at: "2026-01-01T00:00:00Z",
  last_merged_at: "2026-02-01T00:00:00Z",
});

function world({
  optIn = true,
  isPublic = true,
  publicWidgets = ["streak", "contributions", "opensource"],
  snapshot = {
    captured_on: "2026-12-12",
    rank: 37,
    tier: "gold",
    score_v2: 512,
    commits: 1284,
    prs: 61,
    reviews: 4,
    streak: 3,
  } as Record<string, unknown> | null,
  peakStreak = 21 as number | null,
  peakDays = 212 as number | null,
  peakRepos = 9 as number | null,
  milestone = 14 as number | null,
  progress = { level: 22, best_tier: "platinum", best_rank: 12 } as Record<
    string,
    unknown
  > | null,
  rows = [
    contribution("vercel", "vercel/next.js", 2, 130000),
    contribution("vercel", "vercel/swr", 1, 30000),
    contribution("microsoft", "microsoft/vscode", 1, 98000),
  ],
} = {}) {
  mocks.respond = (call) => {
    if (call.table === "users") {
      return {
        data: {
          id: "u1",
          github_login: "Octo-Dev",
          is_public: isPublic,
          leaderboard_opt_in: optIn,
          public_widgets: publicWidgets,
        },
      };
    }
    if (call.table === "leaderboard_snapshots") {
      if (call.columns === "user_id") return { count: 474 };
      const peak = {
        streak: peakStreak,
        active_days: peakDays,
        repos: peakRepos,
      };
      const [, column] = call.filters.find(([f]) => f === "order") ?? [];
      if (column && column !== "captured_on") {
        const value = peak[column as keyof typeof peak];
        return { data: value === null ? null : { [column as string]: value } };
      }
      return { data: snapshot };
    }
    if (call.table === "user_progress") return { data: progress };
    if (call.table === "streak_milestones") {
      return { data: milestone === null ? null : { streak_count: milestone } };
    }
    if (call.table === "open_source_contributions") return { data: rows };
    throw new Error(`unexpected table ${call.table}`);
  };
}

describe("getHallOfFameForLogin", () => {
  beforeEach(() => {
    mocks.calls = [];
    mocks.cacheKeys = [];
    mocks.getSavedPlayerStats.mockReset().mockResolvedValue(null);
    world();
  });

  it("only reads public profiles", async () => {
    mocks.respond = () => ({ data: null });
    await expect(getHallOfFameForLogin("ghost")).resolves.toBeNull();
    expect(mocks.calls).toHaveLength(1);
    expect(mocks.calls[0].filters).toContainEqual(["eq", "is_public", true]);
  });

  it("builds lifetime stats from the all-time board and stored progress", async () => {
    const data = await getHallOfFameForLogin("octo-dev");
    expect(data).toMatchObject({
      login: "Octo-Dev",
      ranked: true,
      rank: 37,
      total: 474,
      tier: "gold",
      bestTier: "platinum",
      level: 22,
      stats: {
        commits: 1284,
        prs: 61,
        reviews: 4,
        bestStreak: 21,
        openSourcePrs: 4,
        bestRank: 12,
        activeDays: 212,
        repos: 9,
        openSourceOwners: 2,
        topRepoStars: 130000,
        level: 22,
      },
    });
    const board = mocks.calls.find(
      (c) =>
        c.table === "leaderboard_snapshots" && c.columns.includes("commits")
    );
    expect(board?.filters).toContainEqual(["eq", "period", "all"]);
  });

  it("groups open source work by owner, most-starred first", async () => {
    const data = await getHallOfFameForLogin("octo-dev");
    expect(data?.orgs).toEqual([
      { owner: "vercel", mergedPrs: 3, maxStars: 130000 },
      { owner: "microsoft", mergedPrs: 1, maxStars: 98000 },
    ]);
  });

  it.each([{ publicWidgets: ["streak"] }, { publicWidgets: [] }])(
    "hides orgs when opensource is omitted from $publicWidgets",
    async ({ publicWidgets }) => {
      world({ publicWidgets });
      const data = await getHallOfFameForLogin("octo-dev");
      expect(data).toMatchObject({ showOpenSource: false, orgs: [] });
      for (const stat of [
        "openSourcePrs",
        "openSourceOwners",
        "topRepoStars",
      ]) {
        expect(data?.stats).not.toHaveProperty(stat);
      }
    }
  );

  it("never returns a stat whose widget is hidden", async () => {
    world({ publicWidgets: [] });
    const data = await getHallOfFameForLogin("octo-dev");
    // PRs, reviews and rank are on the leaderboard for everyone to see.
    expect(data?.stats).toEqual({ prs: 61, reviews: 4, bestRank: 12 });
    // The level is mostly commits, so it would give them away.
    expect(data?.level).toBeNull();
    expect(JSON.stringify(data)).not.toMatch(/1284|21|22|130000/);
  });

  it("uses saved live stats until the first nightly snapshot", async () => {
    world({
      snapshot: null,
      peakStreak: null,
      peakDays: null,
      peakRepos: null,
      milestone: null,
      progress: null,
      rows: [],
    });
    mocks.getSavedPlayerStats.mockResolvedValue({
      streak: 9,
      commits: 640,
      prs: 12,
      reviews: 2,
      activeDays: 80,
      repos: 3,
    });
    const data = await getHallOfFameForLogin("octo-dev");
    expect(mocks.getSavedPlayerStats).toHaveBeenCalledWith("Octo-Dev", "all");
    expect(data).toMatchObject({
      ranked: false,
      rank: null,
      stats: {
        commits: 640,
        prs: 12,
        reviews: 2,
        bestStreak: 9,
        bestRank: null,
        activeDays: 80,
        repos: 3,
        level: null,
      },
    });
  });

  it("doesn't read saved stats when there is a snapshot", async () => {
    await getHallOfFameForLogin("octo-dev");
    expect(mocks.getSavedPlayerStats).not.toHaveBeenCalled();
  });

  it("takes the best streak from whichever record is highest", async () => {
    world({ peakStreak: 5, milestone: 63 });
    expect((await getHallOfFameForLogin("x"))?.stats.bestStreak).toBe(63);
    world({ peakStreak: null, milestone: null });
    expect((await getHallOfFameForLogin("x"))?.stats.bestStreak).toBe(3);
  });

  it("has no best rank before a season rank is recorded", async () => {
    world({ progress: null });
    const data = await getHallOfFameForLogin("x");
    // Not the all-time rank (37): that is a different board.
    expect(data?.stats.bestRank).toBeNull();
    expect(data?.level).toBeNull();
  });

  it("skips leaderboard reads for members who opted out", async () => {
    world({ optIn: false, milestone: null });
    const data = await getHallOfFameForLogin("x");
    expect(data).toMatchObject({
      ranked: false,
      rank: null,
      tier: null,
      // Unknown, not zero: "100 more commits" would be made up.
      stats: {
        commits: null,
        prs: null,
        bestStreak: null,
        activeDays: null,
        level: null,
        bestRank: null,
        openSourcePrs: 4,
      },
    });
    expect(
      mocks.calls.some(
        (c) =>
          c.table === "leaderboard_snapshots" || c.table === "user_progress"
      )
    ).toBe(false);
    expect(mocks.getSavedPlayerStats).not.toHaveBeenCalled();
  });

  it("throws on a database error instead of showing zeros", async () => {
    const base = mocks.respond;
    mocks.respond = (call) =>
      call.table === "open_source_contributions"
        ? { data: null, error: new Error("boom") }
        : base(call);
    await expect(getHallOfFameForLogin("x")).rejects.toThrow("boom");
  });
});

describe("getHallOfFameForOwner", () => {
  beforeEach(() => {
    mocks.calls = [];
    mocks.cacheKeys = [];
    mocks.getSavedPlayerStats.mockReset().mockResolvedValue(null);
    world();
  });

  it("shows a private member everything they hide from others", async () => {
    world({ isPublic: false, optIn: false, publicWidgets: [] });
    const badges = await getHallOfFameForOwner("u1", "Octo-Dev");
    expect(badges).toEqual({
      login: "Octo-Dev",
      isPublic: false,
      onBoard: false,
      stats: {
        commits: 1284,
        prs: 61,
        reviews: 4,
        bestStreak: 21,
        openSourcePrs: 4,
        bestRank: 12,
        activeDays: 212,
        repos: 9,
        openSourceOwners: 2,
        topRepoStars: 130000,
        level: 22,
      },
    });
  });

  it("isn't on the board while the profile is private", async () => {
    world({ isPublic: false, optIn: true });
    expect(await getHallOfFameForOwner("u1", "Octo-Dev")).toMatchObject({
      onBoard: false,
    });
    world();
    expect(await getHallOfFameForOwner("u1", "Octo-Dev")).toMatchObject({
      isPublic: true,
      onBoard: true,
    });
  });

  it("is cached by user id, never under the public key", async () => {
    await getHallOfFameForOwner("u1", "Octo-Dev");
    await getHallOfFameForLogin("Octo-Dev");
    const [owner, visitor] = mocks.cacheKeys;
    expect(owner.key).toEqual(["hall-of-fame-owner-v1", "u1"]);
    expect(visitor.key[0]).not.toBe(owner.key[0]);
    // Saving settings refreshes both copies.
    expect(owner.tags).toContain("public-profile:octo-dev");
    expect(visitor.tags).toContain("public-profile:octo-dev");
  });

  it("throws on a database error instead of caching nothing", async () => {
    mocks.respond = () => ({ data: null, error: new Error("boom") });
    await expect(getHallOfFameForOwner("u1", "x")).rejects.toThrow("boom");
  });
});
