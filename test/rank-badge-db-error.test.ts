import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Result = { data?: unknown; count?: number | null; error: unknown };

const mocks = vi.hoisted(() => ({
  /** Results per table, handed out in call order. */
  results: {} as Record<string, Result[]>,
  getLeaderboardData: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => unknown) => fn,
}));
vi.mock("@/lib/supabase-admin", () => {
  // Every builder method chains; awaiting the chain (or maybeSingle) gives
  // the next queued result for that table.
  const from = (table: string) => {
    const next = () => {
      const queued = mocks.results[table]?.shift();
      if (!queued) throw new Error(`unexpected read of ${table}`);
      return Promise.resolve(queued);
    };
    const query: Record<string, unknown> = {};
    for (const m of ["select", "ilike", "eq", "order", "limit"]) {
      query[m] = () => query;
    }
    query.maybeSingle = next;
    query.then = (
      resolve: (value: Result) => unknown,
      reject: (reason: unknown) => unknown
    ) => next().then(resolve, reject);
    return query;
  };
  return { isSupabaseAdminAvailable: true, supabaseAdmin: { from } };
});
vi.mock("@/lib/leaderboard", () => ({
  getLeaderboardData: mocks.getLeaderboardData,
}));
vi.mock("@/lib/error-handler", () => ({ logError: mocks.logError }));

import { getRankBadgeRow } from "@/lib/gamification/queries";
import { getRankRow } from "@/lib/gamification/live-rank";
import { GET } from "@/app/api/badge/rank/route";
import { RATE_LIMITED_BADGE_CACHE_CONTROL } from "@/lib/gamification/badge-last-good";

const DB_ERROR = {
  code: "57014",
  message: "canceling statement due to timeout",
};

const SNAPSHOT = {
  captured_on: "2026-12-14",
  rank: 3,
  tier: "gold",
  score_v2: 640,
  streak: 12,
  commits: 300,
  prs: 20,
};

/** A public, opted-in member with a snapshot, as the four reads return it. */
function rankedMember(): void {
  mocks.results = {
    users: [{ data: { id: "u1" }, error: null }],
    leaderboard_snapshots: [
      { data: [SNAPSHOT], error: null },
      { count: 40, error: null },
    ],
    user_progress: [{ data: { xp: 5000, level: 18 }, error: null }],
  };
}

const req = (qs: string) =>
  new NextRequest(`http://localhost/api/badge/rank?${qs}`);

beforeEach(() => {
  mocks.getLeaderboardData.mockReset();
  mocks.logError.mockReset();
  rankedMember();
});

describe("getRankBadgeRow when a read fails", () => {
  it("returns the row when every read succeeds", async () => {
    await expect(getRankBadgeRow("dev", "all")).resolves.toMatchObject({
      rank: 3,
      total: 40,
      level: 18,
    });
  });

  it("throws instead of reporting a ranked member as not ranked", async () => {
    mocks.results.users = [{ data: null, error: DB_ERROR }];
    await expect(getRankBadgeRow("dev", "all")).rejects.toBe(DB_ERROR);
  });

  it("throws when the snapshot read fails", async () => {
    mocks.results.leaderboard_snapshots = [{ data: null, error: DB_ERROR }];
    await expect(getRankBadgeRow("dev", "all")).rejects.toBe(DB_ERROR);
  });

  it("throws rather than drawing 'of N' from the rank when the count fails", async () => {
    mocks.results.leaderboard_snapshots[1] = { count: null, error: DB_ERROR };
    await expect(getRankBadgeRow("dev", "all")).rejects.toBe(DB_ERROR);
  });
});

describe("GET /api/badge/rank when a read fails", () => {
  it("serves a short-lived 'rank unavailable' badge, not 'not ranked yet'", async () => {
    mocks.results.users = [{ data: null, error: DB_ERROR }];

    const res = await GET(req("user=dev"));
    const svg = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(
      RATE_LIMITED_BADGE_CACHE_CONTROL
    );
    expect(svg).toContain("DevTrack: rank unavailable");
    expect(svg).not.toContain("not ranked yet");
    expect(mocks.logError).toHaveBeenCalledOnce();
  });

  it("still says 'not ranked yet' for someone who isn't on the board", async () => {
    mocks.results.users = [{ data: null, error: null }];

    const res = await GET(req("user=dev"));

    expect(res.status).toBe(200);
    expect(await res.text()).toContain("DevTrack: not ranked yet");
  });
});

describe("GET /api/badge/rank and hidden contributions", () => {
  const badgeWith = async (publicWidgets: Result) => {
    mocks.results.users.push(publicWidgets);
    return (await GET(req("user=dev"))).text();
  };

  it("shows the level when contributions are public", async () => {
    const svg = await badgeWith({
      data: { public_widgets: ["contributions"] },
      error: null,
    });
    expect(svg).toContain("level 18");
  });

  it("leaves the level off when they are hidden", async () => {
    const svg = await badgeWith({
      data: { public_widgets: ["streak"] },
      error: null,
    });
    expect(svg).toContain("DevTrack: #3 of 40");
    expect(svg).not.toContain("level");
  });

  it("leaves the level off when the settings can't be read", async () => {
    const svg = await badgeWith({ data: null, error: DB_ERROR });
    expect(svg).toContain("DevTrack: #3 of 40");
    expect(svg).not.toContain("level");
  });
});

describe("getRankRow when the snapshot read fails", () => {
  it("falls back to the live board", async () => {
    mocks.results.users = [{ data: null, error: DB_ERROR }];
    mocks.getLeaderboardData.mockResolvedValue({
      leaders: {
        streak: [
          {
            id: "u1",
            username: "dev",
            scoreV2: 640,
            tier: "gold",
            score: 640,
            streak: 12,
            commits: 300,
            prs: 20,
          },
        ],
      },
    });

    await expect(getRankRow("dev", "all")).resolves.toMatchObject({
      rank: 1,
      total: 1,
    });
  });
});
