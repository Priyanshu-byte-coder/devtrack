import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/commit-times/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  collectAuthorCommits: vi.fn(),
  requireUnthrottled: vi.fn(),
  isMetricsCacheBypassed: vi.fn(),
  metricsCacheKey: vi.fn(),
  withMetricsCache: vi.fn(),
  githubRateLimitResponse: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/github-search", () => ({
  collectAuthorCommits: mocks.collectAuthorCommits,
  requireUnthrottled: mocks.requireUnthrottled,
  resetCommitTimelines: vi.fn(),
}));

vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: mocks.isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS: { contributions: 300 },
  metricsCacheKey: mocks.metricsCacheKey,
  withMetricsCache: mocks.withMetricsCache,
}));

vi.mock("@/lib/github-rate-limit", () => ({
  githubRateLimitResponse: mocks.githubRateLimitResponse,
}));

function makeRequest(query = "") {
  return new NextRequest(`http://localhost/api/metrics/commit-times${query}`);
}

describe("GET /api/metrics/commit-times", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      accessToken: "gho_token",
      githubId: "gh-1",
      githubLogin: "octocat",
    });
    mocks.isMetricsCacheBypassed.mockReturnValue(false);
    mocks.metricsCacheKey.mockReturnValue("cache-key-1");
    mocks.withMetricsCache.mockImplementation(
      async (_opts: unknown, fn: () => Promise<unknown>) => fn()
    );
    mocks.collectAuthorCommits.mockResolvedValue({ items: [] });
    mocks.requireUnthrottled.mockImplementation((res: unknown) => res);
    mocks.githubRateLimitResponse.mockReturnValue(null);
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getServerSession.mockResolvedValueOnce(null);

    const res = await GET(makeRequest());

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.withMetricsCache).not.toHaveBeenCalled();
  });

  it("builds 7x24 matrix and computes peakDay, peakHour, and peakCount", async () => {
    // 2026-11-30 is Monday (day=1), 14:00 UTC (TZ=UTC in test/setup.ts)
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        { commit: { author: { date: "2026-11-30T14:10:00.000Z" } } },
        { commit: { author: { date: "2026-11-30T14:45:00.000Z" } } },
        { commit: { author: { date: "2026-11-29T09:00:00.000Z" } } },
      ],
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.matrix).toHaveLength(7);
    expect(body.matrix[0]).toHaveLength(24);
    expect(body.peakDay).toBe(1);
    expect(body.peakHour).toBe(14);
    expect(body.peakCount).toBe(2);
    expect(body.matrix[1][14]).toBe(2);
    expect(body.matrix[0][9]).toBe(1);
  });

  it("buckets weekday and hour on the viewer's clock when timeZone is given", async () => {
    // Monday 23:30 UTC is Tuesday 05:00 in Asia/Kolkata (+05:30).
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        { commit: { author: { date: "2026-11-30T23:30:00.000Z" } } },
        { commit: { author: { date: "2026-11-30T23:45:00.000Z" } } },
      ],
    });

    const res = await GET(makeRequest("?timeZone=Asia%2FKolkata"));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.timeZone).toBe("Asia/Kolkata");
    expect(body.matrix[2][5]).toBe(2);
    expect(body.matrix[1][23]).toBe(0);
    expect(body.peakDay).toBe(2);
    expect(body.peakHour).toBe(5);
  });

  it("falls back to UTC for an unknown timeZone and reports it", async () => {
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [{ commit: { author: { date: "2026-11-30T23:30:00.000Z" } } }],
    });

    const res = await GET(makeRequest("?timeZone=Not%2FAZone"));
    const body = await res.json();
    expect(body.timeZone).toBe("UTC");
    expect(body.matrix[1][23]).toBe(1);
  });

  it("keys the cache by time zone so zones never share a heatmap", async () => {
    await GET(makeRequest("?timeZone=Asia%2FKolkata"));
    await GET(makeRequest());

    expect(mocks.metricsCacheKey).toHaveBeenNthCalledWith(
      1,
      "gh-1",
      "commit-times",
      { days: 90, timeZone: "Asia/Kolkata" }
    );
    expect(mocks.metricsCacheKey).toHaveBeenNthCalledWith(
      2,
      "gh-1",
      "commit-times",
      { days: 90, timeZone: "UTC" }
    );
  });

  it("passes bypass flag to withMetricsCache and collectAuthorCommits", async () => {
    mocks.isMetricsCacheBypassed.mockReturnValueOnce(true);

    const res = await GET(makeRequest("?refresh=true"));
    expect(res.status).toBe(200);

    expect(mocks.withMetricsCache).toHaveBeenCalledWith(
      { bypass: true, key: "cache-key-1", ttlSeconds: 300 },
      expect.any(Function)
    );
    expect(mocks.collectAuthorCommits).toHaveBeenCalledWith(
      "octocat",
      expect.any(String),
      "gho_token",
      { fresh: true }
    );
  });

  it("returns rate-limit response when githubRateLimitResponse matches", async () => {
    const rateLimitRes = Response.json(
      { error: "Rate limited" },
      { status: 429 }
    );
    mocks.withMetricsCache.mockRejectedValueOnce(new Error("rate limit"));
    mocks.githubRateLimitResponse.mockReturnValueOnce(rateLimitRes);

    const res = await GET(makeRequest());

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "Rate limited" });
  });

  it("returns 502 when an unexpected GitHub API error occurs", async () => {
    mocks.withMetricsCache.mockRejectedValueOnce(new Error("network down"));

    const res = await GET(makeRequest());

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "GitHub API error" });
  });
});
