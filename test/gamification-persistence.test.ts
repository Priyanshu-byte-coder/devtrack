import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaderboardEntry, LeaderboardPayload } from "@/lib/leaderboard";

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  saved: vi.fn(),
  rows: vi.fn(),
  players: vi.fn(),
  assemble: vi.fn(),
  archive: vi.fn(),
  rebuildCalls: [] as unknown[][],
  upserts: [] as Array<{
    table: string;
    rows: Record<string, unknown>[];
    options: unknown;
  }>,
  failTable: null as string | null,
  stored: {} as Record<string, Record<string, unknown>[]>,
  revalidateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidateTag: mocks.revalidateTag,
  unstable_cache: (fn: unknown) => fn,
}));

vi.mock("@/lib/leaderboard", () => ({
  refreshLeaderboardCache: mocks.refresh,
  savedLeaderboard: mocks.saved,
  leaderboardPlayerRows: mocks.rows,
  loadLeaderboardPlayers: mocks.players,
  assembleLeaderboard: mocks.assemble,
}));
vi.mock("@/lib/leaderboard-chunked-build", () => ({
  rebuildLeaderboardStep: async (
    period: string,
    cursor: string | null,
    deadline: number,
    window?: unknown
  ) => {
    mocks.rebuildCalls.push([period, cursor, deadline, window]);
    if (window) return { nextCursor: null, archive: mocks.archive() };
    await mocks.refresh({ period });
    return { nextCursor: null };
  },
}));
vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      select: () => storedQuery(table),
      upsert: async (rows: Record<string, unknown>[], options: unknown) => {
        mocks.upserts.push({ table, rows, options });
        return {
          error: mocks.failTable === table ? { message: "boom" } : null,
        };
      },
    }),
  },
}));

/** A read of `mocks.stored[table]` honouring the filters the job uses. */
function storedQuery(table: string) {
  let rows = [...(mocks.stored[table] ?? [])];
  const narrow = (keep: (row: Record<string, unknown>) => boolean) => {
    rows = rows.filter(keep);
    return query;
  };
  const query = {
    eq: (column: string, value: unknown) =>
      narrow((row) => row[column] === value),
    gte: (column: string, value: string) =>
      narrow((row) => String(row[column]) >= value),
    lte: (column: string, value: string) =>
      narrow((row) => String(row[column]) <= value),
    order: (column: string, { ascending }: { ascending: boolean }) => {
      rows.sort((a, b) => {
        const order = String(a[column]).localeCompare(String(b[column]), "en", {
          numeric: true,
        });
        return ascending ? order : -order;
      });
      return query;
    },
    limit: (count: number) =>
      Promise.resolve({ data: rows.slice(0, count), error: null }),
  };
  return query;
}

function entry(
  id: string,
  over: Partial<LeaderboardEntry> = {}
): LeaderboardEntry {
  return {
    id,
    rank: 1,
    username: id,
    avatarUrl: "",
    profileUrl: "",
    streak: 3,
    commits: 10,
    prs: 2,
    score: 31,
    isSponsor: false,
    scoreV2: 500,
    tier: "gold",
    activeDays: 5,
    reviews: 1,
    repos: 2,
    ...over,
  };
}

function payload(entries: LeaderboardEntry[]): LeaderboardPayload {
  // Each board holds the same users in a different order.
  return {
    generatedAt: "2026-11-02T00:15:00.000Z",
    refreshSeconds: 3600,
    leaders: { streak: [...entries].reverse(), commits: entries, prs: entries },
  };
}

const tables = (name: string) => mocks.upserts.filter((u) => u.table === name);

describe("rankByScoreV2", () => {
  it("merges the metric boards and ranks by score v2", async () => {
    const { rankByScoreV2 } = await import("@/lib/gamification/persistence");
    const ranked = rankByScoreV2(
      payload([
        entry("a", { scoreV2: 300 }),
        entry("b", { scoreV2: 900 }),
        entry("c", { scoreV2: 600 }),
      ])
    );
    expect(ranked.map((e) => [e.id, e.rankV2])).toEqual([
      ["b", 1],
      ["c", 2],
      ["a", 3],
    ]);
  });

  it("breaks score ties with the legacy score", async () => {
    const { rankByScoreV2 } = await import("@/lib/gamification/persistence");
    const ranked = rankByScoreV2(
      payload([
        entry("low", { scoreV2: 500, score: 10 }),
        entry("high", { scoreV2: 500, score: 99 }),
      ])
    );
    expect(ranked[0].id).toBe("high");
  });

  it("skips entries from caches built before score v2", async () => {
    const { rankByScoreV2 } = await import("@/lib/gamification/persistence");
    const ranked = rankByScoreV2(
      payload([
        entry("new"),
        entry("old", { scoreV2: undefined, tier: undefined }),
      ])
    );
    expect(ranked.map((e) => e.id)).toEqual(["new"]);
  });
});

describe("seasonFor", () => {
  it("names seasons by UTC month", async () => {
    const { seasonFor } = await import("@/lib/gamification/persistence");
    expect(seasonFor(new Date("2026-11-30T23:59:59Z"))).toBe("2026-11");
    expect(seasonFor(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
  });
});

describe("captureGamification", () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.upserts = [];
    mocks.failTable = null;
    // October is already closed, so November runs archive nothing; the
    // December and January runs below close November and December.
    mocks.stored = { season_results: [{ season: "2026-10", user_id: "u1" }] };
    mocks.rebuildCalls = [];
    mocks.players.mockReset();
    mocks.players.mockImplementation(async () => [
      { id: "u1", github_login: "u1", is_sponsor: false },
      { id: "u2", github_login: "u2", is_sponsor: false },
    ]);
    mocks.rows.mockReset();
    mocks.rows.mockImplementation(async () => [
      entry("u1", { scoreV2: 700, tier: "platinum" }),
      entry("u2", { scoreV2: 400, tier: "gold" }),
    ]);
    mocks.assemble.mockReset();
    mocks.assemble.mockImplementation((rows: LeaderboardEntry[]) =>
      payload(rows)
    );
    mocks.refresh.mockImplementation(async ({ period }: { period: string }) =>
      payload([
        entry("u1", {
          scoreV2: period === "all" ? 800 : 700,
          tier: "platinum",
          xp: 5000,
          level: 14,
        }),
        entry("u2", { scoreV2: 400, tier: "gold", xp: 900, level: 5 }),
      ])
    );
  });

  it("writes one snapshot per user per period for the day", async () => {
    const { captureGamification } =
      await import("@/lib/gamification/persistence");
    const summary = await captureGamification(new Date("2026-11-02T00:15:00Z"));

    expect(summary.snapshots).toEqual({ week: 2, month: 2, all: 2 });
    const snaps = tables("leaderboard_snapshots");
    expect(snaps).toHaveLength(3);
    expect(snaps[0].options).toEqual({
      onConflict: "user_id,period,captured_on",
    });
    expect(snaps[0].rows[0]).toMatchObject({
      user_id: "u1",
      captured_on: "2026-11-02",
      rank: 1,
      score_v2: 700,
      tier: "platinum",
    });
  });

  it("takes XP from the all-time board and tier and rank from the month board", async () => {
    const { captureGamification } =
      await import("@/lib/gamification/persistence");
    await captureGamification(new Date("2026-11-02T00:15:00Z"));

    const [progress] = tables("user_progress");
    expect(progress.options).toEqual({ onConflict: "user_id" });
    expect(progress.rows).toContainEqual({
      user_id: "u2",
      xp: 900,
      level: 5,
      tier: "gold",
      best_tier: "gold",
      best_rank: 2,
    });
  });

  it("does not close the current month mid-month", async () => {
    const { captureGamification } =
      await import("@/lib/gamification/persistence");
    const summary = await captureGamification(new Date("2026-11-15T00:15:00Z"));
    expect(summary.seasonClosed).toBeNull();
    expect(tables("season_results")).toHaveLength(0);
    expect(mocks.rows).not.toHaveBeenCalled();
  });

  it("closes the previous month's season on the 1st, without overwriting", async () => {
    const { captureGamification } =
      await import("@/lib/gamification/persistence");
    const summary = await captureGamification(new Date("2026-12-01T00:15:00Z"));

    expect(summary.seasonClosed).toBe("2026-11");
    const [season] = tables("season_results");
    expect(season.options).toEqual({
      onConflict: "season,user_id",
      ignoreDuplicates: true,
    });
    expect(season.rows[0]).toMatchObject({
      season: "2026-11",
      user_id: "u1",
      rank: 1,
    });
    // Scored over November's calendar month, not the rolling board.
    expect(mocks.rows).toHaveBeenCalledWith(expect.anything(), "month", {
      window: {
        season: "2026-11",
        start: "2026-11-01",
        endExclusive: "2026-12-01",
        cacheScope: "season:2026-11",
      },
    });
  });

  it("archives the calendar-month standings, not the rolling month board", async () => {
    // The rolling board has u1 on top; over November itself u2 scored more.
    mocks.rows.mockImplementation(async () => [
      entry("u1", { scoreV2: 100, tier: "bronze" }),
      entry("u2", { scoreV2: 900, tier: "platinum" }),
    ]);
    const { captureGamification } =
      await import("@/lib/gamification/persistence");
    await captureGamification(new Date("2026-12-01T00:15:00Z"));

    const [season] = tables("season_results");
    expect(season.rows).toEqual([
      {
        season: "2026-11",
        user_id: "u2",
        rank: 1,
        score_v2: 900,
        tier: "platinum",
      },
      {
        season: "2026-11",
        user_id: "u1",
        rank: 2,
        score_v2: 100,
        tier: "bronze",
      },
    ]);
  });

  it("closes a season the 1st missed, over the same calendar month", async () => {
    const { captureGamification } =
      await import("@/lib/gamification/persistence");
    const summary = await captureGamification(new Date("2026-12-03T00:15:00Z"));

    expect(summary.seasonClosed).toBe("2026-11");
    expect(summary.seasonResults).toBe(2);
    expect(mocks.rows).toHaveBeenCalledWith(expect.anything(), "month", {
      window: expect.objectContaining({
        season: "2026-11",
        start: "2026-11-01",
        endExclusive: "2026-12-01",
      }),
    });
    const [season] = tables("season_results");
    expect(season.rows.map((row) => row.user_id)).toEqual(["u1", "u2"]);
  });

  it("leaves a season that is already closed alone", async () => {
    mocks.stored.season_results = [{ season: "2026-11", user_id: "u1" }];
    const { captureGamification } =
      await import("@/lib/gamification/persistence");
    const summary = await captureGamification(new Date("2026-12-03T00:15:00Z"));

    expect(summary.seasonClosed).toBeNull();
    expect(tables("season_results")).toHaveLength(0);
    // No archive build at all once the season is recorded.
    expect(mocks.rows).not.toHaveBeenCalled();
  });

  it("closes December into the right year", async () => {
    const { captureGamification } =
      await import("@/lib/gamification/persistence");
    const summary = await captureGamification(new Date("2027-01-01T00:15:00Z"));
    expect(summary.seasonClosed).toBe("2026-12");
  });

  it("refreshes cached rank movement and progress once everything is written", async () => {
    mocks.revalidateTag.mockClear();
    const { captureGamification } =
      await import("@/lib/gamification/persistence");
    await captureGamification(new Date("2026-11-02T00:15:00Z"));
    expect(mocks.revalidateTag).toHaveBeenCalledWith("gamification", {
      expire: 0,
    });
  });

  it("fails loudly when a write fails, so the cron reports an error", async () => {
    mocks.failTable = "user_progress";
    const { captureGamification } =
      await import("@/lib/gamification/persistence");
    await expect(
      captureGamification(new Date("2026-11-02T00:15:00Z"))
    ).rejects.toThrow(/Saving progress failed/);
  });
});

describe("runGamificationSteps", () => {
  const now = new Date("2026-11-02T00:15:00Z");
  // The budget runs on the real clock; `now` only names the day.
  const later = Date.now() + 60_000;
  const board = (period: string) =>
    payload([
      entry("u1", { scoreV2: period === "all" ? 800 : 700, tier: "platinum" }),
      entry("u2", { scoreV2: 400, tier: "gold" }),
    ]);

  beforeEach(() => {
    vi.resetModules();
    mocks.upserts = [];
    mocks.failTable = null;
    mocks.stored = { season_results: [{ season: "2026-10", user_id: "u1" }] };
    mocks.rebuildCalls = [];
    mocks.archive.mockReset();
    mocks.archive.mockImplementation(() =>
      payload([
        entry("u2", { scoreV2: 900, tier: "platinum" }),
        entry("u1", { scoreV2: 100, tier: "bronze" }),
      ])
    );
    mocks.refresh.mockReset();
    mocks.refresh.mockImplementation(async ({ period }: { period: string }) =>
      board(period)
    );
    mocks.saved.mockReset();
    mocks.saved.mockImplementation(async (period: string) => board(period));
  });

  it("rebuilds one board per call, then saves the day from the saved boards", async () => {
    const { runGamificationSteps } =
      await import("@/lib/gamification/persistence");
    const calls: string[][] = [];
    let cursor: string | null = null;
    do {
      const result = await runGamificationSteps(cursor, later, now);
      calls.push(result.ran);
      cursor = result.nextCursor;
    } while (cursor && calls.length < 10);

    expect(calls).toEqual([["week"], ["month"], ["all", "save"]]);
    expect(mocks.refresh).toHaveBeenCalledTimes(3);
    expect(tables("leaderboard_snapshots")).toHaveLength(3);
    expect(tables("leaderboard_snapshots")[0].rows[0]).toMatchObject({
      captured_on: "2026-11-02",
    });
  });

  it("starts over when the cursor is from an earlier day", async () => {
    const { runGamificationSteps } =
      await import("@/lib/gamification/persistence");
    const result = await runGamificationSteps("2026-11-01:3", later, now);
    expect(result.ran).toEqual(["week"]);
    expect(result.nextCursor).toBe("2026-11-02:1");
    expect(tables("leaderboard_snapshots")).toHaveLength(0);
  });

  it("rebuilds a board whose saved copy is gone instead of saving without it", async () => {
    mocks.saved.mockImplementation(async (period: string) =>
      period === "month" ? null : board(period)
    );
    const { runGamificationSteps } =
      await import("@/lib/gamification/persistence");
    const result = await runGamificationSteps("2026-11-02:3", later, now);
    expect(result.ran).toEqual(["month"]);
    expect(result.nextCursor).toBe("2026-11-02:2");
    expect(tables("leaderboard_snapshots")).toHaveLength(0);
  });

  it("closes the previous season from the chunked archive build", async () => {
    mocks.stored = {};
    const { runGamificationSteps } =
      await import("@/lib/gamification/persistence");
    let result;
    let cursor: string | null = null;
    do {
      result = await runGamificationSteps(
        cursor,
        later,
        new Date("2026-12-01T00:15:00Z")
      );
      cursor = result.nextCursor;
    } while (cursor);

    expect(result.nextCursor).toBeNull();
    expect(result.summary?.seasonClosed).toBe("2026-11");
    expect(result.summary?.seasonResults).toBe(2);
    const [season] = tables("season_results");
    expect(season.rows[0]).toMatchObject({
      season: "2026-11",
      user_id: "u2",
      rank: 1,
    });
    // The archive build is asked for November's window, after the boards.
    expect(mocks.rebuildCalls.at(-1)).toEqual([
      "month",
      null,
      later,
      expect.objectContaining({
        season: "2026-11",
        start: "2026-11-01",
        endExclusive: "2026-12-01",
      }),
    ]);
  });

  it("starts no rebuild once the time budget is spent", async () => {
    const { runGamificationSteps } =
      await import("@/lib/gamification/persistence");
    const result = await runGamificationSteps(null, Date.now() - 1, now);
    expect(result.ran).toEqual([]);
    expect(result.nextCursor).toBe("2026-11-02:0");
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
