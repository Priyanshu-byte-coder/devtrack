import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/repo-analytics/route";

const mocks = vi.hoisted(() => ({ githubRequest: vi.fn() }));

vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn().mockResolvedValue({
    accessToken: "token",
    githubId: "1",
    githubLogin: "octocat",
  }),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: vi.fn(() => false),
  metricsCacheKey: vi.fn(() => "test-cache-key"),
  withMetricsCache: vi.fn(
    async (_options: unknown, load: () => Promise<unknown>) => load()
  ),
}));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
// The route's URL validation is tested separately and resolves real DNS.
vi.mock("@/lib/ssrf-protection", () => ({
  isSafeUrl: vi.fn().mockResolvedValue(true),
}));

async function getOverview(subscribersCount?: number | null) {
  mocks.githubRequest.mockImplementation(async (url: string) => {
    if (url.endsWith("/graphql")) {
      return Response.json({
        data: { repository: { issues: { totalCount: 0 } } },
      });
    }
    if (url.endsWith("/languages")) return Response.json({});
    if (
      url.includes("/pulls?") ||
      url.includes("/contributors?") ||
      url.endsWith("/stats/commit_activity")
    ) {
      return Response.json([]);
    }
    return Response.json({
      name: "repo",
      stargazers_count: 14,
      watchers_count: 14,
      subscribers_count: subscribersCount,
      open_issues_count: 0,
    });
  });

  const res = await GET(
    new NextRequest(
      "http://localhost/api/metrics/repo-analytics?repo=octocat/repo"
    )
  );
  expect(res.status).toBe(200);
  return (await res.json()).overview;
}

describe("GET /api/metrics/repo-analytics - overview.watchers", () => {
  beforeEach(() => {
    mocks.githubRequest.mockReset();
  });

  it("preserves zero subscribers even when the repository has stars", async () => {
    expect(await getOverview(0)).toMatchObject({ stars: 14, watchers: 0 });
  });

  it("reports a positive subscriber count independently of stars", async () => {
    expect(await getOverview(1)).toMatchObject({ stars: 14, watchers: 1 });
  });

  it.each([undefined, null])(
    "defaults to zero without substituting stars when subscribers_count is %s",
    async (subscribersCount) => {
      expect(await getOverview(subscribersCount)).toMatchObject({
        stars: 14,
        watchers: 0,
      });
    }
  );
});
