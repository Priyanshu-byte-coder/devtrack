/**
 * Clearing the leaderboard cache must expire the Next.js data cache at once.
 * `revalidateTag(tag, {})` is stale-while-revalidate, which showed the old
 * board to the first visitor after someone joined.
 */
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  revalidateTag: vi.fn(),
  cacheSet: vi.fn(),
  invalidateLeaderboardCache: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({ githubRequest: vi.fn() }));
vi.mock("@/lib/crypto", () => ({ decryptToken: vi.fn(() => null) }));
vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: vi.fn(),
  cacheSet: mocks.cacheSet,
  cacheDelete: vi.fn(),
  invalidateLeaderboardCache: mocks.invalidateLeaderboardCache,
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: mocks.revalidateTag,
}));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: mocks.from } }));

import {
  clearLeaderboardCache,
  refreshLeaderboardCache,
} from "@/lib/leaderboard";

describe("clearLeaderboardCache", () => {
  it("expires the leaderboard tag immediately", async () => {
    await clearLeaderboardCache();
    expect(mocks.revalidateTag).toHaveBeenCalledWith("leaderboard", {
      expire: 0,
    });
  });
});

describe("refreshLeaderboardCache", () => {
  it("rebuilds all periods when called without a period filter", async () => {
    mocks.revalidateTag.mockClear();
    mocks.cacheSet.mockClear();
    mocks.invalidateLeaderboardCache.mockClear();
    mocks.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            order: () => ({
              limit: () => Promise.resolve({ data: [], error: null }),
            }),
          }),
        }),
      }),
    });

    await refreshLeaderboardCache();

    expect(mocks.invalidateLeaderboardCache).toHaveBeenCalledWith("all");
    expect(mocks.invalidateLeaderboardCache).toHaveBeenCalledWith("month");
    expect(mocks.invalidateLeaderboardCache).toHaveBeenCalledWith("week");
    expect(mocks.cacheSet).toHaveBeenCalledWith(
      "leaderboard:v1:all",
      expect.any(Object),
      expect.any(Number)
    );
    expect(mocks.cacheSet).toHaveBeenCalledWith(
      "leaderboard:v1:month",
      expect.any(Object),
      expect.any(Number)
    );
    expect(mocks.cacheSet).toHaveBeenCalledWith(
      "leaderboard:v1:week",
      expect.any(Object),
      expect.any(Number)
    );
    expect(mocks.revalidateTag).toHaveBeenCalledWith("leaderboard", {
      expire: 0,
    });
  });
});
