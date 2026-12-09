// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockGithubRequest, mockGetServerSession } = vi.hoisted(() => ({
  mockGithubRequest: vi.fn(),
  mockGetServerSession: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({ githubRequest: mockGithubRequest }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: mockGetServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: () => true,
  metricsCacheKey: () => "test-community-engagement",
  withMetricsCache: (_options: unknown, callback: () => unknown) => callback(),
  METRICS_CACHE_TTL_SECONDS: { contributions: 300 },
}));

import { GET } from "@/app/api/metrics/devtrack-badges/route";

async function score() {
  const response = await GET(
    new NextRequest("http://localhost/api/metrics/devtrack-badges")
  );
  expect(response.status).toBe(200);
  return response.json();
}

describe("community engagement assigned issue closures", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-05T06:00:00.000Z"));

    mockGetServerSession.mockResolvedValue({
      accessToken: "test-token",
      githubLogin: "test-user",
      githubId: "user-123",
    });

    mockGithubRequest.mockImplementation(async (url: string) => {
      if (url === "https://api.github.com/graphql") {
        return Response.json({
          data: {
            viewer: {
              contributionsCollection: {
                totalDiscussionContributions: 0,
                totalDiscussionCommentContributions: 0,
                totalPullRequestReviewContributions: 0,
              },
            },
          },
        });
      }
      const total_count = url.includes("assignee:test-user") ? 2 : 0;
      return Response.json({ total_count });
    });
  });

  afterEach(() => vi.useRealTimers());

  it("labels the assignee-based count accurately and keeps it bounded", async () => {
    const data = await score();
    const issueSearchCalls = mockGithubRequest.mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.includes("/search/issues"));
    const closedIssueCall = issueSearchCalls.find((url) =>
      url.includes("state:closed")
    );

    expect(data.breakdown.issuesClosed).toEqual({
      count: 2,
      points: 6,
      label: "Assigned issues closed",
    });
    expect(closedIssueCall).toContain("assignee:test-user");
    expect(closedIssueCall).toContain("closed:>=2026-11-05");
    expect(closedIssueCall).toContain("per_page=1");
    expect(issueSearchCalls).toHaveLength(4);
    expect(issueSearchCalls.some((url) => url.includes("page=2"))).toBe(false);
  });

  it("reports zero assigned issue closures when the search fails", async () => {
    mockGithubRequest.mockImplementation(async (url: string) => {
      if (url === "https://api.github.com/graphql") {
        return Response.json({
          data: { viewer: { contributionsCollection: {} } },
        });
      }
      if (url.includes("assignee:test-user")) {
        return new Response("unavailable", { status: 502 });
      }
      return Response.json({ total_count: 0 });
    });

    const data = await score();

    expect(data.breakdown.issuesClosed).toEqual({
      count: 0,
      points: 0,
      label: "Assigned issues closed",
    });
  });
});
