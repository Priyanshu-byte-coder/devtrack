import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/repo-analytics/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  withMetricsCache: vi.fn(),
  githubRequest: vi.fn(),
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
  computeHealthScore: vi.fn(() => ({ score: 90, grade: "A", signals: {} })),
}));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
// isSafeUrl resolves api.github.com over real DNS; its own tests cover it.
vi.mock("@/lib/ssrf-protection", () => ({
  isSafeUrl: vi.fn().mockResolvedValue(true),
}));

function json(body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status: 200, headers });
}

function mockGitHub(pullsResponse: Response) {
  mocks.githubRequest.mockImplementation(async (url: string) => {
    if (url.endsWith("/graphql"))
      return json({ data: { repository: { issues: { totalCount: 2 } } } });
    if (url.includes("/pulls")) return pullsResponse;
    if (url.includes("/contributors")) return json([]);
    if (url.includes("/languages")) return json({});
    if (url.includes("/stats/commit_activity")) return json([]);
    return json({ name: "repo", open_issues_count: 0 });
  });
}

async function getPrTotal() {
  const res = await GET(
    new NextRequest("http://localhost/api/metrics/repo-analytics?repo=octocat/empty")
  );
  const body = await res.json();
  return body.prActivity.total;
}

describe("GET /api/metrics/repo-analytics - prActivity.total", () => {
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

  it("returns 0 when the repo has no pull requests (empty list, no Link header)", async () => {
    mockGitHub(json([]));
    expect(await getPrTotal()).toBe(0);
  });

  it("returns 1 when there is exactly one pull request and no Link header", async () => {
    mockGitHub(json([{ number: 1 }]));
    expect(await getPrTotal()).toBe(1);
  });

  it("uses the last page number from the Link header when paginated", async () => {
    mockGitHub(
      json([{ number: 1 }], {
        link: '<https://api.github.com/repositories/1/pulls?state=all&per_page=1&page=42>; rel="last"',
      })
    );
    expect(await getPrTotal()).toBe(42);
  });

  it("returns 0 when the pulls request fails", async () => {
    mockGitHub(new Response("nope", { status: 500 }));
    expect(await getPrTotal()).toBe(0);
  });
  it("uses the issue-only count instead of the repository count", async () => {
    mockGitHub(json([]));
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/repo-analytics?repo=octocat/empty"
      )
    );
    const body = await res.json();
    expect(body.overview.openIssues).toBe(2);
    expect(mocks.githubRequest).toHaveBeenCalledWith(
      "https://api.github.com/graphql",
      expect.objectContaining({
        body: expect.stringContaining("issues(states: OPEN)"),
      })
    );
  });

  it("keeps health available when the issue count cannot be fetched", async () => {
    mockGitHub(json([]));
    const original = mocks.githubRequest.getMockImplementation()!;
    mocks.githubRequest.mockImplementation(async (url: string) =>
      url.endsWith("/graphql")
        ? new Response("unavailable", { status: 500 })
        : original(url)
    );
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/repo-analytics?repo=octocat/empty"
      )
    );
    const body = await res.json();
    expect(body.overview.openIssues).toBeNull();
    expect(body.health).toEqual({ score: 90, grade: "A", signals: {} });
  });
});
