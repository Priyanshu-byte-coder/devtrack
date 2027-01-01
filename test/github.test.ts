import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  combineIssuesMetrics,
  fetchIssuesMetrics,
  fetchIssuesMetricsDetails,
  type GitHubEvent,
  type GitHubRepo,
  type GitHubCommitSearchItem,
  type CommitItem,
  type GitHubIssueItem,
  type IssuesMetrics,
  type IssuesMetricsDetails,
} from "../src/lib/github";

describe("github types and interfaces", () => {
  describe("GitHubEvent", () => {
    it("accepts valid event structure", () => {
      const event: GitHubEvent = {
        id: "123",
        type: "PushEvent",
        created_at: "2024-01-15T10:00:00Z",
        repo: { name: "owner/repo" },
      };
      expect(event.id).toBe("123");
      expect(event.type).toBe("PushEvent");
    });
  });

  describe("GitHubRepo", () => {
    it("accepts valid repo structure", () => {
      const repo: GitHubRepo = {
        id: 123,
        name: "repo",
        full_name: "owner/repo",
        html_url: "https://github.com/owner/repo",
        private: false,
        visibility: "public",
        open_issues_count: 5,
        stargazers_count: 100,
        pushed_at: "2024-01-15T10:00:00Z",
        updated_at: "2024-01-15T10:00:00Z",
        created_at: "2024-01-01T00:00:00Z",
        language: "TypeScript",
      };
      expect(repo.full_name).toBe("owner/repo");
      expect(repo.visibility).toBe("public");
    });

    it("accepts repo with optional archived field", () => {
      const repo: GitHubRepo = {
        id: 123,
        name: "repo",
        full_name: "owner/repo",
        html_url: "https://github.com/owner/repo",
        private: false,
        open_issues_count: 0,
        stargazers_count: 0,
        pushed_at: null,
        created_at: "2024-01-01T00:00:00Z",
        language: null,
        updated_at: "2024-01-15T10:00:00Z",
        archived: true,
      };
      expect(repo.archived).toBe(true);
    });
  });

  describe("GitHubCommitSearchItem", () => {
    it("accepts valid commit search item", () => {
      const item: GitHubCommitSearchItem = {
        sha: "abc123",
        commit: {
          author: { date: "2024-01-15T10:00:00Z" },
          message: "Initial commit",
        },
        repository: { full_name: "owner/repo" },
        html_url: "https://github.com/owner/repo/commit/abc123",
      };
      expect(item.sha).toBe("abc123");
      expect(item.commit.message).toBe("Initial commit");
    });
  });

  describe("CommitItem", () => {
    it("accepts valid commit item", () => {
      const item: CommitItem = {
        sha: "abc123",
        message: "Initial commit",
        date: "2024-01-15T10:00:00Z",
        repo: "owner/repo",
        url: "https://github.com/owner/repo/commit/abc123",
      };
      expect(item.repo).toBe("owner/repo");
    });
  });

  describe("GitHubIssueItem", () => {
    it("accepts open issue", () => {
      const item: GitHubIssueItem = {
        state: "open",
        created_at: "2024-01-15T10:00:00Z",
        closed_at: null,
        repository_url: "https://api.github.com/repos/owner/repo",
      };
      expect(item.state).toBe("open");
      expect(item.closed_at).toBeNull();
    });

    it("accepts closed issue", () => {
      const item: GitHubIssueItem = {
        state: "closed",
        created_at: "2024-01-15T10:00:00Z",
        closed_at: "2024-01-16T10:00:00Z",
        repository_url: "https://api.github.com/repos/owner/repo",
      };
      expect(item.state).toBe("closed");
      expect(item.closed_at).toBe("2024-01-16T10:00:00Z");
    });
  });

  describe("IssuesMetrics", () => {
    it("accepts valid metrics structure", () => {
      const metrics: IssuesMetrics = {
        opened: 10,
        closed: 5,
        currentlyOpen: 3,
        avgCloseTimeDays: 2.5,
        trend: 2,
        mostActiveRepo: "owner/repo",
      };
      expect(metrics.opened).toBe(10);
      expect(metrics.trend).toBe(2);
    });

    it("accepts metrics with null mostActiveRepo", () => {
      const metrics: IssuesMetrics = {
        opened: 0,
        closed: 0,
        currentlyOpen: 0,
        avgCloseTimeDays: 0,
        trend: 0,
        mostActiveRepo: null,
      };
      expect(metrics.mostActiveRepo).toBeNull();
    });
  });
});

const DAY_MS = 86_400_000;

function makeDetails(
  overrides: Partial<IssuesMetrics> & {
    totalCloseTimeMs?: number;
    closedSampleCount?: number;
    repoCounts?: Record<string, number>;
  }
): IssuesMetricsDetails {
  const {
    totalCloseTimeMs = 0,
    closedSampleCount = overrides.closed ?? 0,
    repoCounts = {},
    ...metricOverrides
  } = overrides;
  return {
    metrics: {
      opened: 0,
      closed: 0,
      currentlyOpen: 0,
      avgCloseTimeDays: 0,
      trend: 0,
      mostActiveRepo: null,
      ...metricOverrides,
    },
    totalCloseTimeMs,
    closedSampleCount,
    repoCounts,
  };
}

describe("combineIssuesMetrics", () => {
  it("returns null for an empty list", () => {
    expect(combineIssuesMetrics([])).toBeNull();
  });

  it("returns exact metrics for a single account", () => {
    const single = makeDetails({
      opened: 4,
      closed: 2,
      currentlyOpen: 2,
      avgCloseTimeDays: 3,
      trend: 1,
      mostActiveRepo: "devtrack",
      totalCloseTimeMs: 6 * DAY_MS,
      closedSampleCount: 2,
      repoCounts: { devtrack: 4 },
    });

    expect(combineIssuesMetrics([single])).toEqual(single.metrics);
  });

  it("returns avgCloseTimeDays 0 without NaN when closedSampleCount is 0", () => {
    const result = combineIssuesMetrics([
      makeDetails({
        opened: 3,
        closed: 0,
        currentlyOpen: 3,
        trend: 2,
        mostActiveRepo: "alpha",
        repoCounts: { alpha: 3 },
      }),
      makeDetails({
        opened: 1,
        closed: 0,
        currentlyOpen: 1,
        trend: -1,
        mostActiveRepo: "beta",
        repoCounts: { beta: 1 },
      }),
    ]);

    expect(result).toEqual({
      opened: 4,
      closed: 0,
      currentlyOpen: 4,
      avgCloseTimeDays: 0,
      trend: 1,
      mostActiveRepo: "alpha",
    });
  });

  it("hides combined trends when any account lacks a comparison", () => {
    const result = combineIssuesMetrics([
      makeDetails({ opened: 2, trend: 4 }),
      makeDetails({
        opened: 3, trend: 0, trendAvailable: false, complete: false,
        partialReason: "Month comparison unavailable",
      }),
    ]);
    expect(result).toMatchObject({
      opened: 5, trend: 0, trendAvailable: false, complete: false,
      partialReason: "Month comparison unavailable",
    });
  });

  it("preserves partial status when any account is capped", () => {
    const result = combineIssuesMetrics([
      makeDetails({ opened: 2, currentlyOpen: 2 }),
      makeDetails({
        opened: 1205,
        currentlyOpen: 1000,
        complete: false,
        partialReason:
          "Issue metrics use only the first 100 GitHub Search results",
      }),
    ]);

    expect(result?.complete).toBe(false);
    expect(result?.partialReason).toBe(
      "Issue metrics use only the first 100 GitHub Search results"
    );
  });

  it("computes weighted avgCloseTimeDays across 3 accounts without rounding drift", () => {
    // Individual rounded days would be [1, 1, 2] -> mean 1.33 -> 1,
    // whereas exact raw close durations average (1.2 + 1.4 + 2.4) / 3 = 1.67 -> 2.
    const result = combineIssuesMetrics([
      makeDetails({
        opened: 1,
        closed: 1,
        avgCloseTimeDays: 1,
        totalCloseTimeMs: 1.2 * DAY_MS,
        closedSampleCount: 1,
        repoCounts: { r1: 1 },
      }),
      makeDetails({
        opened: 1,
        closed: 1,
        avgCloseTimeDays: 1,
        totalCloseTimeMs: 1.4 * DAY_MS,
        closedSampleCount: 1,
        repoCounts: { r2: 1 },
      }),
      makeDetails({
        opened: 1,
        closed: 1,
        avgCloseTimeDays: 2,
        totalCloseTimeMs: 2.4 * DAY_MS,
        closedSampleCount: 1,
        repoCounts: { r3: 1 },
      }),
    ]);

    expect(result?.avgCloseTimeDays).toBe(2);

    // Pairwise integer rounding would drift [1, 2, 1] -> round(1.5)=2, round(5/3)=2;
    // direct single-pass sum over raw durations gives round(4/3)=1.
    const noDrift = combineIssuesMetrics([
      makeDetails({
        closed: 1,
        avgCloseTimeDays: 1,
        totalCloseTimeMs: 1 * DAY_MS,
        closedSampleCount: 1,
      }),
      makeDetails({
        closed: 1,
        avgCloseTimeDays: 2,
        totalCloseTimeMs: 2 * DAY_MS,
        closedSampleCount: 1,
      }),
      makeDetails({
        closed: 1,
        avgCloseTimeDays: 1,
        totalCloseTimeMs: 1 * DAY_MS,
        closedSampleCount: 1,
      }),
    ]);

    expect(noDrift?.avgCloseTimeDays).toBe(1);
  });

  it("uses closedSampleCount as the avgCloseTimeDays denominator when closed exceeds sampled items", () => {
    const result = combineIssuesMetrics([
      makeDetails({
        opened: 150,
        closed: 150,
        avgCloseTimeDays: 2,
        totalCloseTimeMs: 4 * DAY_MS,
        closedSampleCount: 2,
        repoCounts: { "big-repo": 100 },
      }),
      makeDetails({
        opened: 1,
        closed: 1,
        avgCloseTimeDays: 5,
        totalCloseTimeMs: 5 * DAY_MS,
        closedSampleCount: 1,
        repoCounts: { "small-repo": 1 },
      }),
    ]);

    // (4 + 5) / (2 + 1) = 3 days (not 9 / 151 = 0)
    expect(result?.closed).toBe(151);
    expect(result?.avgCloseTimeDays).toBe(3);
  });

  it("sums per-repo counts across 3+ accounts for mostActiveRepo", () => {
    // Account 1 has higher total opened (6) split across repos, while shared-repo
    // accumulates 2 + 2 + 2 = 6 across all 3 accounts to win overall.
    const result = combineIssuesMetrics([
      makeDetails({
        opened: 6,
        currentlyOpen: 2,
        trend: 3,
        mostActiveRepo: "repo-a",
        repoCounts: { "repo-a": 4, "shared-repo": 2 },
      }),
      makeDetails({
        opened: 5,
        currentlyOpen: 1,
        trend: -2,
        mostActiveRepo: "repo-b",
        repoCounts: { "repo-b": 3, "shared-repo": 2 },
      }),
      makeDetails({
        opened: 3,
        currentlyOpen: 4,
        trend: 1,
        mostActiveRepo: "shared-repo",
        repoCounts: { "shared-repo": 2, "repo-c": 1 },
      }),
    ]);

    expect(result).toEqual({
      opened: 14,
      closed: 0,
      currentlyOpen: 7,
      avgCloseTimeDays: 0,
      trend: 2,
      mostActiveRepo: "shared-repo",
    });
  });

  it("ignores empty repo keys and returns null when all repoCounts are empty", () => {
    const result = combineIssuesMetrics([
      makeDetails({ repoCounts: { "": 5 } }),
      makeDetails({ repoCounts: {} }),
    ]);

    expect(result?.mostActiveRepo).toBeNull();
  });
});

describe("fetchIssuesMetrics and fetchIssuesMetricsDetails", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each([
    {
      scope: "single-account",
      accounts: [
        [
          "acme/api",
          "acme/api",
          "other/api",
          "other/api",
          "acme/web",
          "acme/web",
          "acme/web",
        ],
      ],
    },
    {
      scope: "combined-account",
      accounts: [
        ["acme/api", "acme/api", "acme/web", "acme/web"],
        ["other/api", "other/api", "acme/web"],
      ],
    },
  ])(
    "ranks distinct repositories separately in $scope metrics",
    async ({ accounts }) => {
      const details: IssuesMetricsDetails[] = [];
      for (const repos of accounts) {
        vi.mocked(fetch).mockImplementation(async (url) =>
          new URL(String(url)).searchParams.get("per_page") === "100"
            ? Response.json({
                total_count: repos.length,
                items: repos.map((repo) => ({
                  state: "open",
                  repository_url: `https://api.github.com/repos/${repo}`,
                })),
              })
            : Response.json({ total_count: 0 })
        );
        details.push(await fetchIssuesMetricsDetails("token", "alice"));
      }

      const metrics =
        details.length === 1
          ? details[0].metrics
          : combineIssuesMetrics(details);
      expect(metrics?.mostActiveRepo).toBe("acme/web");
    }
  );

  it("includes excludedOrgs filters and returns public-only shape from fetchIssuesMetrics", async () => {
    const mockFetch = vi.fn().mockImplementation(async (rawUrl: string) => {
      const url = String(rawUrl);
      if (url.includes("per_page=100")) {
        return new Response(
          JSON.stringify({
            total_count: 2,
            incomplete_results: false,
            items: [
              {
                state: "closed",
                created_at: "2026-11-01T00:00:00Z",
                closed_at: "2026-11-03T00:00:00Z",
                repository_url: "https://api.github.com/repos/org/core-app",
              },
              {
                state: "open",
                created_at: "2026-11-10T00:00:00Z",
                closed_at: null,
                repository_url: "https://api.github.com/repos/org/",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ total_count: 2 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", mockFetch);

    const details = await fetchIssuesMetricsDetails("tok-1", "alice", null, [
      "secret-org",
    ]);
    expect(details).toEqual({
      metrics: {
        opened: 2,
        closed: 1,
        currentlyOpen: 1,
        avgCloseTimeDays: 2,
        trend: 0,
        mostActiveRepo: "org/core-app",
      },
      totalCloseTimeMs: 2 * DAY_MS,
      closedSampleCount: 1,
      repoCounts: { "org/core-app": 1 },
    });

    const calledUrls = mockFetch.mock.calls.map(([u]) => String(u));
    expect(calledUrls).toHaveLength(3);
    for (const url of calledUrls) {
      expect(url).toContain("+-org:secret-org");
    }

    const publicMetrics = await fetchIssuesMetrics("tok-1", "alice", null, [
      "secret-org",
    ]);
    expect(Object.keys(publicMetrics).sort()).toEqual([
      "avgCloseTimeDays",
      "closed",
      "currentlyOpen",
      "mostActiveRepo",
      "opened",
      "trend",
    ]);
  });

  it.each([100, 150, 1205])(
    "uses one search page and marks the sample partial only when smaller than the total (%i)",
    async (total) => {
      const items = Array.from({ length: 100 }, (_, i): GitHubIssueItem => ({
        state: i < 25 ? "closed" : "open",
        created_at: "2026-11-01T00:00:00Z",
        closed_at: i < 25 ? "2026-11-03T00:00:00Z" : null,
        repository_url: `https://api.github.com/repos/org/${i < 75 ? "app" : "other"}`,
      }));
      const mockFetch = vi.fn().mockImplementation(async (rawUrl: string) => {
        const url = new URL(rawUrl);
        if (url.searchParams.get("per_page") === "100") {
          const page = url.searchParams.get("page");
          if (page && page !== "1") return new Response(null, { status: 500 });
          return Response.json({
            total_count: total,
            items,
            incomplete_results: false,
          });
        }
        return Response.json({ total_count: 0 });
      });
      vi.stubGlobal("fetch", mockFetch);

      const details = await fetchIssuesMetricsDetails("tok-1", "alice");
      expect(
        mockFetch.mock.calls.map(([url]) =>
          new URL(String(url)).searchParams.get("per_page")
        )
      ).toEqual(["100", "1", "1"]);
      expect(details.metrics).toMatchObject({
        opened: total,
        closed: 25,
        currentlyOpen: 75,
        avgCloseTimeDays: 2,
        mostActiveRepo: "org/app",
      });
      if (total > items.length) {
        expect(details.metrics).toMatchObject({
          complete: false,
          partialReason:
            "Issue metrics use only the first 100 GitHub Search results",
        });
      } else {
        expect(details.metrics.complete).toBeUndefined();
        expect(details.metrics.partialReason).toBeUndefined();
      }
    }
  );

  it("surfaces GitHub Search incomplete_results even when below the result cap", async () => {
    const mockFetch = vi.fn().mockImplementation(async (rawUrl: string) => {
      const url = String(rawUrl);
      return new Response(
        JSON.stringify(
          url.includes("per_page=100")
            ? {
                total_count: 1,
                incomplete_results: true,
                items: [
                  {
                    state: "open",
                    created_at: "2026-11-01T00:00:00Z",
                    closed_at: null,
                    repository_url: "https://api.github.com/repos/org/app",
                  },
                ],
              }
            : { total_count: 0 }
        ),
        { status: 200 }
      );
    });
    vi.stubGlobal("fetch", mockFetch);

    const details = await fetchIssuesMetricsDetails("tok-1", "alice");

    expect(details.metrics).toMatchObject({
      complete: false,
      partialReason: "GitHub Search reported incomplete issue results",
    });
  });

  it.each([
    ["2026-12-07T11:00:00Z", "created:2026-11-01..2026-11-07T11:00:00Z"],
    // November has no 31st, so last month stops at its last second.
    ["2026-12-31T11:00:00Z", "created:2026-11-01..2026-11-30T23:59:59Z"],
  ])(
    "on %s counts last month only up to the same point",
    async (now, lastMonthRange) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(now));
      const mockFetch = vi.fn().mockImplementation(
        async () =>
          new Response(JSON.stringify({ items: [], total_count: 0 }), {
            status: 200,
            headers: { "content-type": "application/json" },
          })
      );
      vi.stubGlobal("fetch", mockFetch);

      await fetchIssuesMetricsDetails("tok-1", "alice");

      const calledUrls = mockFetch.mock.calls.map(([u]) => String(u));
      expect(calledUrls).toContainEqual(
        expect.stringContaining(lastMonthRange)
      );
    }
  );
  // The suite pins TZ=UTC, which hides boundaries built in local time: they
  // only drift once the host is not on UTC.
  it.each([["Asia/Kolkata"], ["America/New_York"], ["Pacific/Apia"]])(
    "builds both month windows in UTC on a %s host",
    async (tz) => {
      const originalTz = process.env.TZ;
      process.env.TZ = tz;
      try {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-12-31T11:00:00Z"));
        const mockFetch = vi.fn().mockImplementation(
          async () =>
            new Response(JSON.stringify({ items: [], total_count: 0 }), {
              status: 200,
              headers: { "content-type": "application/json" },
            })
        );
        vi.stubGlobal("fetch", mockFetch);

        await fetchIssuesMetricsDetails("tok-1", "alice");

        const calledUrls = mockFetch.mock.calls.map(([u]) => String(u));
        expect(calledUrls).toContainEqual(
          expect.stringContaining("created:>=2026-12-01")
        );
        // Ends a second before this month starts, so the windows never overlap
        // and never leave a gap.
        expect(calledUrls).toContainEqual(
          expect.stringContaining("created:2026-11-01..2026-11-30T23:59:59Z")
        );
      } finally {
        process.env.TZ = originalTz;
      }
    }
  );
});

describe("issue comparison failures", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [1, 503, { message: "unavailable" }],
    [2, 503, { message: "unavailable" }],
    [1, 200, { total_count: 12, incomplete_results: true }],
    [2, 200, { total_count: 12, incomplete_results: true }],
    [2, 200, {}],
    [2, 200, { total_count: -1 }],
  ])("preserves metrics when comparison %i is unavailable", async (index, status, body) => {
    const fetchMock = vi.fn().mockImplementation(async () => {
      const call = fetchMock.mock.calls.length - 1;
      return Response.json(
        call === index ? body : { total_count: 2, items: [] },
        { status: call === index ? status : 200 }
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const details = await fetchIssuesMetricsDetails("tok", "alice");
    expect(details.metrics).toMatchObject({
      opened: 2, trend: 0, trendAvailable: false, complete: false,
      partialReason: "Issue metrics use only the first 100 GitHub Search results; Month comparison unavailable",
    });
  });

  it.each([401, 429])("preserves HTTP %i for comparison errors", async (status) => {
    const fetchMock = vi.fn().mockImplementation(async () => {
      const call = fetchMock.mock.calls.length - 1;
      return Response.json({ total_count: 0, items: [] }, {
        status: call === 1 ? status : 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchIssuesMetricsDetails("tok", "alice")).rejects.toMatchObject({
      name: status === 401 ? "GitHubAuthError" : "GitHubRateLimitError",
    });
  });
});
