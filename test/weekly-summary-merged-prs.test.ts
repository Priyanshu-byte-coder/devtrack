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

describe("GET /api/metrics/weekly-summary pull requests", () => {
  let prSearchUrl = "";

  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
    prSearchUrl = "";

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
        items = [
          {
            commit: { author: { date: "2026-06-16T08:00:00Z" } },
            repository: { full_name: "octo/app" },
          },
        ];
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

  it("buckets commits by their UTC date, not the author's local date", async () => {
    // GitHub keeps the offset git recorded. 20:00 Sunday in California is
    // 04:00 Monday UTC, so it is this week; 01:00 Monday in India is still
    // Sunday UTC, so it is last week.
    const commits = [
      "2026-06-14T20:00:00-08:00",
      "2026-06-15T01:00:00+05:30",
    ].map((date) => ({
      commit: { author: { date } },
      repository: { full_name: "octo/app" },
    }));
    mockFetch.mockImplementation(async (rawUrl: string) => {
      const items = String(rawUrl).includes("search/commits") ? commits : [];
      return {
        ok: true,
        status: 200,
        json: async () => ({ total_count: items.length, items }),
      } as any;
    });
    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const data = await (
      await GET(new NextRequest("http://localhost/api/metrics/weekly-summary"))
    ).json();

    expect(data.activeDates).toEqual({
      thisWeek: ["2026-06-15"],
      lastWeek: ["2026-06-14"],
    });
    expect(
      data.dailyCommits.reduce(
        (s: number, d: { commits: number }) => s + d.commits,
        0
      )
    ).toBe(2);
  });

  it("searches by update date so older PRs merged recently are included", async () => {
    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    await GET(new NextRequest("http://localhost/api/metrics/weekly-summary"));

    expect(prSearchUrl).toContain("updated:>=2026-06-03");
    expect(prSearchUrl).not.toContain("created:");
  });
});
