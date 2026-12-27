import "./setup";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { resolveAppUser } from "@/lib/resolve-user";
import { getAllAccounts, getAccountToken } from "@/lib/github-accounts";

const cache = vi.hoisted(() => new Map<string, unknown>());
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

vi.mock("@/lib/server-session", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: vi.fn().mockReturnValue(false),
  metricsCacheKey: vi.fn().mockImplementation((userId, endpoint, params) => {
    return `metrics:${userId}:${endpoint}:${JSON.stringify(params || {})}`;
  }),
  withMetricsCache: vi.fn(
    async ({ key }: { key: string }, load: () => Promise<unknown>) => {
      if (!cache.has(key)) cache.set(key, await load());
      return cache.get(key);
    }
  ),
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
  let linkedCommitDates: string[];
  let prItems: typeof pullRequests;
  let issueItems: {
    created_at: string;
    closed_at: string;
    state: string;
    state_reason: string;
  }[];

  async function summary(query: string) {
    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest(`http://localhost/api/metrics/weekly-summary?${query}`)
    );
    expect(res.status).toBe(200);
    return res.json();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
    cache.clear();
    linkedCommitDates = [];
    prItems = pullRequests;
    issueItems = [];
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
        items = (
          url.includes("author:linked-octo") ? linkedCommitDates : commitDates
        ).map((date) => ({
          commit: { author: { date } },
          repository: { full_name: "octo/app" },
        }));
      if (url.includes("search/issues") && url.includes("type:pr")) {
        prSearchUrl = url;
        items = prItems;
      }
      if (url.includes("search/issues") && url.includes("type:issue"))
        items = issueItems;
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

  it("defaults to UTC without a viewer timezone and never exceeds seven active days", async () => {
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

  it("uses the default UTC timezone for eastward offsets within matched partial weeks", async () => {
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
  it.each([
    ["primary", ""],
    ["combined", "&accountId=combined"],
  ])(
    "keeps the %s summary and its cached day buckets in the viewer's timezone",
    async (_view, account) => {
      // Sunday in Los Angeles; already Monday 00:15 in Kolkata.
      vi.setSystemTime(new Date("2026-06-14T18:45:00Z"));
      vi.mocked(getAllAccounts).mockResolvedValue([
        { githubId: "111", githubLogin: "octo", token: "token" },
        { githubId: "222", githubLogin: "linked-octo", token: "linked-token" },
      ]);
      vi.mocked(getAccountToken).mockResolvedValue("linked-token");
      // Both accounts commit on the same local Monday. Combining them adds the
      // linked commit to counts, but must not add a second active date.
      linkedCommitDates = ["2026-06-14T18:32:00Z"];
      const mondayCommits = account ? 3 : 2;
      commitDates = [
        "2026-06-13T02:00:00Z", // Friday in Los Angeles, Saturday in UTC
        "2026-06-14T18:29:59Z", // Just before Kolkata's local week starts
        "2026-06-14T18:30:00Z", // Local Monday midnight
        "2026-06-15T00:14:00+05:30",
        "2026-06-07T18:29:59Z", // Just before last Monday
        "2026-06-07T18:30:00Z", // Exactly last Monday midnight
        "2026-06-07T18:45:00Z", // Inclusive same-time cutoff
        "2026-06-07T18:46:00Z", // After the cutoff
      ];

      const west = await summary(`timezone=America%2FLos_Angeles${account}`);
      expect(west.daysIntoWeek).toBe(7);
      expect(west.dailyCommits.at(-1)).toEqual({
        date: "2026-06-14",
        commits: mondayCommits + 1,
      });

      // Both zones still have Sunday as "today", but a commit falls on different days.
      // A local-date-only cache key must not leak Friday's LA bucket into Saturday UTC.
      expect(west.dailyCommits[4]).toEqual({ date: "2026-06-12", commits: 1 });
      const utc = await summary(`timezone=UTC${account}`);
      expect(utc.dailyCommits[5]).toEqual({ date: "2026-06-13", commits: 1 });

      // Same account, same endpoint, warm cache. A cache key missing the
      // effective timezone (including the combined key) would return Sunday's card.
      const east = await summary(`timezone=Asia%2FKolkata${account}`);
      expect(east.daysIntoWeek).toBe(1);
      expect(east.commits).toMatchObject({
        current: mondayCommits,
        previous: 2,
      });
      expect(east.activeDays.thisWeek).toBe(1);
      expect(east.activeDates).toEqual({
        thisWeek: ["2026-06-15"],
        lastWeek: ["2026-06-08"],
      });
      expect(east.dailyCommits).toHaveLength(7);
      expect(east.dailyCommits[0].date).toBe("2026-06-09");
      expect(east.dailyCommits.at(-1)).toEqual({
        date: "2026-06-15",
        commits: mondayCommits,
      });
      expect(east.mostActiveDay).toBe("2026-06-15");
    }
  );

  it.each([
    ["spring forward", "2026-03-09T08:00:00-04:00", "2026-03-02", "-05:00"],
    ["fall back", "2026-11-02T08:00:00-05:00", "2026-10-26", "-04:00"],
  ])(
    "compares the same local time last week across %s",
    async (_change, now, prevMonday, offset) => {
      vi.setSystemTime(new Date(now));
      // New York 08:00 vs 08:01. A fixed 168-hour cutoff excludes both after
      // spring forward and includes both after fall back.
      commitDates = [
        `${prevMonday}T08:00:00${offset}`,
        `${prevMonday}T08:01:00${offset}`,
      ];
      prItems = commitDates.map((at) => ({
        created_at: at,
        state: "closed",
        pull_request: { merged_at: at },
      }));
      issueItems = commitDates.map((at) => ({
        created_at: at,
        closed_at: at,
        state: "closed",
        state_reason: "completed",
      }));

      const data = await summary("timezone=America%2FNew_York");
      expect(data.commits.previous).toBe(1);
      expect(data.activeDates.lastWeek).toEqual([prevMonday]);
      expect(data.prs.lastWeek).toEqual({ opened: 1, merged: 1 });
      expect(data.issues.lastWeek).toEqual({ opened: 1, closed: 1 });
    }
  );
});
