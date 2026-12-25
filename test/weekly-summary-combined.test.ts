import "./setup";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { resolveAppUser } from "@/lib/resolve-user";
import { getAllAccounts, getAccountToken } from "@/lib/github-accounts";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const mockFetch = vi.fn();
const recordedCacheTtls = new Map<string, number>();
vi.stubGlobal("fetch", mockFetch);

vi.mock("@/lib/server-session", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: vi.fn().mockReturnValue(false),
  metricsCacheKey: vi.fn().mockImplementation((userId, endpoint, params) => {
    return `metrics:${userId}:${endpoint}:${JSON.stringify(params || {})}`;
  }),
  withMetricsCache: vi.fn().mockImplementation(
    async (
      opts: {
        key: string;
        ttlSeconds: number | ((fresh: unknown) => number);
      },
      fn: () => Promise<unknown>
    ) => {
      const fresh = await fn();
      const ttl =
        typeof opts.ttlSeconds === "function"
          ? opts.ttlSeconds(fresh)
          : opts.ttlSeconds;
      recordedCacheTtls.set(opts.key, ttl);
      return fresh;
    }
  ),
  METRICS_CACHE_TTL_SECONDS: { streak: 60 },
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: vi.fn(),
}));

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

const mockGetServerSession = vi.mocked(getServerSession);
const mockResolveAppUser = vi.mocked(resolveAppUser);
const mockGetAllAccounts = vi.mocked(getAllAccounts);
const mockGetAccountToken = vi.mocked(getAccountToken);

describe("GET /api/metrics/weekly-summary?accountId=combined", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
    recordedCacheTtls.clear();

    // The fixtures below are pinned to the week of Monday 2026-06-15, and the
    // route buckets commits into "this week" / "last week" relative to now.
    // Without a fixed clock this suite passes only during that one week.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-06-17T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("successfully fetches and merges weekly summaries across all linked accounts", async () => {
    // 1. Session Setup
    mockGetServerSession.mockResolvedValue({
      accessToken: "primary-token",
      githubLogin: "primary-login",
      githubId: "111",
    } as any);

    // 2. Database User Row Setup
    mockResolveAppUser.mockResolvedValue({ id: "user-row-id" } as any);

    // 3. Accounts List Setup
    mockGetAllAccounts.mockResolvedValue([
      { githubId: "111", githubLogin: "primary-login", token: "primary-token" },
      { githubId: "222", githubLogin: "linked-login", token: "linked-token" },
    ]);

    mockGetAccountToken.mockImplementation(async (userId, accountId) => {
      if (accountId === "222") return "linked-token";
      return null;
    });

    // 4. Mock GitHub API Responses for both accounts
    mockFetch.mockImplementation(async (rawUrl: string) => {
      const url = decodeURIComponent(String(rawUrl));
      // Commit timeline for primary-login (one shared search serves both weeks and the streak)
      if (
        url.includes("search/commits") &&
        url.includes("author:primary-login")
      ) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total_count: 2,
            items: [
              {
                commit: { author: { date: "2026-06-15T08:00:00Z" } },
                repository: { full_name: "org/repo-a" },
              }, // Monday (this week)
              {
                commit: { author: { date: "2026-06-09T12:00:00Z" } },
                repository: { full_name: "org/repo-a" },
              }, // Saturday (last week)
            ],
          }),
        } as any;
      }

      // Commit timeline for linked-login
      if (
        url.includes("search/commits") &&
        url.includes("author:linked-login")
      ) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total_count: 2,
            items: [
              {
                commit: { author: { date: "2026-06-15T09:00:00Z" } },
                repository: { full_name: "org/repo-b" },
              }, // Monday (this week)
              {
                commit: { author: { date: "2026-06-08T12:00:00Z" } },
                repository: { full_name: "org/repo-b" },
              }, // Friday (last week)
            ],
          }),
        } as any;
      }

      // PRs search for both accounts
      if (url.includes("search/issues") && url.includes("type:pr")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total_count: 1,
            items: [
              {
                created_at: "2026-06-15T10:00:00Z",
                state: "closed",
                pull_request: { merged_at: "2026-06-15T11:00:00Z" },
              },
            ],
          }),
        } as any;
      }

      return {
        ok: true,
        status: 200,
        json: async () => ({ total_count: 0, items: [] }),
      } as any;
    });

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const req = new NextRequest(
      "http://localhost/api/metrics/weekly-summary?accountId=combined"
    );
    const res = await GET(req);

    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.commits.current).toBe(2);
    expect(data.commits.previous).toBe(2);
    expect(data.commits.delta).toBe(0);
    expect(data.commits.trend).toBe("same");

    expect(data.prs.thisWeek.opened).toBe(2);
    expect(data.prs.thisWeek.merged).toBe(2);

    // Both accounts committed on Monday: one active day this week, not two.
    expect(data.activeDays.thisWeek).toBe(1);
    expect(data.activeDays.lastWeek).toBe(2);
    expect(data.activeDates.thisWeek).toEqual(["2026-06-15"]);
    expect(data.complete).toBe(true);

    const issueSearches = mockFetch.mock.calls
      .map(([url]) => decodeURIComponent(String(url)))
      .filter(
        (url) => url.includes("search/issues") && url.includes("type:issue")
      );
    expect(
      issueSearches.some((url) => url.includes("created:>=2026-06-03"))
    ).toBe(true);
    expect(
      issueSearches.some((url) => url.includes("closed:>=2026-06-03"))
    ).toBe(true);
  });

  it("takes the top repository from the combined breakdown", async () => {
    mockGetServerSession.mockResolvedValue({
      accessToken: "primary-token",
      githubLogin: "primary-login",
      githubId: "111",
    } as any);
    mockResolveAppUser.mockResolvedValue({ id: "user-row-id" } as any);
    mockGetAllAccounts.mockResolvedValue([
      { githubId: "111", githubLogin: "primary-login", token: "primary-token" },
      { githubId: "222", githubLogin: "linked-login", token: "linked-token" },
    ]);
    mockGetAccountToken.mockImplementation(async (_userId, accountId) =>
      accountId === "222" ? "linked-token" : null
    );

    const commit = (date: string, repo: string) => ({
      commit: { author: { date } },
      repository: { full_name: repo },
    });
    mockFetch.mockImplementation(async (rawUrl: string) => {
      const url = decodeURIComponent(String(rawUrl));
      let items: unknown[] = [];
      // The primary account is busier overall but spread over four repos.
      if (
        url.includes("search/commits") &&
        url.includes("author:primary-login")
      )
        items = [
          commit("2026-06-17T08:00:00Z", "org/a4"),
          commit("2026-06-16T10:00:00Z", "org/a3"),
          commit("2026-06-16T08:00:00Z", "org/a2"),
          commit("2026-06-15T08:00:00Z", "org/a1"),
        ];
      if (url.includes("search/commits") && url.includes("author:linked-login"))
        items = [
          commit("2026-06-17T09:00:00Z", "org/repo-b"),
          commit("2026-06-16T09:00:00Z", "org/repo-b"),
          commit("2026-06-15T09:00:00Z", "org/repo-b"),
        ];
      return {
        ok: true,
        status: 200,
        json: async () => ({ total_count: items.length, items }),
      } as any;
    });

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/weekly-summary?accountId=combined"
      )
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.topRepo).toBe("org/repo-b");
    expect(data.repoBreakdown[0]).toEqual({
      repoName: "org/repo-b",
      commits: 3,
    });
    expect(data.activeDays.thisWeek).toBe(3);
  });

  function setupTwoAccounts() {
    mockGetServerSession.mockResolvedValue({
      accessToken: "primary-token",
      githubLogin: "primary-login",
      githubId: "111",
    } as any);
    mockResolveAppUser.mockResolvedValue({ id: "user-row-id" } as any);
    mockGetAllAccounts.mockResolvedValue([
      { githubId: "111", githubLogin: "primary-login", token: "primary-token" },
      { githubId: "222", githubLogin: "linked-login", token: "linked-token" },
    ]);
    mockGetAccountToken.mockImplementation(async (_userId, accountId) =>
      accountId === "222" ? "linked-token" : null
    );
  }

  it("returns 429 with Retry-After when all linked accounts fail with GitHubRateLimitError", async () => {
    setupTwoAccounts();
    const resetAtEpoch = Math.ceil(Date.now() / 1000) + 120;
    mockFetch.mockRejectedValue(
      new GitHubRateLimitError(
        {
          code: "GITHUB_RATE_LIMITED",
          message: "GitHub API rate limit reached.",
          resetAt: new Date(resetAtEpoch * 1000).toISOString(),
          resetAtEpoch,
        },
        120
      )
    );

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/weekly-summary?accountId=combined"
      )
    );

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("120");
    expect(await res.json()).toMatchObject({
      error: "GITHUB_RATE_LIMITED",
      message: "GitHub API rate limit reached.",
      rateLimit: { resetAtEpoch },
    });
  });

  it("returns 401 token_expired when all linked accounts fail with GitHubAuthError", async () => {
    setupTwoAccounts();
    mockFetch.mockResolvedValue(new Response(null, { status: 401 }));

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/weekly-summary?accountId=combined"
      )
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "token_expired" });
  });

  it("returns 502 when all linked accounts fail with generic errors", async () => {
    setupTwoAccounts();
    mockFetch.mockResolvedValue(new Response(null, { status: 500 }));

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/weekly-summary?accountId=combined"
      )
    );

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "GitHub API error" });
  });

  it("prioritizes rate-limit over auth and auth over generic errors when all accounts fail", async () => {
    setupTwoAccounts();
    const { GET } = await import("@/app/api/metrics/weekly-summary/route");

    mockFetch.mockImplementation(async (rawUrl: string) => {
      const url = decodeURIComponent(String(rawUrl));
      if (url.includes("author:primary-login")) {
        return new Response(null, { status: 401 });
      }
      throw new GitHubRateLimitError(null, 45);
    });
    const rateLimitRes = await GET(
      new NextRequest(
        "http://localhost/api/metrics/weekly-summary?accountId=combined"
      )
    );
    expect(rateLimitRes.status).toBe(429);
    expect(rateLimitRes.headers.get("Retry-After")).toBe("45");

    mockFetch.mockImplementation(async (rawUrl: string) => {
      const url = decodeURIComponent(String(rawUrl));
      if (url.includes("author:primary-login")) {
        return new Response(null, { status: 500 });
      }
      return new Response(null, { status: 401 });
    });
    const authRes = await GET(
      new NextRequest(
        "http://localhost/api/metrics/weekly-summary?accountId=combined"
      )
    );
    expect(authRes.status).toBe(401);
    expect(await authRes.json()).toEqual({ error: "token_expired" });
  });

  it("preserves partial success when one account fails with a rate limit and another succeeds", async () => {
    setupTwoAccounts();
    mockFetch.mockImplementation(async (rawUrl: string) => {
      const url = decodeURIComponent(String(rawUrl));
      if (url.includes("author:primary-login")) {
        throw new GitHubRateLimitError(null, 60);
      }
      if (
        url.includes("search/commits") &&
        url.includes("author:linked-login")
      ) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total_count: 1,
            items: [
              {
                commit: { author: { date: "2026-06-16T10:00:00Z" } },
                repository: { full_name: "org/repo-b" },
              },
            ],
          }),
        } as any;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ total_count: 0, items: [] }),
      } as any;
    });

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/weekly-summary?accountId=combined"
      )
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.commits.current).toBe(1);
    expect(data.topRepo).toBe("org/repo-b");
    expect(data.complete).toBe(false);
    expect(data.partialReason).toBe("Some linked accounts could not be loaded");
    expect(
      recordedCacheTtls.get(
        'metrics:user-row-id:weekly-summary:{"accountId":"combined","v":3}'
      )
    ).toBe(0);
  });

  it("caches combined summary for 300 seconds when all linked accounts load", async () => {
    setupTwoAccounts();
    mockFetch.mockImplementation(async (rawUrl: string) => {
      const url = decodeURIComponent(String(rawUrl));
      if (url.includes("search/commits")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total_count: 1,
            items: [
              {
                commit: { author: { date: "2026-06-16T10:00:00Z" } },
                repository: { full_name: "org/repo-a" },
              },
            ],
          }),
        } as any;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ total_count: 0, items: [] }),
      } as any;
    });

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/weekly-summary?accountId=combined"
      )
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.complete).toBe(true);
    expect(
      recordedCacheTtls.get(
        'metrics:user-row-id:weekly-summary:{"accountId":"combined","v":3}'
      )
    ).toBe(300);
  });

  it("still caches combined summary for 300 seconds when all accounts load but search results are capped", async () => {
    setupTwoAccounts();
    mockFetch.mockImplementation(async (rawUrl: string, init?: RequestInit) => {
      const url = decodeURIComponent(String(rawUrl));
      const auth = new Headers(init?.headers).get("authorization");
      if (
        auth === "Bearer primary-token" &&
        url.includes("search/issues") &&
        url.includes("type:pr")
      ) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total_count: 1500,
            incomplete_results: true,
            items: [
              {
                created_at: "2026-06-15T10:00:00Z",
                state: "closed",
                pull_request: { merged_at: "2026-06-15T11:00:00Z" },
              },
            ],
          }),
        } as any;
      }
      if (url.includes("search/commits")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total_count: 1,
            items: [
              {
                commit: { author: { date: "2026-06-16T10:00:00Z" } },
                repository: { full_name: "org/repo-a" },
              },
            ],
          }),
        } as any;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ total_count: 0, items: [] }),
      } as any;
    });

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/weekly-summary?accountId=combined"
      )
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.complete).toBe(false);
    expect(
      recordedCacheTtls.get(
        'metrics:user-row-id:weekly-summary:{"accountId":"combined","v":3}'
      )
    ).toBe(300);
  });
});
