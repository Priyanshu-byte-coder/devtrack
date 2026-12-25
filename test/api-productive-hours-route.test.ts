import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/productive-hours/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  collectAuthorCommits: vi.fn(),
  requireUnthrottled: vi.fn(),
  isMetricsCacheBypassed: vi.fn(),
  metricsCacheKey: vi.fn(),
  withMetricsCache: vi.fn(),
  githubRateLimitResponse: vi.fn(),
  githubAuthErrorResponse: vi.fn(),
  resolveAppUser: vi.fn(),
  getAllAccounts: vi.fn(),
  getAccountToken: vi.fn(),
  supabaseFrom: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/github-search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github-search")>();
  return {
    ...actual,
    collectAuthorCommits: mocks.collectAuthorCommits,
    requireUnthrottled: mocks.requireUnthrottled,
  };
});

vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: mocks.isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS: { "productive-hours": 300 },
  metricsCacheKey: mocks.metricsCacheKey,
  withMetricsCache: mocks.withMetricsCache,
}));

vi.mock("@/lib/github-rate-limit", () => ({
  githubRateLimitResponse: mocks.githubRateLimitResponse,
}));

vi.mock("@/lib/github-fetch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github-fetch")>();
  return {
    ...actual,
    githubAuthErrorResponse: mocks.githubAuthErrorResponse,
  };
});

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/github-accounts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github-accounts")>();
  return {
    ...actual,
    getAllAccounts: mocks.getAllAccounts,
    getAccountToken: mocks.getAccountToken,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: mocks.supabaseFrom,
  },
}));

function makeRequest(query = "") {
  return new NextRequest(
    `http://localhost/api/metrics/productive-hours${query}`
  );
}

function makeCommit(date: string, fullName = "octocat/devtrack") {
  return {
    commit: { author: { date } },
    repository: { full_name: fullName },
  };
}

describe("GET /api/metrics/productive-hours", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      accessToken: "gho_token",
      githubId: "gh-1",
      githubLogin: "octocat",
    });
    mocks.isMetricsCacheBypassed.mockReturnValue(false);
    mocks.metricsCacheKey.mockReturnValue("cache-key-productive-hours");
    mocks.withMetricsCache.mockImplementation(
      async (_opts: unknown, fn: () => Promise<unknown>) => fn()
    );
    mocks.collectAuthorCommits.mockResolvedValue({ items: [], total: 0 });
    mocks.requireUnthrottled.mockImplementation((res: unknown) => res);
    mocks.githubRateLimitResponse.mockReturnValue(null);
    mocks.githubAuthErrorResponse.mockReturnValue(
      Response.json({ error: "token_expired" }, { status: 401 })
    );
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getServerSession.mockResolvedValueOnce(null);

    const res = await GET(makeRequest());

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.withMetricsCache).not.toHaveBeenCalled();
  });

  it("returns githubAuthErrorResponse when session token is revoked", async () => {
    mocks.getServerSession.mockResolvedValueOnce({
      accessToken: "gho_token",
      githubId: "gh-1",
      githubLogin: "octocat",
      error: "TokenRevoked",
    });

    const res = await GET(makeRequest());

    expect(res.status).toBe(401);
    expect(mocks.githubAuthErrorResponse).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["UTC", "10:00"],
    ["Asia/Kolkata", "04:30"],
    ["America/New_York", "15:00"],
  ])("uses actual weekday occurrences for the peak in %s", async (tz, hour) => {
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        makeCommit(`2026-01-05T${hour}:00.000Z`),
        makeCommit(`2026-01-05T${hour}:10.000Z`),
        makeCommit(`2026-01-12T${hour}:20.000Z`),
        makeCommit(`2026-01-06T${hour}:00.000Z`),
        makeCommit(`2026-01-06T${hour}:10.000Z`),
      ],
      total: 5,
    });

    const res = await GET(
      makeRequest(`?from=2026-01-05&to=2026-01-12&tz=${encodeURIComponent(tz)}`)
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(5);
    expect(
      body.grid.find(
        (cell: { day: number; hour: number }) =>
          cell.day === 1 && cell.hour === 10
      )
    ).toEqual({ day: 1, hour: 10, count: 3, avg: 1.5 });
    expect(
      body.grid.find(
        (cell: { day: number; hour: number }) =>
          cell.day === 2 && cell.hour === 10
      )
    ).toEqual({ day: 2, hour: 10, count: 2, avg: 2 });
    expect(body.peak).toEqual({ day: 2, hour: 10, count: 2, avg: 2 });
  });

  it("keeps averages equal for complete weeks", async () => {
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        makeCommit("2026-01-05T10:00:00Z"),
        makeCommit("2026-01-06T10:00:00Z"),
      ],
      total: 2,
    });
    const res = await GET(makeRequest("?from=2026-01-05&to=2026-01-11&tz=UTC"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(
      body.grid.filter((cell: { count: number }) => cell.count > 0)
    ).toEqual([
      { day: 1, hour: 10, count: 1, avg: 1 },
      { day: 2, hour: 10, count: 1, avg: 1 },
    ]);
  });

  it("returns finite zeroes for weekdays absent from an empty partial week", async () => {
    const res = await GET(makeRequest("?from=2026-01-05&to=2026-01-05&tz=UTC"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.grid).toHaveLength(168);
    expect(
      body.grid.every(
        (cell: { count: number; avg: number }) =>
          cell.count === 0 && cell.avg === 0
      )
    ).toBe(true);
    expect(body.peak).toBeNull();
    expect(body.total).toBe(0);
  });

  it("retains the days-only API's legacy week average", async () => {
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        makeCommit("2026-01-06T10:00:00Z"),
        makeCommit("2026-01-06T10:10:00Z"),
      ],
      total: 2,
    });
    const res = await GET(makeRequest("?days=8&tz=UTC"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.peak).toEqual({ day: 2, hour: 10, count: 2, avg: 1 });
  });

  it("uses the same weekday denominators after combining accounts", async () => {
    mocks.resolveAppUser.mockResolvedValueOnce({ id: "user-uuid-1" });
    mocks.getAllAccounts.mockResolvedValueOnce([
      { token: "gho_token", githubId: "gh-1", githubLogin: "octocat" },
      { token: "gho_work", githubId: "gh-2", githubLogin: "octocat-work" },
    ]);
    mocks.collectAuthorCommits
      .mockResolvedValueOnce({
        items: [
          makeCommit("2026-01-05T10:00:00Z"),
          makeCommit("2026-01-06T10:00:00Z"),
        ],
        total: 2,
      })
      .mockResolvedValueOnce({
        items: [
          makeCommit("2026-01-12T10:00:00Z"),
          makeCommit("2026-01-12T10:10:00Z"),
          makeCommit("2026-01-06T10:10:00Z"),
        ],
        total: 3,
      });
    const res = await GET(
      makeRequest("?from=2026-01-05&to=2026-01-12&tz=UTC&accountId=combined")
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(5);
    expect(body.peak).toEqual({ day: 2, hour: 10, count: 2, avg: 2 });
  });

  describe("date range validation", () => {
    it.each([
      "?from=2026-01-01",
      "?to=2026-01-31",
      "?from=2026-02-30&to=2026-03-02",
      "?from=not-a-date&to=2026-01-31",
      "?from=2026-02-01&to=2026-01-01",
      "?from=2024-01-01&to=2026-01-05",
    ])("returns 400 for invalid range query %s", async (query) => {
      const res = await GET(makeRequest(query));

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid date range" });
      expect(mocks.collectAuthorCommits).not.toHaveBeenCalled();
    });

    it("accepts a 2-year inclusive range matching the widget limit", async () => {
      const res = await GET(
        makeRequest("?from=2024-01-02&to=2026-01-01&tz=UTC")
      );

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.days).toBe(731);
    });
  });

  it("excludes commits after the requested `to` date and scopes total and peak to [from, to]", async () => {
    // 2026-01-05 is Monday; 2026-02-10 is Tuesday (outside [Jan 1, Jan 31])
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        makeCommit("2026-01-05T14:15:00.000Z"),
        makeCommit("2026-01-31T23:59:59.000Z"), // Saturday 23:00 UTC (included)
        makeCommit("2026-02-10T09:00:00.000Z"), // After `to` (must be excluded)
        makeCommit("2026-02-10T09:10:00.000Z"),
        makeCommit("2026-02-10T09:20:00.000Z"),
      ],
      total: 5,
    });

    const res = await GET(makeRequest("?from=2026-01-01&to=2026-01-31&tz=UTC"));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.days).toBe(31);
    expect(body.total).toBe(2);
    expect(body.peak).toEqual({
      day: 1,
      hour: 14,
      count: 1,
      avg: 0.25,
    });
    const tuesday9 = body.grid.find(
      (c: { day: number; hour: number }) => c.day === 2 && c.hour === 9
    );
    expect(tuesday9?.count).toBe(0);
    expect(mocks.metricsCacheKey).toHaveBeenCalledWith(
      "gh-1",
      "productive-hours",
      expect.objectContaining({
        days: 31,
        from: "2026-01-01",
        to: "2026-01-31",
      })
    );
  });

  it("buckets commits in the requested timezone without server-timezone drift", async () => {
    // 2026-01-05T00:30:00Z:
    //  - America/New_York (UTC-5): Sunday (day 0) hour 19 (19:30)
    //  - Asia/Kolkata (UTC+5:30):  Monday (day 1) hour 6  (06:00)
    mocks.collectAuthorCommits.mockResolvedValue({
      items: [makeCommit("2026-01-05T00:30:00.000Z")],
      total: 1,
    });

    const nyRes = await GET(makeRequest("?days=30&tz=America%2FNew_York"));
    const nyBody = await nyRes.json();
    expect(nyRes.status).toBe(200);
    expect(nyBody.timezone).toBe("America/New_York");
    expect(nyBody.peak).toMatchObject({ day: 0, hour: 19, count: 1 });

    const istRes = await GET(makeRequest("?days=30&tz=Asia%2FKolkata"));
    const istBody = await istRes.json();
    expect(istRes.status).toBe(200);
    expect(istBody.timezone).toBe("Asia/Kolkata");
    expect(istBody.peak).toMatchObject({ day: 1, hour: 6, count: 1 });
  });

  it("includes local first-day commits and excludes next-day commits for a positive-offset custom range", async () => {
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        makeCommit("2025-12-31T21:30:00.000Z"), // Jan 1 03:00 IST (Thursday)
        makeCommit("2026-01-01T06:30:00.000Z"), // Jan 1 12:00 IST (Thursday)
        makeCommit("2026-01-01T21:30:00.000Z"), // Jan 2 03:00 IST (Friday)
      ],
      total: 3,
    });

    const res = await GET(
      makeRequest("?from=2026-01-01&to=2026-01-01&tz=Asia%2FKolkata")
    );
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.total).toBe(2);
    expect(body.peak).toEqual({ day: 4, hour: 3, count: 1, avg: 1 });
    expect(
      body.grid.find(
        (c: { day: number; hour: number }) => c.day === 4 && c.hour === 3
      )?.count
    ).toBe(1);
    expect(
      body.grid.find(
        (c: { day: number; hour: number }) => c.day === 4 && c.hour === 12
      )?.count
    ).toBe(1);
    expect(
      body.grid.find(
        (c: { day: number; hour: number }) => c.day === 5 && c.hour === 3
      )?.count
    ).toBe(0);
    expect(mocks.collectAuthorCommits).toHaveBeenCalledWith(
      "octocat",
      "2025-12-31",
      "gho_token",
      expect.objectContaining({ searchUntil: "2026-01-02" })
    );
    expect(mocks.metricsCacheKey).toHaveBeenCalledWith(
      "gh-1",
      "productive-hours",
      expect.objectContaining({
        v: 3,
        from: "2026-01-01",
        to: "2026-01-01",
      })
    );
  });

  it("excludes prior-day evening commits and includes final-day evening commits for a negative-offset custom range", async () => {
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        makeCommit("2026-01-01T03:00:00.000Z"), // Dec 31 22:00 EST (Wednesday)
        makeCommit("2026-01-01T17:00:00.000Z"), // Jan 1 12:00 EST (Thursday)
        makeCommit("2026-01-02T03:00:00.000Z"), // Jan 1 22:00 EST (Thursday)
      ],
      total: 3,
    });

    const res = await GET(
      makeRequest("?from=2026-01-01&to=2026-01-01&tz=America%2FNew_York")
    );
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.total).toBe(2);
    expect(body.peak).toEqual({ day: 4, hour: 12, count: 1, avg: 1 });
    expect(
      body.grid.find(
        (c: { day: number; hour: number }) => c.day === 3 && c.hour === 22
      )?.count
    ).toBe(0);
    expect(
      body.grid.find(
        (c: { day: number; hour: number }) => c.day === 4 && c.hour === 12
      )?.count
    ).toBe(1);
    expect(
      body.grid.find(
        (c: { day: number; hour: number }) => c.day === 4 && c.hour === 22
      )?.count
    ).toBe(1);
    expect(mocks.collectAuthorCommits).toHaveBeenCalledWith(
      "octocat",
      "2026-01-01",
      "gho_token",
      expect.objectContaining({ searchUntil: "2026-01-02" })
    );
  });

  it("handles spring-forward DST days for a custom range", async () => {
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        makeCommit("2026-03-08T04:30:00.000Z"), // Mar 7 23:30 EST (Saturday)
        makeCommit("2026-03-08T05:00:00.000Z"), // Mar 8 00:00 EST (Sunday)
        makeCommit("2026-03-09T03:30:00.000Z"), // Mar 8 23:30 EDT (Sunday)
        makeCommit("2026-03-09T04:00:00.000Z"), // Mar 9 00:00 EDT (Monday)
      ],
      total: 4,
    });

    const res = await GET(
      makeRequest("?from=2026-03-08&to=2026-03-08&tz=America%2FNew_York")
    );
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.total).toBe(2);
    expect(
      body.grid.find(
        (c: { day: number; hour: number }) => c.day === 0 && c.hour === 0
      )?.count
    ).toBe(1);
    expect(
      body.grid.find(
        (c: { day: number; hour: number }) => c.day === 0 && c.hour === 23
      )?.count
    ).toBe(1);
    expect(
      body.grid.find(
        (c: { day: number; hour: number }) => c.day === 6 && c.hour === 23
      )?.count
    ).toBe(0);
  });

  it("handles fall-back DST days for a custom range", async () => {
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        makeCommit("2026-11-01T03:30:00.000Z"), // Oct 31 23:30 EDT (Saturday)
        makeCommit("2026-11-01T04:00:00.000Z"), // Nov 1 00:00 EDT (Sunday)
        makeCommit("2026-11-02T04:30:00.000Z"), // Nov 1 23:30 EST (Sunday)
        makeCommit("2026-11-02T05:00:00.000Z"), // Nov 2 00:00 EST (Monday)
      ],
      total: 4,
    });

    const res = await GET(
      makeRequest("?from=2026-11-01&to=2026-11-01&tz=America%2FNew_York")
    );
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.total).toBe(2);
    expect(
      body.grid.find(
        (c: { day: number; hour: number }) => c.day === 0 && c.hour === 0
      )?.count
    ).toBe(1);
    expect(
      body.grid.find(
        (c: { day: number; hour: number }) => c.day === 0 && c.hour === 23
      )?.count
    ).toBe(1);
    expect(
      body.grid.find(
        (c: { day: number; hour: number }) => c.day === 6 && c.hour === 23
      )?.count
    ).toBe(0);
  });

  it("keeps UTC custom-range boundaries unchanged", async () => {
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        makeCommit("2025-12-31T23:59:59.000Z"),
        makeCommit("2026-01-01T00:00:00.000Z"),
        makeCommit("2026-01-01T23:59:59.000Z"),
        makeCommit("2026-01-02T00:00:00.000Z"),
      ],
      total: 4,
    });

    const res = await GET(makeRequest("?from=2026-01-01&to=2026-01-01&tz=UTC"));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.total).toBe(2);
    expect(body.peak).toEqual({ day: 4, hour: 0, count: 1, avg: 1 });
    expect(mocks.collectAuthorCommits).toHaveBeenCalledWith(
      "octocat",
      "2026-01-01",
      "gho_token",
      expect.objectContaining({ searchUntil: "2026-01-01" })
    );
  });

  it("falls back to UTC custom-range boundaries for an invalid timezone", async () => {
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        makeCommit("2025-12-31T23:59:59.000Z"),
        makeCommit("2026-01-01T12:00:00.000Z"),
        makeCommit("2026-01-02T00:00:00.000Z"),
      ],
      total: 3,
    });

    const res = await GET(
      makeRequest("?from=2026-01-01&to=2026-01-01&tz=Mars%2FOlympus")
    );
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.timezone).toBe("UTC");
    expect(body.total).toBe(1);
    expect(mocks.collectAuthorCommits).toHaveBeenCalledWith(
      "octocat",
      "2026-01-01",
      "gho_token",
      expect.objectContaining({ searchUntil: "2026-01-01" })
    );
  });

  it("falls back to UTC when tz is invalid and filters by repo case-insensitively", async () => {
    mocks.collectAuthorCommits.mockResolvedValueOnce({
      items: [
        makeCommit("2026-01-05T10:00:00.000Z", "Octocat/DevTrack"),
        makeCommit("2026-01-05T11:00:00.000Z", "octocat/other"),
      ],
      total: 2,
    });

    const res = await GET(
      makeRequest("?days=7&tz=Mars%2FOlympus&repo=octocat%2Fdevtrack")
    );
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.timezone).toBe("UTC");
    expect(body.total).toBe(1);
    expect(body.peak).toEqual({ day: 1, hour: 10, count: 1, avg: 1 });
  });

  it("merges grids across linked accounts in combined mode", async () => {
    mocks.resolveAppUser.mockResolvedValueOnce({ id: "user-uuid-1" });
    mocks.getAllAccounts.mockResolvedValueOnce([
      { token: "gho_token", githubId: "gh-1", githubLogin: "octocat" },
      { token: "gho_work", githubId: "gh-2", githubLogin: "octocat-work" },
    ]);
    mocks.collectAuthorCommits
      .mockResolvedValueOnce({
        items: [
          makeCommit("2026-01-05T14:00:00.000Z"),
          makeCommit("2026-02-05T14:00:00.000Z"),
        ],
        total: 2,
      })
      .mockResolvedValueOnce({
        items: [makeCommit("2026-01-05T14:30:00.000Z")],
        total: 1,
      });

    const res = await GET(
      makeRequest("?from=2026-01-01&to=2026-01-31&tz=UTC&accountId=combined")
    );
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.total).toBe(2);
    expect(body.peak).toEqual({ day: 1, hour: 14, count: 2, avg: 0.5 });
  });

  it("returns 404 when a requested linked account is not found", async () => {
    mocks.resolveAppUser.mockResolvedValueOnce({ id: "user-uuid-1" });
    mocks.getAccountToken.mockResolvedValueOnce(null);
    mocks.supabaseFrom.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: null }),
          }),
        }),
      }),
    });

    const res = await GET(makeRequest("?accountId=missing-id"));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Account not found" });
  });

  it("passes through rate-limit responses and returns 502 on unexpected errors", async () => {
    const rateLimitRes = Response.json(
      { error: "Rate limited" },
      { status: 429 }
    );
    mocks.withMetricsCache.mockRejectedValueOnce(new Error("rate limit"));
    mocks.githubRateLimitResponse.mockReturnValueOnce(rateLimitRes);

    const rateRes = await GET(makeRequest());
    expect(rateRes.status).toBe(429);

    mocks.withMetricsCache.mockRejectedValueOnce(new Error("boom"));
    const errRes = await GET(makeRequest());
    expect(errRes.status).toBe(502);
    expect(await errRes.json()).toEqual({ error: "GitHub API error" });
  });
});
