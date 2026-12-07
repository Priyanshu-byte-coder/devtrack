import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
  getLeaderboardData: vi.fn(),
  filterLeaderboardByLanguage: vi.fn(),
  getUpstashConfig: vi.fn(),
  upstashRateLimitFixedWindow: vi.fn(),
  upstashTryAcquireLock: vi.fn(),
  upstashReleaseLock: vi.fn(),
}));

vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: mocks.cacheGet,
  cacheSet: mocks.cacheSet,
  isMetricsCacheBypassed: () => false,
}));

vi.mock("@/lib/leaderboard", () => ({
  CACHE_STALE_SECONDS: 21600,
  LEADERBOARD_BUILD_LOCK_KEY: "leaderboard:build-lock:v1",
  getLeaderboardCacheKey: (period = "month") => `leaderboard:v1:${period}`,
  getLeaderboardData: mocks.getLeaderboardData,
  filterLeaderboardByLanguage: mocks.filterLeaderboardByLanguage,
  isFresh: () => false,
}));

vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mocks.getUpstashConfig,
  upstashRateLimitFixedWindow: mocks.upstashRateLimitFixedWindow,
  upstashTryAcquireLock: mocks.upstashTryAcquireLock,
  upstashReleaseLock: mocks.upstashReleaseLock,
}));

import { GET } from "@/app/api/leaderboard/route";

const boardPayload = {
  generatedAt: "2026-12-04T00:00:00.000Z",
  refreshSeconds: 10800,
  leaders: { streak: [], commits: [], prs: [] },
};

describe("GET /api/leaderboard distributed build lock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cacheGet.mockResolvedValue(null);
    mocks.cacheSet.mockResolvedValue(undefined);
    mocks.getUpstashConfig.mockReturnValue({
      url: "https://redis.test",
      token: "token",
    });
    mocks.upstashRateLimitFixedWindow.mockResolvedValue({ allowed: true });
    mocks.upstashTryAcquireLock.mockResolvedValue(true);
    mocks.upstashReleaseLock.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("releases the build lock with its owner token after a successful build", async () => {
    mocks.getLeaderboardData.mockResolvedValue(boardPayload);

    const res = await GET(
      new NextRequest("http://localhost/api/leaderboard?period=all")
    );

    expect(res.status).toBe(200);
    expect(mocks.upstashTryAcquireLock).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "leaderboard:build-lock:v1:leaderboard:v1:all",
        ttlSeconds: 300,
        value: expect.any(String),
      })
    );
    const lockToken = mocks.upstashTryAcquireLock.mock.calls[0][0].value;
    expect(mocks.upstashReleaseLock).toHaveBeenCalledWith({
      key: "leaderboard:build-lock:v1:leaderboard:v1:all",
      value: lockToken,
    });
  });

  it("releases the build lock when getLeaderboardData returns null", async () => {
    mocks.getLeaderboardData.mockResolvedValue(null);

    const res = await GET(
      new NextRequest("http://localhost/api/leaderboard?period=month")
    );

    expect(res.status).toBe(500);
    const lockToken = mocks.upstashTryAcquireLock.mock.calls[0][0].value;
    expect(mocks.upstashReleaseLock).toHaveBeenCalledWith({
      key: "leaderboard:build-lock:v1:leaderboard:v1:month",
      value: lockToken,
    });
  });

  it("releases the build lock when getLeaderboardData throws", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getLeaderboardData.mockRejectedValue(new Error("boom"));

    const res = await GET(
      new NextRequest("http://localhost/api/leaderboard?period=week")
    );

    expect(res.status).toBe(500);
    const lockToken = mocks.upstashTryAcquireLock.mock.calls[0][0].value;
    expect(mocks.upstashReleaseLock).toHaveBeenCalledWith({
      key: "leaderboard:build-lock:v1:leaderboard:v1:week",
      value: lockToken,
    });
    errSpy.mockRestore();
  });

  it("returns 503 and does not release another worker's lock when lock acquisition fails", async () => {
    mocks.upstashTryAcquireLock.mockResolvedValue(false);

    const res = await GET(
      new NextRequest("http://localhost/api/leaderboard?period=all")
    );

    expect(res.status).toBe(503);
    expect(mocks.getLeaderboardData).not.toHaveBeenCalled();
    expect(mocks.upstashReleaseLock).not.toHaveBeenCalled();
  });

  it("uses the memory fallback and ignores spoofed forwarding IPs without a trusted proxy", async () => {
    const originalTrustedProxy = process.env.TRUSTED_PROXY;
    process.env.TRUSTED_PROXY = "none";
    mocks.getUpstashConfig.mockReturnValue(null);
    mocks.getLeaderboardData.mockResolvedValue(boardPayload);

    try {
      for (let requestNumber = 0; requestNumber < 20; requestNumber += 1) {
        const res = await GET(
          new NextRequest("http://localhost/api/leaderboard", {
            headers: { "x-forwarded-for": `198.51.100.${requestNumber + 1}` },
          })
        );
        expect(res.status).toBe(200);
      }

      const limited = await GET(
        new NextRequest("http://localhost/api/leaderboard", {
          headers: { "x-forwarded-for": "203.0.113.99" },
        })
      );

      expect(limited.status).toBe(429);
      expect(limited.headers.get("retry-after")).toBeTruthy();
      expect(mocks.upstashRateLimitFixedWindow).not.toHaveBeenCalled();
    } finally {
      if (originalTrustedProxy === undefined) {
        delete process.env.TRUSTED_PROXY;
      } else {
        process.env.TRUSTED_PROXY = originalTrustedProxy;
      }
    }
  });
});
