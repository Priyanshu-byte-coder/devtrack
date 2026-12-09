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

type Issue = {
  closed_by: { login: string } | null;
  assignee: { login: string } | null;
};

function issue(closedBy: string, assignee: string): Issue {
  return {
    closed_by: { login: closedBy },
    assignee: { login: assignee },
  };
}

function searchResponse(total_count: number, items: Issue[] = []) {
  return Response.json({ total_count, items });
}

async function score() {
  const response = await GET(
    new NextRequest("http://localhost/api/metrics/devtrack-badges")
  );
  expect(response.status).toBe(200);
  return response.json();
}

describe("community engagement closed issue attribution", () => {
  let closedIssueResponse: (url: string) => Response;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-05T06:00:00.000Z"));

    mockGetServerSession.mockResolvedValue({
      accessToken: "test-token",
      githubLogin: "test-user",
      githubId: "user-123",
    });
    closedIssueResponse = () => searchResponse(0);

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
      if (url.includes("state:closed")) return closedIssueResponse(url);
      return searchResponse(0);
    });
  });

  afterEach(() => vi.useRealTimers());

  it("counts issues the user closed regardless of assignee", async () => {
    closedIssueResponse = () =>
      searchResponse(2, [
        issue("test-user", "someone-else"),
        issue("someone-else", "test-user"),
      ]);

    const data = await score();
    const closedIssuesCall = mockGithubRequest.mock.calls.find(([url]) =>
      String(url).includes("state:closed")
    );

    expect(data.breakdown.issuesClosed).toEqual({ count: 1, points: 3 });
    expect(closedIssuesCall?.[0]).toContain("closed:>=2026-11-05");
    expect(closedIssuesCall?.[0]).toContain("per_page=100");
    expect(closedIssuesCall?.[0]).not.toContain("assignee:");
  });

  it("counts matching users across search result pages", async () => {
    closedIssueResponse = (url) => {
      if (url.includes("page=2")) {
        return searchResponse(101, [issue("test-user", "someone-else")]);
      }
      return searchResponse(
        101,
        Array.from({ length: 100 }, (_, index) =>
          index === 0
            ? issue("test-user", "someone-else")
            : issue("someone-else", "test-user")
        )
      );
    };

    const data = await score();
    const closedIssueCalls = mockGithubRequest.mock.calls.filter(([url]) =>
      String(url).includes("state:closed")
    );

    expect(data.breakdown.issuesClosed).toEqual({ count: 2, points: 6 });
    expect(closedIssueCalls).toHaveLength(2);
    expect(closedIssueCalls[1][0]).toContain("page=2");
  });

  it("does not return a partial closure count when a later page fails", async () => {
    closedIssueResponse = (url) => {
      if (url.includes("page=2")) {
        return new Response("unavailable", { status: 502 });
      }
      return searchResponse(101, [issue("test-user", "someone-else")]);
    };

    const data = await score();

    expect(data.breakdown.issuesClosed).toEqual({ count: 0, points: 0 });
  });
});
