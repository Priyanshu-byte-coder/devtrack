import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/cv/analyze/route";
import { GitHubAuthError } from "@/lib/github-fetch";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import type { ContributionClassification } from "@/types/cv-types";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  githubRequest: vi.fn(),
  fetchContributionData: vi.fn(),
  classifyContributions: vi.fn(),
  supabaseSelectResult: vi.fn(),
  supabaseUpsertResult: vi.fn(),
  fromMock: vi.fn(),
  resolveAppUser: vi.fn(),
  queryBuilder: null as null | Record<string, ReturnType<typeof vi.fn>>,
  upstashConfig: vi.fn(),
  upstashLimit: vi.fn(),
  upstashRefund: vi.fn(),
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mocks.upstashConfig,
  upstashRateLimitFixedWindow: mocks.upstashLimit,
  upstashRateLimitRefund: mocks.upstashRefund,
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/cv/cv-github-fetcher", () => ({
  fetchContributionData: mocks.fetchContributionData,
}));

vi.mock("@/lib/cv/cv-classifier", () => ({
  classifyContributions: mocks.classifyContributions,
}));

vi.mock("@/lib/supabase", () => {
  const queryBuilder = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(async () => mocks.supabaseSelectResult()),
    upsert: vi.fn(async () => mocks.supabaseUpsertResult()),
  };
  mocks.fromMock.mockReturnValue(queryBuilder);
  mocks.queryBuilder = queryBuilder;
  return {
    supabaseAdmin: {
      from: mocks.fromMock,
    },
  };
});

const mockClassification: ContributionClassification = {
  primaryDomain: "FullStack",
  domains: [
    { domain: "FullStack", score: 85, evidence: ["React", "Node"] },
    { domain: "Frontend", score: 70, evidence: ["Next.js"] },
    { domain: "Backend", score: 65, evidence: ["API routes"] },
  ],
  techStack: {
    languages: [
      {
        name: "TypeScript",
        occurrences: 12,
        confidence: "high",
        source: "language",
      },
    ],
    frameworks: [
      {
        name: "Next.js",
        occurrences: 8,
        confidence: "high",
        source: "topic",
      },
    ],
    tools: [
      {
        name: "Git",
        occurrences: 20,
        confidence: "high",
        source: "file_path",
      },
    ],
  },
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "Priyanshu-byte-coder/devtrack",
      url: "https://github.com/Priyanshu-byte-coder/devtrack",
      description: "Developer portfolio platform",
      detectedDomains: ["FullStack"],
      languages: ["TypeScript"],
      topics: ["nextjs"],
      complexity: "high",
      prsMerged: 10,
      totalAdditions: 3200,
      totalDeletions: 950,
      relevanceByRole: { "Full Stack Developer": 90 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 10,
    totalCommits: 45,
    totalAdditions: 3200,
    totalDeletions: 950,
    totalReposContributed: 2,
    totalIssues: 4,
    totalReviews: 3,
    avgPRSize: 415,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-11-29T10:00:00.000Z",
};

function postRequest(
  url = "http://localhost/api/cv/analyze",
  init?: RequestInit
) {
  return new Request(url, { method: "POST", ...init });
}

describe("GET & POST /api/cv/analyze", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Default: Upstash not configured, so the in-memory fallback is used.
    mocks.upstashConfig.mockReturnValue(null);
    mocks.upstashLimit.mockResolvedValue({ allowed: true });
    mocks.upstashRefund.mockResolvedValue(undefined);

    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-user-default",
      githubLogin: "developer-one",
      accessToken: "gho_test_access_token",
    });

    mocks.resolveAppUser.mockResolvedValue({ id: "app-user-uuid" });

    mocks.supabaseSelectResult.mockReturnValue({
      data: null,
      error: null,
    });

    mocks.supabaseUpsertResult.mockReturnValue({
      data: null,
      error: null,
    });

    mocks.fetchContributionData.mockResolvedValue({
      user: { login: "developer-one", avatarUrl: "", bio: null },
      repositories: [],
      contributionStats: {
        totalCommitContributions: 10,
        totalPullRequestContributions: 2,
        totalIssueContributions: 1,
        totalPullRequestReviewContributions: 0,
        totalContributions: 13,
      },
      fetchedAt: new Date().toISOString(),
    });

    mocks.classifyContributions.mockReturnValue(mockClassification);
  });

  describe("Authentication", () => {
    it("returns 401 when GET is called without an active session", async () => {
      mocks.getServerSession.mockResolvedValueOnce(null);

      const res = await GET();
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "Unauthorized" });
    });

    it("returns 401 when GET is called with a session missing githubId", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubLogin: "no-id-user",
      });

      const res = await GET();
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "Unauthorized" });
    });

    it("returns 401 when POST is called without an active session", async () => {
      mocks.getServerSession.mockResolvedValueOnce(null);

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "Unauthorized" });
    });

    it("returns 401 when POST is called with a session missing githubId", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubLogin: "no-id-user",
      });

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "Unauthorized" });
    });

    it("returns 401 token_expired without consuming rate-limit quota when session is TokenRevoked", async () => {
      mocks.upstashConfig.mockReturnValue({
        url: "https://upstash.test",
        token: "t",
      });
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-revoked-user",
        githubLogin: "revoked-user",
        accessToken: "gho_revoked",
        error: "TokenRevoked",
      });

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "token_expired" });
      expect(mocks.upstashLimit).not.toHaveBeenCalled();
      expect(mocks.fetchContributionData).not.toHaveBeenCalled();
    });

    it("returns 401 token_expired without consuming rate-limit quota when accessToken is missing", async () => {
      mocks.upstashConfig.mockReturnValue({
        url: "https://upstash.test",
        token: "t",
      });
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-missing-token-user",
        githubLogin: "missing-token-user",
      });

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "token_expired" });
      expect(mocks.upstashLimit).not.toHaveBeenCalled();
      expect(mocks.fetchContributionData).not.toHaveBeenCalled();
    });
  });

  describe("Supabase & Caching behavior", () => {
    it("GET returns cached analysis when record is found in database", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-user-cached",
        githubLogin: "cached-dev",
      });

      mocks.supabaseSelectResult.mockReturnValue({
        data: { analysis_data: mockClassification },
        error: null,
      });

      const res = await GET();
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({
        analysis: mockClassification,
        cached: true,
      });
      expect(mocks.fromMock).toHaveBeenCalledWith("cv_analyses");
    });

    it("GET returns 404 when no cached analysis exists", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-user-empty",
        githubLogin: "empty-dev",
      });

      mocks.supabaseSelectResult.mockReturnValueOnce({
        data: null,
        error: null,
      });

      const res = await GET();
      const body = await res.json();

      expect(res.status).toBe(404);
      expect(body).toEqual({ error: "No analysis yet" });
    });

    it("GET returns 500 when Supabase query returns a database error", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-user-dberr",
        githubLogin: "dberr-dev",
      });

      mocks.supabaseSelectResult.mockReturnValueOnce({
        data: null,
        error: { message: "connection to server at supabase lost" },
      });

      const res = await GET();
      const body = await res.json();

      expect(res.status).toBe(500);
      expect(body).toEqual({ error: "Could not read cached analysis" });
    });

    it("POST returns cached analysis immediately without re-fetching GitHub", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-user-post-cached",
        githubLogin: "post-cached-dev",
        accessToken: "gho_token",
      });

      mocks.supabaseSelectResult.mockReturnValue({
        data: { analysis_data: mockClassification },
        error: null,
      });

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({
        analysis: mockClassification,
        cached: true,
      });
      expect(mocks.fetchContributionData).not.toHaveBeenCalled();
      expect(mocks.classifyContributions).not.toHaveBeenCalled();
    });

    it("POST proceeds to compute fresh analysis when Supabase cache lookup fails with an error", async () => {
      const consoleWarnSpy = vi
        .spyOn(console, "warn")
        .mockImplementation(() => {});

      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-user-post-dberr",
        githubLogin: "post-dberr-dev",
        accessToken: "gho_token",
      });

      mocks.supabaseSelectResult.mockReturnValueOnce({
        data: null,
        error: { message: "database offline" },
      });

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({
        analysis: mockClassification,
        cached: false,
      });
      expect(mocks.fetchContributionData).toHaveBeenCalledWith(
        "gho_token",
        "post-dberr-dev"
      );
      expect(mocks.classifyContributions).toHaveBeenCalled();
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining("CV analyze cache check failed in POST"),
        expect.anything()
      );

      consoleWarnSpy.mockRestore();
    });
  });

  describe("GitHub resolution and error handling", () => {
    it("resolves login via GitHub API if session login is purely numeric", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-numeric-id",
        githubLogin: "219068160",
        accessToken: "gho_token",
      });

      mocks.githubRequest.mockResolvedValueOnce(
        new Response(JSON.stringify({ login: "resolved-handle" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(mocks.githubRequest).toHaveBeenCalledWith(
        "https://api.github.com/user",
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: "Bearer gho_token",
          }),
        })
      );
      expect(mocks.fetchContributionData).toHaveBeenCalledWith(
        "gho_token",
        "resolved-handle"
      );
      expect(body.cached).toBe(false);
    });

    it("returns 401 token_expired when GitHub user resolution receives 401", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-numeric-fail",
        githubLogin: "999999",
        accessToken: "gho_bad_token",
      });

      mocks.githubRequest.mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Bad credentials" }), {
          status: 401,
        })
      );

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "token_expired" });
    });

    it("returns 429 when GitHub user resolution hits a rate limit", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-numeric-rl",
        githubLogin: "999999",
        accessToken: "gho_token",
      });

      mocks.githubRequest.mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
          status: 403,
          headers: {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 120),
          },
        })
      );

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(429);
      expect(body.error).toBe("GITHUB_RATE_LIMITED");
    });

    it("returns 500 when GitHub user resolution fails with a non-auth server error", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-numeric-502",
        githubLogin: "999999",
        accessToken: "gho_token",
      });

      mocks.githubRequest.mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Bad Gateway" }), {
          status: 502,
        })
      );

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(500);
      expect(body).toEqual({
        error:
          "Could not analyze your GitHub activity right now. Please try again in a minute.",
      });
    });

    it("returns 401 token_expired when contribution fetch throws GitHubAuthError", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-expired-token-user",
        githubLogin: "expired-dev",
        accessToken: "gho_expired",
      });

      mocks.fetchContributionData.mockRejectedValueOnce(new GitHubAuthError());

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "token_expired" });
    });

    it("returns 429 when GitHub throws a rate limit error", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-rate-limited-user",
        githubLogin: "rate-limited-dev",
        accessToken: "gho_token",
      });

      const rateLimitError = new GitHubRateLimitError({
        code: "GITHUB_RATE_LIMITED",
        message: "GitHub API rate limit reached.",
        resetAt: "2026-11-29T11:00:00.000Z",
        resetAtEpoch: 1795950000,
      });

      mocks.fetchContributionData.mockRejectedValueOnce(rateLimitError);

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(429);
      expect(body.error).toBe("GITHUB_RATE_LIMITED");
      expect(res.headers.get("Retry-After")).toBeDefined();
    });

    it("returns 500 when contribution data fetch throws a generic network error", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-network-fail-user",
        githubLogin: "network-fail-dev",
        accessToken: "gho_token",
      });

      mocks.fetchContributionData.mockRejectedValueOnce(
        new Error("ETIMEDOUT: GitHub connection timeout")
      );

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(500);
      expect(body).toEqual({
        error:
          "Could not analyze your GitHub activity right now. Please try again in a minute.",
      });
    });
  });

  describe("Application rate limiting", () => {
    it("enforces in-memory rate limit of 3 fresh runs per hour per user", async () => {
      const rateLimitedUserId = "gh-user-hourly-rl";

      // 3 successful requests
      for (let i = 0; i < 3; i++) {
        mocks.getServerSession.mockResolvedValueOnce({
          githubId: rateLimitedUserId,
          githubLogin: "frequent-user",
          accessToken: "gho_token",
        });

        const res = await POST(postRequest());
        expect(res.status).toBe(200);
      }

      // 4th request must be rejected with 429
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: rateLimitedUserId,
        githubLogin: "frequent-user",
        accessToken: "gho_token",
      });

      const blockedRes = await POST(postRequest());
      const blockedBody = await blockedRes.json();

      expect(blockedRes.status).toBe(429);
      expect(blockedBody.error).toMatch(/limited to 3 runs per hour/i);
      expect(blockedRes.headers.get("Retry-After")).toBeDefined();
    });

    it("returns 429 with Retry-After from the shared Upstash limiter", async () => {
      mocks.upstashConfig.mockReturnValue({
        url: "https://upstash.test",
        token: "t",
      });
      mocks.upstashLimit.mockResolvedValueOnce({
        allowed: false,
        retryAfter: 1800,
      });
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-upstash-denied",
        githubLogin: "upstash-dev",
        accessToken: "gho_token",
      });

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).toBe("1800");
      expect(body.error).toBe(
        "GitHub analysis is limited to 3 runs per hour. Try again in 30 min."
      );
      expect(mocks.upstashLimit).toHaveBeenCalledWith({
        key: "cv-analyze:gh-upstash-denied",
        limit: 3,
        windowSeconds: 3600,
      });
      expect(mocks.fetchContributionData).not.toHaveBeenCalled();
    });

    it("does not consume the limiter on a cache hit", async () => {
      mocks.upstashConfig.mockReturnValue({
        url: "https://upstash.test",
        token: "t",
      });
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-cache-hit-rl",
        githubLogin: "cache-hit-dev",
        accessToken: "gho_token",
      });
      mocks.supabaseSelectResult.mockReturnValue({
        data: { analysis_data: mockClassification },
        error: null,
      });

      const res = await POST(postRequest());

      expect(res.status).toBe(200);
      expect((await res.json()).cached).toBe(true);
      expect(mocks.upstashLimit).not.toHaveBeenCalled();
      expect(mocks.upstashRefund).not.toHaveBeenCalled();
    });

    it("does not refund on a 429 rate-limit denial", async () => {
      mocks.upstashConfig.mockReturnValue({
        url: "https://upstash.test",
        token: "t",
      });
      mocks.upstashLimit.mockResolvedValueOnce({
        allowed: false,
        retryAfter: 900,
      });
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-upstash-no-refund-429",
        githubLogin: "upstash-dev",
        accessToken: "gho_token",
      });

      const res = await POST(postRequest());

      expect(res.status).toBe(429);
      expect(mocks.upstashRefund).not.toHaveBeenCalled();
    });

    it("refunds in-memory quota on failed GitHub analyses while enforcing 3 successful runs per hour", async () => {
      const userId = "gh-user-refund-memory";
      const session = {
        githubId: userId,
        githubLogin: "flaky-user",
        accessToken: "gho_token",
      };

      // Three failures: network error, auth error, rate limit error
      mocks.getServerSession.mockResolvedValueOnce(session);
      mocks.fetchContributionData.mockRejectedValueOnce(new Error("ETIMEDOUT"));
      expect((await POST(postRequest())).status).toBe(500);

      mocks.getServerSession.mockResolvedValueOnce(session);
      mocks.fetchContributionData.mockRejectedValueOnce(new GitHubAuthError());
      expect((await POST(postRequest())).status).toBe(401);

      mocks.getServerSession.mockResolvedValueOnce(session);
      mocks.fetchContributionData.mockRejectedValueOnce(
        new GitHubRateLimitError({
          code: "GITHUB_RATE_LIMITED",
          message: "GitHub API rate limit reached.",
          resetAt: "2026-11-29T11:00:00.000Z",
          resetAtEpoch: 1795950000,
        })
      );
      expect((await POST(postRequest())).status).toBe(429);

      // All 3 successful runs must still be allowed
      for (let i = 0; i < 3; i++) {
        mocks.getServerSession.mockResolvedValueOnce(session);
        const res = await POST(postRequest());
        expect(res.status).toBe(200);
      }

      // 4th successful attempt must be denied with 429
      mocks.getServerSession.mockResolvedValueOnce(session);
      const blockedRes = await POST(postRequest());
      expect(blockedRes.status).toBe(429);
      expect((await blockedRes.json()).error).toMatch(
        /limited to 3 runs per hour/i
      );
    });

    it("refunds Upstash quota when GitHub login resolution fails", async () => {
      mocks.upstashConfig.mockReturnValue({
        url: "https://upstash.test",
        token: "t",
      });
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-upstash-login-502",
        githubLogin: "999999",
        accessToken: "gho_token",
      });
      mocks.githubRequest.mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Bad Gateway" }), {
          status: 502,
        })
      );

      const res = await POST(postRequest());

      expect(res.status).toBe(500);
      expect(mocks.upstashRefund).toHaveBeenCalledWith({
        key: "cv-analyze:gh-upstash-login-502",
        windowSeconds: 3600,
      });
    });

    it("refunds Upstash quota on GitHubAuthError, GitHubRateLimitError, and generic failures", async () => {
      mocks.upstashConfig.mockReturnValue({
        url: "https://upstash.test",
        token: "t",
      });

      const cases: Array<{
        id: string;
        error: Error;
        expectedStatus: number;
      }> = [
        {
          id: "gh-upstash-auth-err",
          error: new GitHubAuthError(),
          expectedStatus: 401,
        },
        {
          id: "gh-upstash-rl-err",
          error: new GitHubRateLimitError({
            code: "GITHUB_RATE_LIMITED",
            message: "GitHub API rate limit reached.",
            resetAt: "2026-11-29T11:00:00.000Z",
            resetAtEpoch: 1795950000,
          }),
          expectedStatus: 429,
        },
        {
          id: "gh-upstash-net-err",
          error: new Error("fetch failed"),
          expectedStatus: 500,
        },
      ];

      for (const testCase of cases) {
        mocks.upstashRefund.mockClear();
        mocks.getServerSession.mockResolvedValueOnce({
          githubId: testCase.id,
          githubLogin: "upstash-dev",
          accessToken: "gho_token",
        });
        mocks.fetchContributionData.mockRejectedValueOnce(testCase.error);

        const res = await POST(postRequest());

        expect(res.status).toBe(testCase.expectedStatus);
        expect(mocks.upstashRefund).toHaveBeenCalledTimes(1);
        expect(mocks.upstashRefund).toHaveBeenCalledWith({
          key: `cv-analyze:${testCase.id}`,
          windowSeconds: 3600,
        });
      }
    });

    it("does not mask the original error response when refunding fails", async () => {
      const consoleWarnSpy = vi
        .spyOn(console, "warn")
        .mockImplementation(() => {});
      mocks.upstashConfig.mockReturnValue({
        url: "https://upstash.test",
        token: "t",
      });
      mocks.upstashRefund.mockRejectedValueOnce(new Error("redis down"));
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-upstash-refund-throw",
        githubLogin: "upstash-dev",
        accessToken: "gho_token",
      });
      mocks.fetchContributionData.mockRejectedValueOnce(new GitHubAuthError());

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(401);
      expect(body).toEqual({ error: "token_expired" });
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        "CV analyze: rate-limit refund failed:",
        expect.any(Error)
      );

      consoleWarnSpy.mockRestore();
    });
  });

  describe("Successful POST generation and caching", () => {
    it("successfully computes fresh classification and persists to Supabase cache", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-fresh-success",
        githubLogin: "fresh-dev",
        accessToken: "gho_fresh_token",
      });

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({
        analysis: mockClassification,
        cached: false,
      });

      expect(mocks.fetchContributionData).toHaveBeenCalledWith(
        "gho_fresh_token",
        "fresh-dev"
      );
      expect(mocks.classifyContributions).toHaveBeenCalled();
      expect(mocks.fromMock).toHaveBeenCalledWith("cv_analyses");
    });

    it("succeeds and returns fresh analysis even if Supabase cache upsert fails", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-nonfatal-cache",
        githubLogin: "nonfatal-dev",
        accessToken: "gho_token",
      });

      mocks.supabaseUpsertResult.mockReturnValueOnce({
        data: null,
        error: { message: "Disk full / failed to persist cache" },
      });

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({
        analysis: mockClassification,
        cached: false,
      });
    });

    it("bypasses the 24h Supabase cache when ?refresh=true is passed", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-refresh-query",
        githubLogin: "refresh-query-dev",
        accessToken: "gho_refresh_query",
      });

      mocks.supabaseSelectResult.mockReturnValue({
        data: { analysis_data: mockClassification },
        error: null,
      });

      const res = await POST(
        new Request("http://localhost/api/cv/analyze?refresh=true", {
          method: "POST",
        })
      );
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({
        analysis: mockClassification,
        cached: false,
      });
      expect(mocks.supabaseSelectResult).not.toHaveBeenCalled();
      expect(mocks.fetchContributionData).toHaveBeenCalledWith(
        "gho_refresh_query",
        "refresh-query-dev"
      );
      expect(mocks.classifyContributions).toHaveBeenCalled();
    });

    it("bypasses the 24h Supabase cache when { refresh: true } body is sent", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-refresh-body",
        githubLogin: "refresh-body-dev",
        accessToken: "gho_refresh_body",
      });

      mocks.supabaseSelectResult.mockReturnValue({
        data: { analysis_data: mockClassification },
        error: null,
      });

      const res = await POST(
        new Request("http://localhost/api/cv/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh: true }),
        })
      );
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({
        analysis: mockClassification,
        cached: false,
      });
      expect(mocks.supabaseSelectResult).not.toHaveBeenCalled();
      expect(mocks.fetchContributionData).toHaveBeenCalledWith(
        "gho_refresh_body",
        "refresh-body-dev"
      );
      expect(mocks.classifyContributions).toHaveBeenCalled();
    });
  });

  describe("Cache is keyed by users.id, not the GitHub id (#4089)", () => {
    it("GET reads the cached analysis by users.id", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "583231",
        githubLogin: "octocat",
        accessToken: "gho_token",
      });
      mocks.supabaseSelectResult.mockReturnValue({
        data: { analysis_data: mockClassification },
        error: null,
      });

      const res = await GET();

      expect(res.status).toBe(200);
      expect(mocks.resolveAppUser).toHaveBeenCalledWith("583231", "octocat");
      expect(mocks.queryBuilder!.eq).toHaveBeenCalledWith(
        "user_id",
        "app-user-uuid"
      );
      expect(mocks.queryBuilder!.eq).not.toHaveBeenCalledWith(
        "user_id",
        "583231"
      );
    });

    it("GET returns 500 when the app user can't be resolved", async () => {
      mocks.resolveAppUser.mockResolvedValueOnce(null);

      const res = await GET();

      expect(res.status).toBe(500);
      expect(mocks.fromMock).not.toHaveBeenCalled();
    });

    it("POST reads and writes the cache with users.id", async () => {
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "583231",
        githubLogin: "octocat",
        accessToken: "gho_token",
      });

      const res = await POST(postRequest());

      expect(res.status).toBe(200);
      expect(mocks.queryBuilder!.eq).toHaveBeenCalledWith(
        "user_id",
        "app-user-uuid"
      );
      expect(mocks.queryBuilder!.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ user_id: "app-user-uuid" }),
        { onConflict: "user_id" }
      );
    });

    it("POST still returns the analysis, uncached, when the app user can't be resolved", async () => {
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-no-app-user",
        githubLogin: "no-app-user",
        accessToken: "gho_token",
      });
      mocks.resolveAppUser.mockResolvedValueOnce(null);

      const res = await POST(postRequest());
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ analysis: mockClassification, cached: false });
      expect(mocks.queryBuilder!.upsert).not.toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalled();
      consoleErrorSpy.mockRestore();
    });

    it("POST logs a failed cache write as an error", async () => {
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      mocks.getServerSession.mockResolvedValueOnce({
        githubId: "gh-fk-fail",
        githubLogin: "fk-fail",
        accessToken: "gho_token",
      });
      mocks.supabaseUpsertResult.mockReturnValueOnce({
        data: null,
        error: {
          code: "23503",
          message:
            'insert or update on table "cv_analyses" violates foreign key constraint "cv_analyses_user_id_fkey"',
        },
      });

      const res = await POST(postRequest());

      expect(res.status).toBe(200);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "CV analyze: Supabase cache upsert failed:",
        "23503",
        expect.stringContaining("cv_analyses_user_id_fkey")
      );
      consoleErrorSpy.mockRestore();
    });
  });
});
