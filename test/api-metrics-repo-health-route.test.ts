import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  collectAuthorCommits: vi.fn(),
  githubGraphQL: vi.fn(),
  resolvedTtl: null as number | null,
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({ authOptions: {} }));

vi.mock("@/lib/github-search", () => ({
  collectAuthorCommits: mocks.collectAuthorCommits,
  requireUnthrottled: (result: unknown) => result,
  scopeCommits: <T>(items: T[]) => items,
  resetCommitTimelines: vi.fn(),
}));

vi.mock("@/lib/github-fetch", () => ({
  githubGraphQL: mocks.githubGraphQL,
}));

vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: () => true,
  metricsCacheKey: () => "repo-health-test",
  withMetricsCache: async (
    options: { ttlSeconds: number | ((fresh: unknown) => number) },
    loadFresh: () => Promise<unknown>
  ) => {
    const fresh = await loadFresh();
    mocks.resolvedTtl =
      typeof options.ttlSeconds === "function"
        ? options.ttlSeconds(fresh)
        : options.ttlSeconds;
    return fresh;
  },
}));

// This route may read saved organization settings. Keep the API test isolated
// from Supabase so its result does not depend on database credentials/network.
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {},
  isSupabaseAdminAvailable: false,
}));

const session = {
  accessToken: "test-token",
  githubLogin: "octocat",
  githubId: "github-user-1",
};

function request() {
  return new NextRequest("http://localhost/api/metrics/repo-health?days=30");
}

describe("GET /api/metrics/repo-health", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolvedTtl = null;
    mocks.getServerSession.mockResolvedValue(session);
    mocks.collectAuthorCommits.mockResolvedValue({
      items: [
        {
          commit: { author: { date: new Date().toISOString() } },
          repository: {
            full_name: "acme/app",
            html_url: "https://github.com/acme/app",
          },
        },
      ],
      total: 1,
      complete: true,
    });

    const now = new Date().toISOString();
    mocks.githubGraphQL.mockResolvedValue({
      repository: {
        issues: { totalCount: 0 },
        recentPrs: {
          nodes: [{ createdAt: now, closedAt: now, mergedAt: now }],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
        mergedPrs: { nodes: [{ mergedAt: now }] },
        defaultBranchRef: {
          target: {
            window: { totalCount: 10 },
            latest: { nodes: [{ committedDate: now }] },
          },
        },
      },
    });
  });

  it("returns unmeasured signals as null and excludes them from the score", async () => {
    const { GET } = await import("@/app/api/metrics/repo-health/route");

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.repos).toHaveLength(1);
    expect(body.repos[0].signals).toMatchObject({
      contributorCount: null,
      documentationScore: null,
    });
    expect(body.repos[0].score).toBe(100);
  });

  it("includes PRs beyond the first page when they are in the window", async () => {
    const now = new Date().toISOString();
    const first = Array.from({ length: 100 }, () => ({
      createdAt: now,
      closedAt: null,
      mergedAt: null,
    }));
    mocks.githubGraphQL
      .mockResolvedValueOnce({
        repository: {
          issues: { totalCount: 0 },
          defaultBranchRef: null,
          recentPrs: {
            nodes: first,
            pageInfo: { hasNextPage: true, endCursor: "next" },
          },
        },
      })
      .mockResolvedValueOnce({
        repository: {
          recentPrs: {
            nodes: [{ createdAt: now, closedAt: now, mergedAt: now }],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      });
    const { GET } = await import("@/app/api/metrics/repo-health/route");
    const body = await (await GET(request())).json();
    expect(body.repos[0].signals.prMergeRate).toBeCloseTo(1 / 101);
    expect(mocks.githubGraphQL).toHaveBeenCalledTimes(2);
    expect(mocks.githubGraphQL.mock.calls[1][2]).toMatchObject({
      after: "next",
    });
  });

  it("fetches repository signals concurrently", async () => {
    mocks.collectAuthorCommits.mockResolvedValue({
      items: ["acme/app", "acme/other"].map((full_name) => ({
        commit: { author: { date: new Date().toISOString() } },
        repository: { full_name, html_url: `https://github.com/${full_name}` },
      })),
      total: 2,
      complete: true,
    });
    const resolvers: Array<(value: unknown) => void> = [];
    mocks.githubGraphQL.mockImplementation(
      () => new Promise((resolve) => resolvers.push(resolve))
    );
    const { GET } = await import("@/app/api/metrics/repo-health/route");
    const response = GET(request());
    try {
      await vi.waitFor(() => expect(resolvers).toHaveLength(2));
    } finally {
      for (const resolve of resolvers) {
        resolve({
          repository: {
            issues: { totalCount: 0 },
            defaultBranchRef: null,
            recentPrs: {
              nodes: [],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        });
      }
    }
    expect((await (await response).json()).repos).toHaveLength(2);
  });

  it("caps pagination at three pages and marks the resulting stats as sampled", async () => {
    const now = new Date().toISOString();
    const open = { createdAt: now, closedAt: null, mergedAt: null };
    const merged = { createdAt: now, closedAt: now, mergedAt: now };
    mocks.githubGraphQL
      .mockResolvedValueOnce({
        repository: {
          issues: { totalCount: 0 },
          defaultBranchRef: null,
          recentPrs: {
            nodes: Array(100).fill(open),
            pageInfo: { hasNextPage: true, endCursor: "page-1" },
          },
        },
      })
      .mockResolvedValueOnce({
        repository: {
          recentPrs: {
            nodes: Array(100).fill(open),
            pageInfo: { hasNextPage: true, endCursor: "page-2" },
          },
        },
      })
      .mockResolvedValueOnce({
        repository: {
          recentPrs: {
            nodes: Array(100).fill(merged),
            pageInfo: { hasNextPage: true, endCursor: "page-3" },
          },
        },
      });
    const { GET } = await import("@/app/api/metrics/repo-health/route");
    const body = await (await GET(request())).json();
    expect(mocks.githubGraphQL).toHaveBeenCalledTimes(3);
    expect(body.repos[0].signals).toMatchObject({
      prMergeRate: 1 / 3,
      avgPrOpenTimeHours: 0,
      prStatsSampled: true,
    });
    expect(body.repos[0].signals.prStatsIncomplete).toBeUndefined();
  });

  it("marks PR stats unavailable when a later page fails", async () => {
    mocks.githubGraphQL
      .mockResolvedValueOnce({
        repository: {
          issues: { totalCount: 0 },
          defaultBranchRef: null,
          recentPrs: {
            nodes: [
              {
                createdAt: new Date().toISOString(),
                closedAt: null,
                mergedAt: null,
              },
            ],
            pageInfo: { hasNextPage: true, endCursor: "next" },
          },
        },
      })
      .mockRejectedValueOnce(new Error("rate limited"));
    const { GET } = await import("@/app/api/metrics/repo-health/route");
    const body = await (await GET(request())).json();
    expect(body.repos[0].signals).toMatchObject({
      prMergeRate: null,
      avgPrOpenTimeHours: null,
      prStatsIncomplete: true,
    });
  });

  it("stops paging once the requested time window is covered", async () => {
    const old = new Date(Date.now() - 31 * 86400000).toISOString();
    mocks.githubGraphQL.mockResolvedValueOnce({
      repository: {
        issues: { totalCount: 0 },
        defaultBranchRef: null,
        recentPrs: {
          nodes: [{ createdAt: old, closedAt: null, mergedAt: null }],
          pageInfo: { hasNextPage: true, endCursor: "next" },
        },
      },
    });
    const { GET } = await import("@/app/api/metrics/repo-health/route");
    const body = await (await GET(request())).json();
    expect(body.repos[0].signals.prMergeRate).toBeNull();
    expect(body.repos[0].signals.prStatsIncomplete).toBeUndefined();
    expect(mocks.githubGraphQL).toHaveBeenCalledTimes(1);
  });

  it("returns 502 instead of an empty list when every repo fetch fails", async () => {
    mocks.githubGraphQL.mockRejectedValue(
      new Error("GitHub GraphQL unavailable")
    );
    const { GET } = await import("@/app/api/metrics/repo-health/route");

    const response = await GET(request());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "GitHub API error" });
  });

  it("propagates the rate-limit error when every repo fetch fails", async () => {
    mocks.collectAuthorCommits.mockResolvedValue({
      items: ["acme/app", "acme/other"].map((full_name) => ({
        commit: { author: { date: new Date().toISOString() } },
        repository: { full_name, html_url: `https://github.com/${full_name}` },
      })),
      total: 2,
      complete: true,
    });
    mocks.githubGraphQL
      .mockRejectedValueOnce(new Error("GitHub GraphQL unavailable"))
      .mockRejectedValueOnce(new GitHubRateLimitError(null));
    const { GET } = await import("@/app/api/metrics/repo-health/route");

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(429);
    expect(body.error).toBe("GITHUB_RATE_LIMITED");
  });

  it("still returns successful repos when another repo fetch fails", async () => {
    mocks.collectAuthorCommits.mockResolvedValue({
      items: ["acme/app", "acme/other"].map((full_name) => ({
        commit: { author: { date: new Date().toISOString() } },
        repository: { full_name, html_url: `https://github.com/${full_name}` },
      })),
      total: 2,
      complete: true,
    });
    const now = new Date().toISOString();
    mocks.githubGraphQL
      .mockResolvedValueOnce({
        repository: {
          issues: { totalCount: 0 },
          defaultBranchRef: null,
          recentPrs: {
            nodes: [{ createdAt: now, closedAt: now, mergedAt: now }],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      })
      .mockRejectedValueOnce(new Error("GitHub GraphQL unavailable"));
    const { GET } = await import("@/app/api/metrics/repo-health/route");

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.repos).toHaveLength(1);
    expect(mocks.resolvedTtl).toBe(0);
  });

  it("caches complete repository health results for 30 minutes", async () => {
    const { GET } = await import("@/app/api/metrics/repo-health/route");

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.repos).toHaveLength(1);
    expect(mocks.resolvedTtl).toBe(30 * 60);
  });

  it("returns an empty list when the commit timeline has no repos", async () => {
    mocks.collectAuthorCommits.mockResolvedValue({
      items: [],
      total: 0,
      complete: true,
    });
    const { GET } = await import("@/app/api/metrics/repo-health/route");

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ repos: [] });
    expect(mocks.githubGraphQL).not.toHaveBeenCalled();
  });
});
