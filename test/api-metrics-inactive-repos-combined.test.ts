// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GitHubAuthError } from "@/lib/github-fetch";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const mocks = vi.hoisted(() => ({
  getSessionWithToken: vi.fn(),
  resolveAppUser: vi.fn(),
  getAllAccounts: vi.fn(),
  fetchUserRepos: vi.fn(),
  withMetricsCache: vi.fn((_options: unknown, load: () => unknown) => load()),
}));

vi.mock("@/lib/get-session-token", () => ({
  getSessionWithToken: mocks.getSessionWithToken,
}));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/github-accounts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github-accounts")>();
  return {
    ...actual,
    getAllAccounts: mocks.getAllAccounts,
  };
});
vi.mock("@/lib/github", () => ({
  fetchUserRepos: mocks.fetchUserRepos,
}));
vi.mock("@/lib/metrics-cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/metrics-cache")>();
  return {
    ...actual,
    isMetricsCacheBypassed: () => false,
    withMetricsCache: mocks.withMetricsCache,
  };
});

function makeStaleRepo(fullName: string) {
  return {
    full_name: fullName,
    html_url: `https://github.com/${fullName}`,
    private: false,
    visibility: "public",
    pushed_at: new Date(Date.now() - 45 * 86_400_000).toISOString(),
    updated_at: new Date(Date.now() - 45 * 86_400_000).toISOString(),
  };
}

describe("GET /api/metrics/inactive-repos?accountId=combined error handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.withMetricsCache.mockImplementation((_options, load) => load());
    mocks.getSessionWithToken.mockResolvedValue({
      accessToken: "token-primary",
      session: {
        githubId: "gh-1",
        githubLogin: "alice",
      },
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "app-user-1" });
    mocks.getAllAccounts.mockResolvedValue([
      { token: "token-primary", githubId: "gh-1", githubLogin: "alice" },
      { token: "token-work", githubId: "gh-2", githubLogin: "alice-work" },
    ]);
  });

  it("returns 429 with Retry-After when all accounts fail with GitHubRateLimitError", async () => {
    const resetAtEpoch = Math.ceil(Date.now() / 1000) + 120;
    mocks.fetchUserRepos.mockRejectedValue(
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

    const { GET } = await import("@/app/api/metrics/inactive-repos/route");
    const response = await GET(
      new NextRequest(
        "http://localhost/api/metrics/inactive-repos?days=30&accountId=combined"
      )
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("120");
    expect(await response.json()).toMatchObject({
      error: "GITHUB_RATE_LIMITED",
      message: "GitHub API rate limit reached.",
      rateLimit: { resetAtEpoch },
    });
  });

  it("prioritizes 429 with Retry-After over GitHubAuthError and generic errors when all accounts fail", async () => {
    mocks.fetchUserRepos.mockImplementation(async (token: string) => {
      if (token === "token-primary") throw new GitHubAuthError();
      throw new GitHubRateLimitError(null, 45);
    });

    const { GET } = await import("@/app/api/metrics/inactive-repos/route");
    const response = await GET(
      new NextRequest(
        "http://localhost/api/metrics/inactive-repos?days=30&accountId=combined"
      )
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("45");
  });

  it("returns 401 token_expired when all accounts fail and any failure is GitHubAuthError", async () => {
    mocks.fetchUserRepos.mockImplementation(async (token: string) => {
      if (token === "token-primary") throw new Error("Upstream failure");
      throw new GitHubAuthError();
    });

    const { GET } = await import("@/app/api/metrics/inactive-repos/route");
    const response = await GET(
      new NextRequest(
        "http://localhost/api/metrics/inactive-repos?days=30&accountId=combined"
      )
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "token_expired" });
  });

  it("returns 502 when all accounts fail for other reasons", async () => {
    mocks.fetchUserRepos.mockRejectedValue(new Error("Upstream failure"));

    const { GET } = await import("@/app/api/metrics/inactive-repos/route");
    const response = await GET(
      new NextRequest(
        "http://localhost/api/metrics/inactive-repos?days=30&accountId=combined"
      )
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "GitHub API error" });
  });

  it("preserves 200 partial success when at least one account succeeds", async () => {
    mocks.fetchUserRepos.mockImplementation(async (token: string) => {
      if (token === "token-primary") {
        throw new GitHubRateLimitError(null, 60);
      }
      return [makeStaleRepo("alice-work/old-service")];
    });

    const { GET } = await import("@/app/api/metrics/inactive-repos/route");
    const response = await GET(
      new NextRequest(
        "http://localhost/api/metrics/inactive-repos?days=30&accountId=combined"
      )
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      thresholdDays: number;
      repos: Array<{ name: string; visibility: string; url: string }>;
    };
    expect(body.thresholdDays).toBe(30);
    expect(body.repos).toHaveLength(1);
    expect(body.repos[0]).toMatchObject({
      name: "alice-work/old-service",
      visibility: "public",
      url: "https://github.com/alice-work/old-service",
    });
  });
});
