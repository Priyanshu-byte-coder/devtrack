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

function reviewContributions(count: number) {
  return {
    data: {
      viewer: {
        contributionsCollection: { totalPullRequestReviewContributions: count },
      },
    },
  };
}

async function score() {
  const response = await GET(
    new NextRequest("http://localhost/api/metrics/devtrack-badges")
  );
  expect(response.status).toBe(200);
  return response.json();
}

describe("Community engagement review activity", () => {
  let reviewBody: unknown;
  let reviewStatus: number;
  let reviewError: Error | null;
  let discussionStatus: number;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-05T06:00:00.000Z"));
    mockGetServerSession.mockResolvedValue({
      accessToken: "test-token",
      githubLogin: "test-user",
      githubId: "user-123",
    });
    reviewBody = reviewContributions(3);
    reviewStatus = 200;
    reviewError = null;
    discussionStatus = 200;
    mockGithubRequest.mockImplementation(
      async (url: string, init?: RequestInit) => {
        if (url === "https://api.github.com/graphql") {
          const { query } = JSON.parse(String(init?.body));
          if (query.includes("totalPullRequestReviewContributions")) {
            if (reviewError) throw reviewError;
            return Response.json(reviewBody, { status: reviewStatus });
          }
          return Response.json(
            {
              data: {
                viewer: {
                  contributionsCollection: {
                    totalDiscussionContributions: 1,
                    totalDiscussionCommentContributions: 2,
                  },
                },
              },
            },
            { status: discussionStatus }
          );
        }
        // The old query counts eight PRs, even if their reviews are all old.
        return Response.json({
          total_count: url.includes("reviewed-by:") ? 8 : 2,
          ...(url.includes("state:closed")
            ? {
                items: [
                  { closed_by: { login: "test-user" } },
                  { closed_by: { login: "test-user" } },
                ],
              }
            : {}),
        });
      }
    );
  });

  afterEach(() => vi.useRealTimers());

  it("excludes old reviews on PRs that were recently updated", async () => {
    reviewBody = reviewContributions(0);
    const data = await score();
    expect(data.breakdown.reviews).toEqual({ count: 0, points: 0 });
    expect(
      mockGithubRequest.mock.calls.some(([url]) => url.includes("reviewed-by:"))
    ).toBe(false);
  });

  it("counts reviews submitted within the scoring period", async () => {
    const data = await score();
    expect(data.breakdown.reviews).toEqual({ count: 3, points: 9 });
    expect(data.breakdown.discussions).toEqual({ count: 3, points: 6 });
    expect(data.total).toBe(45);
    expect(data.label).toBe("Contributor");
  });

  it("requests review contributions with the exact 30-day bounds and viewer token", async () => {
    await score();
    const call = mockGithubRequest.mock.calls.find(([, init]) =>
      String(init?.body).includes("totalPullRequestReviewContributions")
    );
    expect(call).toBeDefined();
    const [url, init] = call!;
    expect(url).toBe("https://api.github.com/graphql");
    expect(init).toMatchObject({
      method: "POST",
      headers: { Authorization: "Bearer test-token" },
      cache: "no-store",
    });
    const body = JSON.parse(String(init.body));
    expect(body.query).toContain(
      "contributionsCollection(from: $from, to: $to)"
    );
    expect(body.variables).toEqual({
      from: "2026-11-05T06:00:00.000Z",
      to: "2026-12-05T06:00:00.000Z",
    });
  });

  it("caps review points at 30 without truncating the activity count", async () => {
    reviewBody = reviewContributions(25);
    const data = await score();
    expect(data.breakdown.reviews).toEqual({ count: 25, points: 30 });
  });

  it("still counts recent reviews when the discussion query fails", async () => {
    discussionStatus = 400;
    const data = await score();
    expect(data.breakdown.reviews).toEqual({ count: 3, points: 9 });
    expect(data.breakdown.discussions).toEqual({ count: 0, points: 0 });
    expect(data.total).toBe(39);
  });

  it.each([
    { name: "missing data", body: {} },
    { name: "missing viewer", body: { data: { viewer: null } } },
    {
      name: "missing collection",
      body: { data: { viewer: { contributionsCollection: null } } },
    },
    {
      name: "GraphQL errors with partial data",
      body: { ...reviewContributions(3), errors: [{ message: "unavailable" }] },
    },
  ])(
    "keeps other score components when reviews have $name",
    async ({ body }) => {
      reviewBody = body;
      const data = await score();
      expect(data.breakdown.reviews).toEqual({ count: 0, points: 0 });
      expect(data.breakdown.discussions).toEqual({ count: 3, points: 6 });
      expect(data.total).toBe(36);
    }
  );

  it("keeps other score components when the review request fails", async () => {
    reviewStatus = 502;
    const data = await score();
    expect(data.breakdown.reviews).toEqual({ count: 0, points: 0 });
    expect(data.total).toBe(36);
  });

  it("keeps other score components when the review request throws", async () => {
    reviewError = new Error("network unavailable");
    const data = await score();
    expect(data.breakdown.reviews).toEqual({ count: 0, points: 0 });
    expect(data.total).toBe(36);
  });
});
