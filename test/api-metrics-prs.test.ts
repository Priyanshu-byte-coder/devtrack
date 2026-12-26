// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  metricsCacheKey: vi.fn(),
  excludedOrgs: null as string[] | null,
  cacheTtl: undefined as number | undefined,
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
  withMetricsCache: async (
    options: { ttlSeconds: number | ((fresh: unknown) => number) },
    load: () => Promise<unknown>
  ) => {
    const fresh = await load();
    mocks.cacheTtl =
      typeof options.ttlSeconds === "function"
        ? options.ttlSeconds(fresh)
        : options.ttlSeconds;
    return fresh;
  },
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
      expect.objectContaining({ v: 6 })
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

describe("GET /api/metrics/prs in-range pagination", () => {
  const merged = (number: number) => ({
    ...makePR(number),
    state: "MERGED",
    createdAt: "2026-12-01T00:00:00Z",
    mergedAt: "2026-12-01T06:00:00Z",
  });
  const prRange = (start: number, count: number) =>
    Array.from({ length: count }, (_, i) => merged(start + i));
  const inRange = (
    issueCount: number,
    nodes: ReturnType<typeof merged>[],
    endCursor: string | null
  ) => ({
    issueCount,
    pageInfo: { hasNextPage: endCursor !== null, endCursor },
    nodes,
  });
  const firstPage = (search: ReturnType<typeof inRange>) =>
    Response.json({
      data: {
        inRange: search,
        openNow: { issueCount: 0, nodes: [] },
        openDrafts: { issueCount: 0 },
        user: null,
      },
    });
  const nextPage = (search: ReturnType<typeof inRange>) =>
    Response.json({ data: { inRange: search } });
  const bodyOf = (call: number) =>
    JSON.parse(mocks.githubRequest.mock.calls[call][1].body);

  const mergeRequest = () =>
    new NextRequest(
      "https://devtrack.test/api/metrics/prs?view=merges&range=30d"
    );

  beforeEach(() => {
    vi.clearAllMocks();
    // Unused queued pages must not leak into the next test.
    mocks.githubRequest.mockReset();
    mocks.cacheTtl = undefined;
  });

  it("follows the cursor until GitHub has no more pages", async () => {
    mocks.githubRequest
      .mockResolvedValueOnce(firstPage(inRange(250, prRange(1, 100), "c1")))
      .mockResolvedValueOnce(nextPage(inRange(250, prRange(101, 100), "c2")))
      .mockResolvedValueOnce(nextPage(inRange(250, prRange(201, 50), null)));

    const result = await (await GET(request())).json();

    expect(mocks.githubRequest).toHaveBeenCalledTimes(3);
    const first = bodyOf(0);
    for (const [call, cursor] of [
      [1, "c1"],
      [2, "c2"],
    ] as const) {
      const { query, variables } = bodyOf(call);
      expect(query).toContain(
        "search(query: $inRange, type: ISSUE, first: 100, after: $after)"
      );
      expect(query).not.toContain("openNow");
      expect(variables).toEqual({
        inRange: first.variables.inRange,
        after: cursor,
      });
    }
    expect(result).toMatchObject({
      total: 250,
      merged: 250,
      summary: { opened: 250, merged: 250, sampled: false },
    });
    expect(mocks.cacheTtl).toBe(900);
  });

  it("reports the merge window complete once every page is read", async () => {
    mocks.githubRequest
      .mockResolvedValueOnce(firstPage(inRange(114, prRange(1, 100), "c1")))
      .mockResolvedValueOnce(nextPage(inRange(114, prRange(101, 14), null)));

    const result = await (await GET(mergeRequest())).json();

    expect(result).toMatchObject({
      merged: 114,
      avgReviewHours: 6,
      summary: { sampled: false },
    });
  });

  it("compares against GitHub's latest total when it grows mid-read", async () => {
    // A PR merged between requests shifts the results by one: one is missed.
    mocks.githubRequest
      .mockResolvedValueOnce(firstPage(inRange(150, prRange(1, 100), "c1")))
      .mockResolvedValueOnce(nextPage(inRange(151, prRange(101, 50), null)));

    const result = await (await GET(mergeRequest())).json();

    expect(result).toMatchObject({ merged: 150, summary: { sampled: true } });
  });

  it("stops at the page cap and marks the result sampled", async () => {
    mocks.githubRequest.mockResolvedValueOnce(
      firstPage(inRange(900, prRange(1, 100), "c1"))
    );
    for (let page = 2; page <= 9; page++)
      mocks.githubRequest.mockResolvedValueOnce(
        nextPage(inRange(900, prRange(page * 100 - 99, 100), `c${page}`))
      );

    const result = await (await GET(request())).json();

    expect(mocks.githubRequest).toHaveBeenCalledTimes(5);
    expect(result.summary).toMatchObject({ opened: 500, sampled: true });
    // The cap is permanent for this window: no point retrying sooner.
    expect(mocks.cacheTtl).toBe(900);
  });

  it("keeps the pages read when a later page fails, and retries soon", async () => {
    mocks.githubRequest
      .mockResolvedValueOnce(firstPage(inRange(150, prRange(1, 100), "c1")))
      .mockRejectedValueOnce(new Error("GitHub timeout"));

    const response = await GET(mergeRequest());

    expect(response.status).toBe(200);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
    expect(await response.json()).toMatchObject({
      merged: 100,
      summary: { sampled: true },
    });
    expect(mocks.cacheTtl).toBe(60);
  });

  it("starts no page after the deadline", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      mocks.githubRequest.mockImplementationOnce(async () => {
        vi.setSystemTime(Date.now() + 16_000);
        return firstPage(inRange(150, prRange(1, 100), "c1"));
      });

      const result = await (await GET(request())).json();

      expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
      expect(result.summary).toMatchObject({ opened: 100, sampled: true });
      expect(mocks.cacheTtl).toBe(60);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives a follow-up page only the time left before the deadline", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      mocks.githubRequest
        .mockImplementationOnce(async () => {
          vi.setSystemTime(Date.now() + 10_000);
          return firstPage(inRange(150, prRange(1, 100), "c1"));
        })
        .mockResolvedValueOnce(nextPage(inRange(150, prRange(101, 50), null)));
      const timeout = vi.spyOn(AbortSignal, "timeout");

      await GET(request());

      expect(timeout).toHaveBeenCalledWith(5_000);
      expect(mocks.githubRequest.mock.calls[1][1].signal).toBe(
        timeout.mock.results[0].value
      );
      timeout.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("GET /api/metrics/prs combined partial account failures", () => {
  const combinedRequest = (view?: string) => {
    const query = view
      ? `?accountId=combined&view=${view}`
      : "?accountId=combined";
    return new NextRequest(`https://devtrack.test/api/metrics/prs${query}`);
  };
  const accountPrResponse = (login: string, number: number) =>
    Response.json({
      data: {
        inRange: {
          issueCount: 1,
          nodes: [
            {
              ...makePR(number),
              url: `https://github.com/${login}/project/pull/${number}`,
              state: "MERGED",
              mergedAt: "2026-10-02T00:00:00Z",
              repository: { nameWithOwner: `${login}/project` },
            },
          ],
        },
        openNow: { issueCount: 0, nodes: [] },
        openDrafts: { issueCount: 0 },
        user: null,
      },
    });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.githubRequest.mockReset();
    mocks.excludedOrgs = [];
  });

  afterEach(() => {
    mocks.excludedOrgs = null;
  });

  it("reports partial results when 1 of 2 linked accounts succeeds", async () => {
    vi.mocked(getAllAccounts).mockResolvedValueOnce([
      { githubId: "100", githubLogin: "alice", token: "test-token" },
      { githubId: "200", githubLogin: "bob", token: "bob-token" },
    ]);
    mocks.githubRequest
      .mockResolvedValueOnce(accountPrResponse("alice", 1))
      .mockRejectedValueOnce(new Error("Linked account failed"));

    const response = await GET(combinedRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      merged: 1,
      complete: false,
      partialReason: "Pull request metrics loaded for 1 of 2 linked accounts",
    });
  });

  it("reports partial results when 2 of 3 linked accounts succeed", async () => {
    vi.mocked(getAllAccounts).mockResolvedValueOnce([
      { githubId: "100", githubLogin: "alice", token: "test-token" },
      { githubId: "200", githubLogin: "bob", token: "bob-token" },
      { githubId: "300", githubLogin: "carol", token: "carol-token" },
    ]);
    mocks.githubRequest
      .mockResolvedValueOnce(accountPrResponse("alice", 1))
      .mockRejectedValueOnce(new Error("bob failed"))
      .mockResolvedValueOnce(accountPrResponse("carol", 2));

    const response = await GET(combinedRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      merged: 2,
      complete: false,
      partialReason: "Pull request metrics loaded for 2 of 3 linked accounts",
    });
  });

  it("omits complete and partialReason when all linked accounts succeed", async () => {
    vi.mocked(getAllAccounts).mockResolvedValueOnce([
      { githubId: "100", githubLogin: "alice", token: "test-token" },
      { githubId: "200", githubLogin: "bob", token: "bob-token" },
    ]);
    mocks.githubRequest
      .mockResolvedValueOnce(accountPrResponse("alice", 1))
      .mockResolvedValueOnce(accountPrResponse("bob", 2));

    const response = await GET(combinedRequest());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ merged: 2 });
    expect(body).not.toHaveProperty("complete");
    expect(body).not.toHaveProperty("partialReason");
  });

  it("preserves 502 error in view=merges when any linked account fails", async () => {
    vi.mocked(getAllAccounts).mockResolvedValueOnce([
      { githubId: "100", githubLogin: "alice", token: "test-token" },
      { githubId: "200", githubLogin: "bob", token: "bob-token" },
    ]);
    mocks.githubRequest
      .mockResolvedValueOnce(accountPrResponse("alice", 1))
      .mockRejectedValueOnce(new Error("bob failed"));

    const response = await GET(combinedRequest("merges"));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "GitHub API error" });
  });
});
