import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/coding-activity-insights/route";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const mocks = vi.hoisted(() => ({
  getSessionWithToken: vi.fn(),
  resolveAppUser: vi.fn(),
  collectAuthorCommits: vi.fn(),
  getAllAccounts: vi.fn(),
  getAccountToken: vi.fn(),
}));

vi.mock("@/lib/get-session-token", () => ({
  getSessionWithToken: mocks.getSessionWithToken,
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/github-search", () => ({
  collectAuthorCommits: mocks.collectAuthorCommits,
  requireUnthrottled: <T extends { throttled?: boolean }>(result: T) => result,
  resetCommitTimelines: vi.fn(),
}));

vi.mock("@/lib/github-accounts", () => ({
  getAllAccounts: mocks.getAllAccounts,
  getAccountToken: mocks.getAccountToken,
}));

vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: () => false,
  METRICS_CACHE_TTL_SECONDS: { "coding-activity-insights": 300 },
  metricsCacheKey: (userId: string, metric: string) => `${userId}:${metric}`,
  withMetricsCache: async (_opts: unknown, fetcher: () => Promise<unknown>) =>
    fetcher(),
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: vi.fn(),
  },
}));

const baseSession = {
  session: {
    githubId: "gh-123",
    githubLogin: "octocat",
  },
  accessToken: "gh-token",
};

function makeRequest(query = "") {
  return new NextRequest(
    `http://localhost/api/metrics/coding-activity-insights${query}`
  );
}

describe("GET /api/metrics/coding-activity-insights", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSessionWithToken.mockResolvedValue(baseSession);
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-1" });
    mocks.collectAuthorCommits.mockResolvedValue({
      items: [
        { commit: { author: { date: "2026-01-01T00:15:00Z" } } },
        { commit: { author: { date: "2026-01-01T14:30:00Z" } } },
      ],
    });
  });

  it("returns 401 when session is missing", async () => {
    mocks.getSessionWithToken.mockResolvedValue(null);

    const res = await GET(makeRequest());

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("returns 401 when session token is revoked", async () => {
    mocks.getSessionWithToken.mockResolvedValue({
      ...baseSession,
      session: { ...baseSession.session, error: "TokenRevoked" },
    });

    const res = await GET(makeRequest());

    expect(res.status).toBe(401);
  });

  it("returns 200 with summarized coding activity for the requested timezone", async () => {
    const res = await GET(makeRequest("?timeZone=UTC"));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.totalActivities).toBe(2);
    expect(body.hourlyCounts[0].count).toBe(1);
    expect(body.hourlyCounts[14].count).toBe(1);
  });

  it("falls back to UTC when timeZone query param is invalid", async () => {
    const res = await GET(makeRequest("?timeZone=Invalid/Zone"));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.totalActivities).toBe(2);
    expect(body.timezone).toMatch(/UTC/);
  });

  it("returns 429 when GitHub rate limit is hit on single account", async () => {
    mocks.collectAuthorCommits.mockRejectedValue(
      new GitHubRateLimitError(new Date(Date.now() + 60_000), 45)
    );

    const res = await GET(makeRequest());

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("45");
    const body = await res.json();
    expect(body.error).toBe("GITHUB_RATE_LIMITED");
  });

  it("returns 429 when all combined accounts fail due to GitHub rate limit", async () => {
    mocks.getAllAccounts.mockResolvedValue([
      { token: "t1", githubId: "gh-1", githubLogin: "acc1" },
      { token: "t2", githubId: "gh-2", githubLogin: "acc2" },
    ]);
    mocks.collectAuthorCommits.mockRejectedValue(
      new GitHubRateLimitError(new Date(Date.now() + 60_000), 30)
    );

    const res = await GET(makeRequest("?accountId=combined"));

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    const body = await res.json();
    expect(body.error).toBe("GITHUB_RATE_LIMITED");
  });

  it("returns 502 when all combined accounts fail with non-rate-limit errors", async () => {
    mocks.getAllAccounts.mockResolvedValue([
      { token: "t1", githubId: "gh-1", githubLogin: "acc1" },
    ]);
    mocks.collectAuthorCommits.mockRejectedValue(new Error("Network error"));

    const res = await GET(makeRequest("?accountId=combined"));

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "GitHub API error" });
  });
});
