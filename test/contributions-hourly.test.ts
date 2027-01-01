import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/contributions/hourly/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  isMetricsCacheBypassed: vi.fn(() => false),
  metricsCacheKey: vi.fn(() => "test-cache-key"),
  withMetricsCache: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: mocks.isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS: { contributions: 3600 },
  metricsCacheKey: mocks.metricsCacheKey,
  withMetricsCache: mocks.withMetricsCache,
}));

vi.stubGlobal("fetch", mocks.fetch);

function makeRequest(days?: string, timeZone?: string): NextRequest {
  const params = new URLSearchParams();
  if (days !== undefined) params.set("days", days);
  if (timeZone !== undefined) params.set("timeZone", timeZone);
  const query = params.toString();
  return new NextRequest(
    `http://localhost/api/metrics/contributions/hourly${query ? `?${query}` : ""}`
  );
}

function authedSession() {
  mocks.getServerSession.mockResolvedValue({
    accessToken: "gh-token",
    githubLogin: "alice",
    githubId: "12345",
  });
}

describe("GET /api/metrics/contributions/hourly — days validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authedSession();
    mocks.withMetricsCache.mockImplementation(async (_opts, fn) => fn());
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ items: [], total_count: 0 }),
    });
  });

  it.each([
    ["-30", 1],
    ["1.5", 1],
    ["0", 1],
    ["Infinity", 30],
    ["999999", 365],
  ])("clamps days=%s to %i", async (daysParam, expectedDays) => {
    const res = await GET(makeRequest(daysParam));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ days: expectedDays });
    expect(mocks.fetch).toHaveBeenCalled();
  });

  it("defaults to 30 days when the parameter is missing", async () => {
    const res = await GET(makeRequest());

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ days: 30 });
  });

  it("uses a valid author-date in the GitHub search URL for unbounded input", async () => {
    const res = await GET(makeRequest("Infinity"));

    expect(res.status).toBe(200);
    const fetchUrl = decodeURIComponent(
      String(mocks.fetch.mock.calls[0]?.[0] ?? "")
    );
    const match = fetchUrl.match(/author-date:>=(\d{4}-\d{2}-\d{2})/);
    expect(match).not.toBeNull();
    expect(new Date(match![1]).toString()).not.toBe("Invalid Date");
  });
});

describe("GET /api/metrics/contributions/hourly — time zone", () => {
  // Recent enough to fall inside the default 30 days, whenever this runs.
  const day = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);

  beforeEach(() => {
    // Keep both fixture commits inside the rolling 30-day window.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T12:00:00.000Z"));
    vi.clearAllMocks();
    authedSession();
    mocks.withMetricsCache.mockImplementation(async (_opts, fn) => fn());
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        total_count: 2,
        items: [
          { commit: { author: { date: `${day}T23:30:00.000Z` } } },
          { commit: { author: { date: `${day}T14:10:00.000Z` } } },
        ],
      }),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("buckets hours in UTC when no timeZone is given", async () => {
    const res = await GET(makeRequest());
    const body = await res.json();

    expect(body.timeZone).toBe("UTC");
    expect(body.hours[23].commits).toBe(1);
    expect(body.hours[14].commits).toBe(1);
  });

  it("buckets hours on the viewer's clock when timeZone is given", async () => {
    const res = await GET(makeRequest(undefined, "Asia/Kolkata"));
    const body = await res.json();

    expect(body.timeZone).toBe("Asia/Kolkata");
    expect(body.hours[5].commits).toBe(1); // 23:30 UTC → 05:00 IST
    expect(body.hours[19].commits).toBe(1); // 14:10 UTC → 19:40 IST
    expect(body.hours[23].commits).toBe(0);
  });

  it("falls back to UTC for an invalid timeZone", async () => {
    const res = await GET(makeRequest("30", "Nowhere/Land"));
    const body = await res.json();

    expect(body.timeZone).toBe("UTC");
    expect(body.hours[23].commits).toBe(1);
  });

  it("includes the time zone in the cache key", async () => {
    await GET(makeRequest("30", "Asia/Kolkata"));

    expect(mocks.metricsCacheKey).toHaveBeenCalledWith(
      "12345",
      "contributions",
      {
        days: 30,
        timeZone: "Asia/Kolkata",
      }
    );
  });
});
