import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/repo-analytics/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  withMetricsCache: vi.fn(),
  githubRequest: vi.fn(),
  computeHealthScore: vi.fn(() => ({ score: 0, grade: "red", signals: {} })),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: vi.fn(() => false),
  metricsCacheKey: vi.fn(() => "test-cache-key"),
  withMetricsCache: mocks.withMetricsCache,
}));
vi.mock("@/lib/repo-health", () => ({
  computeHealthScore: mocks.computeHealthScore,
}));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/ssrf-protection", () => ({
  isSafeUrl: vi.fn().mockResolvedValue(true),
}));

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200 });
}

describe("GET /api/metrics/repo-analytics - health signals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      accessToken: "gh-token",
      githubLogin: "alice",
      githubId: "12345",
    });
    mocks.withMetricsCache.mockImplementation(
      async (_opts: unknown, fn: () => Promise<unknown>) => fn()
    );
  });

  it("does not fabricate unmeasured signals for a dead repo", async () => {
    const pushedAt = new Date(Date.now() - 400 * 86_400_000).toISOString();
    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url.includes("/pulls")) return json([]);
      if (url.includes("/contributors")) return json([]);
      if (url.includes("/languages")) return json({});
      if (url.includes("/stats/commit_activity")) return json([]);
      return json({ name: "repo", open_issues_count: 0, pushed_at: pushedAt });
    });

    await GET(
      new NextRequest(
        "http://localhost/api/metrics/repo-analytics?repo=octocat/dead"
      )
    );

    expect(mocks.computeHealthScore).toHaveBeenCalledWith(
      "repo",
      expect.objectContaining({
        prMergeRate: null,
        avgPrOpenTimeHours: null,
        contributorCount: null,
        documentationScore: null,
        daysSinceLastCommit: 400,
      })
    );
  });
});
