import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  collectAuthorCommits: vi.fn(),
  githubGraphQL: vi.fn(),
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
  withMetricsCache: (_options: unknown, loadFresh: () => Promise<unknown>) =>
    loadFresh(),
}));

vi.mock("@/lib/github-rate-limit", () => ({
  githubRateLimitResponse: () => null,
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
        recentPrs: { nodes: [{ createdAt: now, closedAt: now, mergedAt: now }] },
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
});
