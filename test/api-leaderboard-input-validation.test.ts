import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
  getLeaderboardData: vi.fn(),
  filterLeaderboardByLanguage: vi.fn(),
}));

vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: mocks.cacheGet,
  cacheSet: mocks.cacheSet,
  isMetricsCacheBypassed: (req: NextRequest) =>
    req.nextUrl.searchParams.get("refresh") === "1",
}));

vi.mock("@/lib/leaderboard", () => ({
  CACHE_STALE_SECONDS: 21600,
  LEADERBOARD_BUILD_LOCK_KEY: "leaderboard:build-lock:v1",
  getLeaderboardCacheKey: (period = "month") => `leaderboard:v1:${period}`,
  readSavedBoard: mocks.cacheGet,
  getLeaderboardData: mocks.getLeaderboardData,
  filterLeaderboardByLanguage: mocks.filterLeaderboardByLanguage,
  isFresh: () => true,
}));

// No Redis: the route falls back to its in-memory limiter.
vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: () => null,
  upstashRateLimitFixedWindow: vi.fn(),
  upstashTryAcquireLock: vi.fn(),
  upstashReleaseLock: vi.fn(),
}));

const board = {
  generatedAt: "2026-12-08T00:00:00.000Z",
  refreshSeconds: 10800,
  leaders: { streak: [], commits: [], prs: [] },
};

function get(query = "", headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost/api/leaderboard${query}`, {
    headers,
  });
}

describe("GET /api/leaderboard input validation", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("CRON_SECRET", "cron-secret");
    mocks.cacheGet.mockResolvedValue(board);
    mocks.getLeaderboardData.mockResolvedValue(board);
    mocks.filterLeaderboardByLanguage.mockImplementation(async (b) => b);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects a language with extra search qualifiers", async () => {
    const { GET } = await import("@/app/api/leaderboard/route");
    const res = await GET(
      get(`?lang=${encodeURIComponent("python is:private payments in:name")}`, {
        "x-real-ip": "203.0.113.1",
      })
    );
    expect(res.status).toBe(400);
    expect(mocks.filterLeaderboardByLanguage).not.toHaveBeenCalled();
  });

  it("accepts a listed language, case-insensitively", async () => {
    const { GET } = await import("@/app/api/leaderboard/route");
    const res = await GET(
      get("?lang=TypeScript", { "x-real-ip": "203.0.113.2" })
    );
    expect(res.status).toBe(200);
    // Served from the per-language cache entry, keyed on the canonical value.
    expect(mocks.cacheGet).toHaveBeenCalledWith(
      expect.stringMatching(/:typescript$/)
    );
  });

  it("doesn't let a rotating cf-connecting-ip header escape the rate limit", async () => {
    const { GET } = await import("@/app/api/leaderboard/route");
    const statuses: number[] = [];
    for (let i = 0; i < 25; i++) {
      const res = await GET(
        get("", {
          "x-real-ip": "203.0.113.3",
          "cf-connecting-ip": `10.9.8.${i}`,
        })
      );
      statuses.push(res.status);
    }
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
  });

  it("ignores refresh=1 from an anonymous caller and serves the cache", async () => {
    const { GET } = await import("@/app/api/leaderboard/route");
    const res = await GET(get("?refresh=1", { "x-real-ip": "203.0.113.4" }));
    expect(res.status).toBe(200);
    expect(mocks.getLeaderboardData).not.toHaveBeenCalled();
  });

  it("honours refresh=1 with the cron secret", async () => {
    const { GET } = await import("@/app/api/leaderboard/route");
    await GET(
      get("?refresh=1", {
        "x-real-ip": "203.0.113.5",
        authorization: "Bearer cron-secret",
      })
    );
    expect(mocks.getLeaderboardData).toHaveBeenCalled();
  });
});
