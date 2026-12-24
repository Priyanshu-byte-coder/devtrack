import "./setup";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { resolveAppUser } from "@/lib/resolve-user";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

vi.mock("@/lib/server-session", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: vi.fn().mockReturnValue(false),
  metricsCacheKey: vi.fn().mockImplementation((userId, endpoint, params) => {
    return `metrics:${userId}:${endpoint}:${JSON.stringify(params || {})}`;
  }),
  withMetricsCache: vi
    .fn()
    .mockImplementation((_opts: unknown, fn: () => unknown) => fn()),
  METRICS_CACHE_TTL_SECONDS: { streak: 60 },
}));

vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: vi.fn() }));

vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    gte: vi.fn().mockResolvedValue({ data: [], error: null }),
    single: vi.fn().mockResolvedValue({ data: null, error: null }),
  },
}));

const pullRequests = [
  // Opened last week, merged this week.
  {
    created_at: "2026-06-10T10:00:00Z",
    state: "closed",
    pull_request: { merged_at: "2026-06-16T11:00:00Z" },
  },
  // Opened this week, still open.
  {
    created_at: "2026-06-15T10:00:00Z",
    state: "open",
    pull_request: { merged_at: null },
  },
  // Opened more than two weeks ago, merged last week.
  {
    created_at: "2026-05-20T10:00:00Z",
    state: "closed",
    pull_request: { merged_at: "2026-06-09T09:00:00Z" },
  },
];

describe("GET /api/metrics/weekly-summary", () => {
  let prSearchUrl = "";
  let commitDates: string[];

  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
    prSearchUrl = "";
    commitDates = ["2026-06-16T08:00:00Z"];

    // A Wednesday: this week started on Monday 2026-06-15.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-06-17T12:00:00Z"));

    vi.mocked(getServerSession).mockResolvedValue({
      accessToken: "token",
      githubLogin: "octo",
      githubId: "111",
    } as any);
    vi.mocked(resolveAppUser).mockResolvedValue({ id: "user-row-id" });

    mockFetch.mockImplementation(async (rawUrl: string) => {
      const url = decodeURIComponent(String(rawUrl));
      let items: unknown[] = [];
      if (url.includes("search/commits"))
        items = commitDates.map((date) => ({
          commit: { author: { date } },
          repository: { full_name: "octo/app" },
        }));
      if (url.includes("search/issues") && url.includes("type:pr")) {
        prSearchUrl = url;
        items = pullRequests;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ total_count: items.length, items }),
      } as any;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts a merge in the week it was merged, not the week it was opened", async () => {
    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest("http://localhost/api/metrics/weekly-summary")
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.prs.thisWeek).toEqual({ opened: 1, merged: 1 });
    expect(data.prs.lastWeek).toEqual({ opened: 1, merged: 1 });
  });

  it("searches by update date so older PRs merged recently are included", async () => {
    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    await GET(new NextRequest("http://localhost/api/metrics/weekly-summary"));

    expect(prSearchUrl).toContain("updated:>=2026-06-03");
    expect(prSearchUrl).not.toContain("created:");
  });

  it("counts westward offset commits on their UTC days without exceeding seven active days", async () => {
    vi.setSystemTime(new Date("2026-06-21T23:30:00Z"));
    const week = [15, 16, 17, 18, 19, 20, 21].map((day) => `2026-06-${day}`);
    commitDates = [
      "2026-06-14T21:30:00-07:00",
      ...week.map((date) => `${date}T12:00:00Z`),
    ];

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest("http://localhost/api/metrics/weekly-summary")
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.commits.current).toBe(8);
    expect(data.activeDays.thisWeek).toBe(7);
    expect(data.activeDates.thisWeek).toEqual(week);
    expect(data.dailyCommits).toEqual(
      week.map((date, i) => ({ date, commits: i === 0 ? 2 : 1 }))
    );
    expect(data.mostActiveDay).toBe("2026-06-15");
  });

  it("uses UTC dates for eastward offsets within the matched partial weeks", async () => {
    commitDates = [
      "2026-06-16T00:15:00+05:30", // Monday June 15 UTC
      "2026-06-11T01:00:00+14:00", // Before last week's Wednesday noon cutoff
      "2026-06-11T03:00:00+14:00", // After that cutoff, excluded
    ];

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest("http://localhost/api/metrics/weekly-summary")
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.commits).toMatchObject({ current: 1, previous: 1 });
    expect(data.activeDays).toEqual({ thisWeek: 1, lastWeek: 1 });
    expect(data.activeDates).toEqual({
      thisWeek: ["2026-06-15"],
      lastWeek: ["2026-06-10"],
    });
    expect(data.dailyCommits).toEqual(
      [11, 12, 13, 14, 15, 16, 17].map((day) => ({
        date: `2026-06-${day}`,
        commits: day === 15 ? 1 : 0,
      }))
    );
    expect(data.mostActiveDay).toBe("2026-06-15");
  });

  it("includes a commit on the first UTC day of the rolling seven-day chart", async () => {
    commitDates = ["2026-06-10T23:30:00-02:00"]; // June 11, 01:30 UTC

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest("http://localhost/api/metrics/weekly-summary")
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.commits).toMatchObject({ current: 0, previous: 0 });
    expect(data.dailyCommits[0]).toEqual({ date: "2026-06-11", commits: 1 });
    expect(data.mostActiveDay).toBe("2026-06-11");
  });
});
