import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GitHubAuthError } from "@/lib/github-fetch";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import { cacheDelete, metricsCacheKey } from "@/lib/metrics-cache";

const mocks = vi.hoisted(() => ({
  getSessionWithToken: vi.fn(),
  resolveAppUser: vi.fn(),
  getAllAccounts: vi.fn(),
  resolveGitHubAccountCredentials: vi.fn(),
  fetchCIAnalyticsForAccount: vi.fn(),
}));

vi.mock("@/lib/get-session-token", () => ({
  getSessionWithToken: mocks.getSessionWithToken,
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/github-accounts", () => ({
  getAllAccounts: mocks.getAllAccounts,
}));

vi.mock("@/lib/resolve-metrics-account", () => ({
  resolveGitHubAccountCredentials: mocks.resolveGitHubAccountCredentials,
}));

vi.mock("@/lib/ci-analytics", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ci-analytics")>();
  return {
    ...actual,
    fetchCIAnalyticsForAccount: mocks.fetchCIAnalyticsForAccount,
  };
});

import { GET } from "@/app/api/metrics/ci/route";
import type { CIAnalyticsResponse } from "@/lib/ci-analytics";

function makeRateLimitError(retryAfter: number) {
  return new GitHubRateLimitError(
    {
      code: "GITHUB_RATE_LIMITED",
      message: "GitHub API rate limit reached.",
      resetAt: null,
      resetAtEpoch: null,
    },
    retryAfter
  );
}

function makeCIResponse(
  overrides: Partial<CIAnalyticsResponse> = {}
): CIAnalyticsResponse {
  return {
    successRate: 100,
    averageDurationMinutes: 4,
    flakiestWorkflow: null,
    totalRuns: 5,
    reposChecked: 1,
    failedRepos: [],
    isComplete: (overrides.failedRepos?.length ?? 0) === 0,
    ...overrides,
  };
}

let userCounter = 0;

describe("GET /api/metrics/ci", () => {
  let githubId: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    userCounter += 1;
    githubId = `gh-ci-route-${userCounter}`;

    await cacheDelete(
      metricsCacheKey(githubId, "ci" as never, { accountId: "default" })
    );
    await cacheDelete(
      metricsCacheKey(githubId, "ci" as never, { accountId: "combined" })
    );

    mocks.getSessionWithToken.mockResolvedValue({
      session: {
        githubId,
        githubLogin: "octocat",
      },
      accessToken: "primary-token",
    });
    mocks.resolveAppUser.mockResolvedValue({
      id: `app-user-${userCounter}`,
      username: "octocat",
    });
    mocks.getAllAccounts.mockResolvedValue([
      { githubId, githubLogin: "octocat", token: "primary-token" },
      {
        githubId: "gh-linked-2",
        githubLogin: "octocat-work",
        token: "work-token",
      },
    ]);
  });

  it("preserves single-account 429 and Retry-After header", async () => {
    mocks.fetchCIAnalyticsForAccount.mockRejectedValueOnce(
      makeRateLimitError(120)
    );

    const res = await GET(new NextRequest("http://localhost/api/metrics/ci"));

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("120");
    const body = await res.json();
    expect(body.error).toBe("GITHUB_RATE_LIMITED");
  });

  it("preserves 429 with Retry-After in combined mode when any account is rate-limited", async () => {
    mocks.fetchCIAnalyticsForAccount
      .mockRejectedValueOnce(new Error("Upstream 500"))
      .mockRejectedValueOnce(makeRateLimitError(75));

    const res = await GET(
      new NextRequest("http://localhost/api/metrics/ci?accountId=combined")
    );

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("75");
    const body = await res.json();
    expect(body.error).toBe("GITHUB_RATE_LIMITED");
  });

  it("preserves 401 in combined mode when all accounts reject with GitHubAuthError", async () => {
    mocks.fetchCIAnalyticsForAccount
      .mockRejectedValueOnce(new GitHubAuthError())
      .mockRejectedValueOnce(new GitHubAuthError());

    const res = await GET(
      new NextRequest("http://localhost/api/metrics/ci?accountId=combined")
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "token_expired" });
  });

  it("returns 200 with partial-result metadata in combined mode when one account succeeds and another is rate-limited", async () => {
    mocks.fetchCIAnalyticsForAccount
      .mockResolvedValueOnce(
        makeCIResponse({ totalRuns: 4, reposChecked: 1, successRate: 100 })
      )
      .mockRejectedValueOnce(makeRateLimitError(55));

    const res = await GET(
      new NextRequest("http://localhost/api/metrics/ci?accountId=combined")
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      successRate: 100,
      totalRuns: 4,
      reposChecked: 1,
      isComplete: false,
      failedAccountsCount: 1,
      partialReason: "Failed to fetch CI analytics for 1 linked account(s).",
    });
  });

  it("returns 200 with partial-result metadata in combined mode when one account succeeds and another fails auth", async () => {
    mocks.fetchCIAnalyticsForAccount
      .mockResolvedValueOnce(
        makeCIResponse({ totalRuns: 4, reposChecked: 1, successRate: 100 })
      )
      .mockRejectedValueOnce(new GitHubAuthError());

    const res = await GET(
      new NextRequest("http://localhost/api/metrics/ci?accountId=combined")
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      successRate: 100,
      totalRuns: 4,
      reposChecked: 1,
      isComplete: false,
      failedAccountsCount: 1,
      partialReason: "Failed to fetch CI analytics for 1 linked account(s).",
    });
  });

  it.each(["__proto__", "constructor"])(
    "returns valid combined workflow stats for %s",
    async (name) => {
      mocks.fetchCIAnalyticsForAccount
        .mockResolvedValueOnce(
          makeCIResponse({
            totalRuns: 1,
            workflowStats: { CI: { failures: 0, total: 1 } },
          })
        )
        .mockResolvedValueOnce(
          makeCIResponse({
            totalRuns: 1,
            successRate: 0,
            flakiestWorkflow: name,
            workflowStats: { [name]: { failures: 1, total: 1 } },
          })
        );

      const res = await GET(
        new NextRequest("http://localhost/api/metrics/ci?accountId=combined")
      );

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.successRate).toBe(50);
      expect(body.flakiestWorkflow).toBe(name);
      expect(Object.hasOwn(body.workflowStats, name)).toBe(true);
      expect(body.workflowStats[name]).toEqual({ failures: 1, total: 1 });
    }
  );

  it("marks partial combined account failures incomplete and does not cache degraded results", async () => {
    mocks.fetchCIAnalyticsForAccount
      .mockResolvedValueOnce(
        makeCIResponse({ totalRuns: 4, reposChecked: 1, successRate: 100 })
      )
      .mockRejectedValueOnce(new Error("Linked account timeout"));

    const firstRes = await GET(
      new NextRequest("http://localhost/api/metrics/ci?accountId=combined")
    );
    expect(firstRes.status).toBe(200);
    const firstBody = await firstRes.json();
    expect(firstBody.isComplete).toBe(false);
    expect(firstBody.failedAccountsCount).toBe(1);
    expect(firstBody.partialReason).toContain("1 linked account");
    expect(firstBody.totalRuns).toBe(4);

    // Subsequent call after recovery must not be served the cached partial response.
    mocks.fetchCIAnalyticsForAccount
      .mockResolvedValueOnce(
        makeCIResponse({ totalRuns: 4, reposChecked: 1, successRate: 100 })
      )
      .mockResolvedValueOnce(
        makeCIResponse({ totalRuns: 6, reposChecked: 2, successRate: 50 })
      );

    const retryRes = await GET(
      new NextRequest("http://localhost/api/metrics/ci?accountId=combined")
    );
    expect(retryRes.status).toBe(200);
    const retryBody = await retryRes.json();
    expect(retryBody.isComplete).toBe(true);
    expect(retryBody.totalRuns).toBe(10);
    expect(retryBody.reposChecked).toBe(3);
  });

  it("assigns zero cache TTL when failedRepos is non-empty and caches complete results", async () => {
    mocks.fetchCIAnalyticsForAccount.mockResolvedValueOnce(
      makeCIResponse({
        totalRuns: 2,
        reposChecked: 2,
        failedRepos: ["octocat/flaky-repo"],
      })
    );

    const degradedRes = await GET(
      new NextRequest("http://localhost/api/metrics/ci")
    );
    expect(degradedRes.status).toBe(200);
    const degradedBody = await degradedRes.json();
    expect(degradedBody.failedRepos).toEqual(["octocat/flaky-repo"]);
    expect(degradedBody.isComplete).toBe(false);

    // Next request sees a recovered upstream and recomputes instead of hitting cache.
    mocks.fetchCIAnalyticsForAccount.mockResolvedValueOnce(
      makeCIResponse({
        totalRuns: 8,
        reposChecked: 2,
        failedRepos: [],
      })
    );

    const recoveredRes = await GET(
      new NextRequest("http://localhost/api/metrics/ci")
    );
    expect(recoveredRes.status).toBe(200);
    const recoveredBody = await recoveredRes.json();
    expect(recoveredBody.failedRepos).toEqual([]);
    expect(recoveredBody.isComplete).toBe(true);
    expect(recoveredBody.totalRuns).toBe(8);

    // Complete result IS cached (a third call reuses the cached response without calling fetcher again).
    const cachedRes = await GET(
      new NextRequest("http://localhost/api/metrics/ci")
    );
    expect(cachedRes.status).toBe(200);
    expect((await cachedRes.json()).totalRuns).toBe(8);
    expect(mocks.fetchCIAnalyticsForAccount).toHaveBeenCalledTimes(2);
  });
});
