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

function commit(date: string) {
  return {
    commit: { author: { date } },
    repository: { full_name: "octo/app" },
  };
}

let commits: ReturnType<typeof commit>[] = [];
let pullRequests: unknown[] = [];

async function loadSummary(now: string) {
  vi.setSystemTime(new Date(now));
  const { GET } = await import("@/app/api/metrics/weekly-summary/route");
  const res = await GET(
    new NextRequest("http://localhost/api/metrics/weekly-summary")
  );
  expect(res.status).toBe(200);
  return res.json();
}

describe("GET /api/metrics/weekly-summary compares the same span of both weeks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    commits = [];
    pullRequests = [];

    vi.mocked(getServerSession).mockResolvedValue({
      accessToken: "token",
      githubLogin: "octo",
      githubId: "111",
    } as any);
    vi.mocked(resolveAppUser).mockResolvedValue({ id: "user-row-id" });

    mockFetch.mockImplementation(async (rawUrl: string) => {
      const url = decodeURIComponent(String(rawUrl));
      let items: unknown[] = [];
      if (url.includes("search/commits")) items = commits;
      if (url.includes("search/issues") && url.includes("type:pr"))
        items = pullRequests;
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

  it("on Monday morning, counts last week only up to Monday at the same time", async () => {
    commits = [
      // This week: Monday 2026-06-15, before 10:00.
      commit("2026-06-15T07:00:00Z"),
      commit("2026-06-15T08:00:00Z"),
      commit("2026-06-15T09:00:00Z"),
      // Last week, before Monday 10:00: counted.
      commit("2026-06-08T08:00:00Z"),
      // Last week, after Monday 10:00: not yet comparable.
      commit("2026-06-08T11:00:00Z"),
      commit("2026-06-10T12:00:00Z"),
      commit("2026-06-12T12:00:00Z"),
      commit("2026-06-14T12:00:00Z"),
    ];
    pullRequests = [
      // Merged last Thursday: after the same point, so not counted.
      {
        created_at: "2026-06-09T10:00:00Z",
        state: "closed",
        pull_request: { merged_at: "2026-06-11T10:00:00Z" },
      },
    ];

    const data = await loadSummary("2026-06-15T10:00:00Z");

    expect(data.daysIntoWeek).toBe(1);
    expect(data.commits).toEqual({
      current: 3,
      previous: 1,
      delta: 2,
      trend: "up",
    });
    expect(data.activeDays).toEqual({ thisWeek: 1, lastWeek: 1 });
    expect(data.prs.lastWeek).toEqual({ opened: 0, merged: 0 });
  });

  it("reports the same pace mid-week as 'same', not a drop", async () => {
    commits = [
      // Monday and Tuesday of both weeks, two commits each.
      commit("2026-06-15T09:00:00Z"),
      commit("2026-06-15T15:00:00Z"),
      commit("2026-06-16T09:00:00Z"),
      commit("2026-06-16T15:00:00Z"),
      commit("2026-06-08T09:00:00Z"),
      commit("2026-06-08T15:00:00Z"),
      commit("2026-06-09T09:00:00Z"),
      commit("2026-06-09T15:00:00Z"),
      // The rest of last week, after Wednesday 08:00.
      commit("2026-06-11T12:00:00Z"),
      commit("2026-06-13T12:00:00Z"),
    ];

    const data = await loadSummary("2026-06-17T08:00:00Z");

    expect(data.daysIntoWeek).toBe(3);
    expect(data.commits.current).toBe(4);
    expect(data.commits.previous).toBe(4);
    expect(data.commits.trend).toBe("same");
    expect(data.activeDays).toEqual({ thisWeek: 2, lastWeek: 2 });
  });

  it("on Sunday, compares the whole of last week", async () => {
    commits = [
      commit("2026-06-15T09:00:00Z"),
      commit("2026-06-08T09:00:00Z"),
      commit("2026-06-14T12:00:00Z"),
    ];

    const data = await loadSummary("2026-06-21T23:00:00Z");

    expect(data.daysIntoWeek).toBe(7);
    expect(data.commits.previous).toBe(2);
  });
});
