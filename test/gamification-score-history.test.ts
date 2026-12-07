import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "user-1" } as { id: string } | null,
  snapshots: [] as Array<Record<string, unknown>>,
  calls: [] as Array<{ table: string; filters: unknown[][]; limit?: number }>,
}));

vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));

vi.mock("@/lib/supabase-admin", () => ({
  isSupabaseAdminAvailable: true,
  supabaseAdmin: {
    from: (table: string) => {
      const call: { table: string; filters: unknown[][]; limit?: number } = {
        table,
        filters: [],
      };
      mocks.calls.push(call);
      const builder = {
        select: () => builder,
        ilike: (...args: unknown[]) => {
          call.filters.push(["ilike", ...args]);
          return builder;
        },
        eq: (...args: unknown[]) => {
          call.filters.push(["eq", ...args]);
          return builder;
        },
        order: (...args: unknown[]) => {
          call.filters.push(["order", ...args]);
          return builder;
        },
        limit: (value: number) => {
          call.limit = value;
          return builder;
        },
        maybeSingle: async () => ({ data: mocks.user, error: null }),
        then: (
          resolve: (value: unknown) => unknown,
          reject: (error: unknown) => unknown
        ) =>
          Promise.resolve({ data: mocks.snapshots, error: null }).then(
            resolve,
            reject
          ),
      };
      return builder;
    },
  },
}));

import { getScoreHistoryForLogin } from "@/lib/gamification/queries";

describe("getScoreHistoryForLogin", () => {
  beforeEach(() => {
    mocks.user = { id: "user-1" };
    mocks.snapshots = [];
    mocks.calls = [];
  });

  it("requires both public visibility and leaderboard opt-in", async () => {
    mocks.user = null;

    await expect(getScoreHistoryForLogin("DevUser", "month")).resolves.toBe(
      null
    );
    expect(mocks.calls).toHaveLength(1);
    expect(mocks.calls[0].filters).toContainEqual(["eq", "is_public", true]);
    expect(mocks.calls[0].filters).toContainEqual([
      "eq",
      "leaderboard_opt_in",
      true,
    ]);
  });

  it("returns only the selected period's recent snapshots in date order", async () => {
    mocks.snapshots = [
      {
        captured_on: "2026-12-03",
        rank: 2,
        score_v2: 720,
        tier: "diamond",
      },
      {
        captured_on: "2026-12-02",
        rank: 4,
        score_v2: 710,
        tier: "platinum",
      },
    ];

    await expect(getScoreHistoryForLogin("DevUser", "month")).resolves.toEqual([
      {
        capturedOn: "2026-12-02",
        rank: 4,
        score: 710,
        tier: "platinum",
      },
      {
        capturedOn: "2026-12-03",
        rank: 2,
        score: 720,
        tier: "diamond",
      },
    ]);

    expect(mocks.calls[1].filters).toContainEqual(["eq", "user_id", "user-1"]);
    expect(mocks.calls[1].filters).toContainEqual(["eq", "period", "month"]);
    expect(mocks.calls[1].limit).toBe(365);
  });

  it("returns an empty list for an eligible user without snapshots", async () => {
    await expect(getScoreHistoryForLogin("DevUser", "all")).resolves.toEqual(
      []
    );
  });
});
