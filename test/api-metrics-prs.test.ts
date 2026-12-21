// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  metricsCacheKey: vi.fn(),
  excludedOrgs: null as string[] | null,
}));

vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: async () => ({
    accessToken: "test-token",
    githubLogin: "alice",
    githubId: mocks.excludedOrgs ? "100" : undefined,
  }),
}));
vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
}));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: async () => ({ id: "app-alice" }),
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: {
              organizations_config: Object.fromEntries(
                (mocks.excludedOrgs ?? []).map((name) => [name, false])
              ),
            },
          }),
        }),
      }),
    }),
  },
}));
vi.mock("@/lib/supabase-admin", () => ({
  get isSupabaseAdminAvailable() {
    return mocks.excludedOrgs !== null;
  },
}));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: () => false,
  METRICS_CACHE_TTL_SECONDS: { prs: 900 },
  metricsCacheKey: mocks.metricsCacheKey,
  withMetricsCache: (_options: unknown, load: () => unknown) => load(),
}));

import { getAllAccounts } from "@/lib/github-accounts";
import { GET } from "@/app/api/metrics/prs/route";

const makePR = (number: number, isDraft = false) => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/alice/project/pull/${number}`,
  state: "OPEN",
  isDraft,
  createdAt: "2026-10-01T00:00:00Z",
  mergedAt: null,
  closedAt: null,
  additions: 0,
  deletions: 0,
  repository: { nameWithOwner: "alice/project" },
  reviews: { nodes: [] },
});

function mockSearch(
  openCount: number,
  nodes: ReturnType<typeof makePR>[],
  openDrafts: { issueCount: number } | null
) {
  mocks.githubRequest.mockResolvedValueOnce(
    Response.json({
      data: {
        inRange: { issueCount: 0, nodes: [] },
        openNow: { issueCount: openCount, nodes },
        openDrafts,
        user: null,
      },
    })
  );
}

const request = () => new NextRequest("https://devtrack.test/api/metrics/prs");

describe("GET /api/metrics/prs open drafts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses the separate count even when the newest draft is outside the 30 oldest results", async () => {
    const allOpen = Array.from({ length: 31 }, (_, i) =>
      makePR(i + 1, i === 30)
    );
    mockSearch(allOpen.length, allOpen.slice(0, 30), { issueCount: 1 });

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      open: 31,
      summary: { openNow: 31, draftsNow: 1 },
    });
    expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
    const { query, variables } = JSON.parse(
      mocks.githubRequest.mock.calls[0][1].body
    );
    expect(query).toContain(
      "openDrafts: search(query: $openDrafts, type: ISSUE, first: 1)"
    );
    expect(variables).toMatchObject({
      open: "is:pr author:alice is:open sort:created-asc",
      openDrafts: "is:pr author:alice is:open draft:true",
    });
    expect(mocks.metricsCacheKey).toHaveBeenCalledWith(
      "alice",
      "prs",
      expect.objectContaining({ v: 5 })
    );
  });

  it("preserves a legitimate zero for a truncated list", async () => {
    mockSearch(
      31,
      Array.from({ length: 30 }, (_, i) => makePR(i + 1)),
      { issueCount: 0 }
    );

    const response = await GET(request());
    expect(await response.json()).toMatchObject({
      summary: { openNow: 31, draftsNow: 0 },
    });
  });

  it("keeps other metrics when GitHub omits the count for a truncated list", async () => {
    mockSearch(
      31,
      Array.from({ length: 30 }, (_, i) => makePR(i + 1, i === 0)),
      null
    );

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      summary: { openNow: 31, draftsNow: null },
    });
  });

  it("falls back to counting the open list when every result was returned", async () => {
    mockSearch(2, [makePR(1), makePR(2, true)], null);

    const response = await GET(request());

    expect(await response.json()).toMatchObject({
      summary: { openNow: 2, draftsNow: 1 },
    });
  });
});

describe("GET /api/metrics/prs review scope", () => {
  function seedReviews(totalCount: number) {
    const review = (repo: string, state: string) => ({
      repository: { nameWithOwner: repo },
      pullRequestReview: { state },
      pullRequest: {
        url: `https://github.com/${repo}/pull/1`,
        author: { login: "bob" },
      },
    });
    mocks.githubRequest.mockResolvedValueOnce(
      Response.json({
        data: {
          inRange: { issueCount: 0, nodes: [] },
          openNow: { issueCount: 0, nodes: [] },
          openDrafts: { issueCount: 0 },
          user: {
            contributionsCollection: {
              pullRequestReviewContributions: {
                totalCount,
                nodes: [
                  review("Acme/web", "APPROVED"),
                  review("Other/api", "COMMENTED"),
                ],
              },
            },
          },
        },
      })
    );
  }
  const orgRequest = (org: string) =>
    new NextRequest(
      `https://devtrack.test/api/metrics/prs?accountId=org::${org}`
    );

  it("includes only selected organization reviews in the summary and legacy fields", async () => {
    seedReviews(2);
    const response = await GET(orgRequest("acme"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      reviews: { totalReviews: 1 },
      summary: {
        reviews: {
          total: 1,
          prsReviewed: 1,
          approved: 1,
          commented: 0,
          sampled: false,
          totalSampled: false,
          topRepos: [{ repo: "Acme/web", count: 1 }],
        },
      },
    });
  });

  it("reports a sampled lower bound even when the sample has no scoped reviews", async () => {
    seedReviews(140);
    const response = await GET(orgRequest("missing"));
    expect(await response.json()).toMatchObject({
      summary: {
        reviews: {
          total: 0,
          prsReviewed: 0,
          sampled: true,
          totalSampled: true,
          topRepos: [],
        },
      },
    });
  });

  it("excludes hidden organizations from the review breakdown", async () => {
    mocks.excludedOrgs = ["OTHER"];
    try {
      seedReviews(2);
      const response = await GET(request());
      expect(await response.json()).toMatchObject({
        summary: {
          reviews: {
            total: 1,
            commented: 0,
            topRepos: [{ repo: "Acme/web", count: 1 }],
          },
        },
      });
    } finally {
      mocks.excludedOrgs = null;
    }
  });

  it("preserves the exact GitHub total in an unfiltered view", async () => {
    seedReviews(140);
    const response = await GET(request());
    expect(await response.json()).toMatchObject({
      summary: {
        reviews: {
          total: 140,
          prsReviewed: 2,
          sampled: true,
          totalSampled: false,
        },
      },
    });
  });
});

describe("GET /api/metrics/prs merge-date view", () => {
  const mergeRequest = () =>
    new NextRequest(
      "https://devtrack.test/api/metrics/prs?view=merges&range=30d"
    );

  it("includes older PRs merged recently without changing the dashboard search", async () => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));

    try {
      const merged = ["2026-10-01", "2026-11-01", "2026-12-15"].map(
        (date, i) => ({
          ...makePR(i + 1),
          state: "MERGED",
          createdAt: `${date}T00:00:00Z`,
          mergedAt: "2026-12-16T00:00:00Z",
          repository: { nameWithOwner: "acme/project" },
        })
      );

      for (const nodes of [merged, merged.slice(2)]) {
        mocks.githubRequest.mockResolvedValueOnce(
          Response.json({
            data: {
              inRange: { issueCount: nodes.length, nodes },
              openNow: { issueCount: 1, nodes: [makePR(4)] },
              user: null,
            },
          })
        );
      }

      const insights = await (await GET(mergeRequest())).json();
      const dashboard = await (await GET(request())).json();

      const queries = mocks.githubRequest.mock.calls.map(
        ([, options]) => JSON.parse(options.body).variables.inRange
      );

      expect(queries[0]).toContain(
        "author:alice is:merged merged:>=2026-11-17T12:00:00Z"
      );
      expect(queries[0]).not.toContain("created:");
      expect(queries[1]).toContain("created:>=2026-11-17");

      expect(mocks.metricsCacheKey.mock.calls[0][2].view).toBe("merges");
      expect(mocks.metricsCacheKey.mock.calls[1][2].view).toBeUndefined();

      expect(insights).toMatchObject({
        open: 1,
        merged: 3,
        avgReviewHours: 45 * 24,
        summary: {
          mergedExternal: 3,
          sampled: false,
        },
      });

      expect(dashboard).toMatchObject({
        merged: 1,
        avgReviewHours: 24,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects partial combined merge counts when one account fails", async () => {
    vi.clearAllMocks();
    mocks.excludedOrgs = [];
    try {
      vi.mocked(getAllAccounts).mockResolvedValueOnce([
        { githubId: "100", githubLogin: "alice", token: "test-token" },
        { githubId: "200", githubLogin: "bob", token: "linked-token" },
      ]);
      const merged = {
        ...makePR(1),
        state: "MERGED",
        mergedAt: "2026-10-02T00:00:00Z",
      };
      mocks.githubRequest
        .mockResolvedValueOnce(
          Response.json({
            data: {
              inRange: { issueCount: 1, nodes: [merged] },
              openNow: { issueCount: 0, nodes: [] },
              user: null,
            },
          })
        )
        .mockRejectedValueOnce(new Error("Linked account fetch failed"));

      const req = mergeRequest();
      req.nextUrl.searchParams.set("accountId", "combined");
      const response = await GET(req);

      expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: "GitHub API error" });
    } finally {
      mocks.excludedOrgs = null;
    }
  });

  it("flags incomplete merge results for the AI loader", async () => {
    mocks.githubRequest.mockResolvedValueOnce(
      Response.json({
        data: {
          inRange: { issueCount: 101, nodes: [] },
          openNow: { issueCount: 0, nodes: [] },
          user: null,
        },
      })
    );

    const result = await (await GET(mergeRequest())).json();

    expect(result.summary.sampled).toBe(true);
  });

  it("accepts an empty merge window as complete", async () => {
    mockSearch(0, [], null);

    expect(await (await GET(mergeRequest())).json()).toMatchObject({
      merged: 0,
      summary: { sampled: false },
    });
  });
});
