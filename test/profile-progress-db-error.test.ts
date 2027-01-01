import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data?: unknown; error: unknown };

const mocks = vi.hoisted(() => ({
  /** Results per table, handed out in call order. */
  results: {} as Record<string, Result[]>,
  /** Values unstable_cache has kept, by key. */
  cache: new Map<string, unknown>(),
  /** Every .eq() filter: [table, column, value]. */
  filters: [] as unknown[][],
}));

vi.mock("server-only", () => ({}));
// Like Next: a resolved value is kept, a rejection is not.
vi.mock("next/cache", () => ({
  unstable_cache:
    (fn: () => Promise<unknown>, keyParts: string[]) => async () => {
      const key = keyParts.join("|");
      if (mocks.cache.has(key)) return mocks.cache.get(key);
      const value = await fn();
      mocks.cache.set(key, value);
      return value;
    },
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
    query.eq = (...args: unknown[]) => {
      mocks.filters.push([table, ...args]);
      return query;
    };
    query.maybeSingle = next;
    query.then = (
      resolve: (value: Result) => unknown,
      reject: (reason: unknown) => unknown
    ) => next().then(resolve, reject);
    return query;
  };
  return { isSupabaseAdminAvailable: true, supabaseAdmin: { from } };
});

import {
  getProgressForLogin,
  getPublicWidgetsForLogin,
  getScoreHistoryForLogin,
} from "@/lib/gamification/queries";

const DB_ERROR = {
  code: "57014",
  message: "canceling statement due to statement timeout",
};

const USER = { data: { id: "u1" }, error: null };
const PROGRESS_ROW = {
  user_id: "u1",
  xp: 5000,
  level: 18,
  tier: "gold",
  best_tier: "gold",
  best_rank: 3,
};
const SNAPSHOT = {
  captured_on: "2026-12-15",
  rank: 3,
  score_v2: 640,
  tier: "gold",
};

beforeEach(() => {
  mocks.results = {};
  mocks.cache.clear();
  mocks.filters = [];
});

describe("getProgressForLogin when a read fails", () => {
  it("throws when the user read fails", async () => {
    mocks.results.users = [{ data: null, error: DB_ERROR }];
    await expect(getProgressForLogin("dev")).rejects.toBe(DB_ERROR);
  });

  it("throws when the progress read fails", async () => {
    mocks.results.users = [USER];
    mocks.results.user_progress = [{ data: null, error: DB_ERROR }];
    await expect(getProgressForLogin("dev")).rejects.toBe(DB_ERROR);
  });

  it("shows the level again on the next load instead of a cached null", async () => {
    mocks.results.users = [{ data: null, error: DB_ERROR }, USER];
    mocks.results.user_progress = [{ data: PROGRESS_ROW, error: null }];

    await getProgressForLogin("dev").catch(() => null);

    await expect(getProgressForLogin("dev")).resolves.toMatchObject({
      level: 18,
      tier: "gold",
    });
  });

  it("still returns null for a private or unknown profile", async () => {
    mocks.results.users = [{ data: null, error: null }];
    await expect(getProgressForLogin("dev")).resolves.toBeNull();
  });
});

describe("getProgressForLogin for people who left the leaderboard", () => {
  it("only reads members who are on it", async () => {
    mocks.results.users = [{ data: null, error: null }];
    await expect(getProgressForLogin("dev")).resolves.toBeNull();
    expect(mocks.filters).toContainEqual(["users", "is_public", true]);
    expect(mocks.filters).toContainEqual(["users", "leaderboard_opt_in", true]);
  });
});

describe("getPublicWidgetsForLogin", () => {
  it("throws when the read fails, and asks again next time", async () => {
    mocks.results.users = [
      { data: null, error: DB_ERROR },
      { data: { public_widgets: ["prs"] }, error: null },
    ];
    await expect(getPublicWidgetsForLogin("dev")).rejects.toBe(DB_ERROR);
    await expect(getPublicWidgetsForLogin("dev")).resolves.toEqual(["prs"]);
  });
});

describe("getScoreHistoryForLogin when a read fails", () => {
  it("throws when the snapshot read fails", async () => {
    mocks.results.users = [USER];
    mocks.results.leaderboard_snapshots = [{ data: null, error: DB_ERROR }];
    await expect(getScoreHistoryForLogin("dev", "all")).rejects.toBe(DB_ERROR);
  });

  it("shows the history again on the next load instead of a cached null", async () => {
    mocks.results.users = [{ data: null, error: DB_ERROR }, USER];
    mocks.results.leaderboard_snapshots = [{ data: [SNAPSHOT], error: null }];

    await getScoreHistoryForLogin("dev", "all").catch(() => null);

    await expect(getScoreHistoryForLogin("dev", "all")).resolves.toEqual([
      { capturedOn: "2026-12-15", rank: 3, score: 640, tier: "gold" },
    ]);
  });

  it("still returns null for a member who isn't opted in", async () => {
    mocks.results.users = [{ data: null, error: null }];
    await expect(getScoreHistoryForLogin("dev", "all")).resolves.toBeNull();
  });
});
