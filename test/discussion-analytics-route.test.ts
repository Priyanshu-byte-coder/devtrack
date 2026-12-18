import "./setup";
import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/metrics/discussions/route";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/lib/github-request", () => ({ githubRequest: request }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: async () => ({ accessToken: "token", githubId: "123" }),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: () => false,
  metricsCacheKey: () => "key",
  METRICS_CACHE_TTL_SECONDS: { discussions: 60 },
  withMetricsCache: (_options: unknown, callback: () => unknown) => callback(),
}));

const endpoint = new NextRequest("http://localhost/api/metrics/discussions");
const page = (nodes: unknown[], endCursor: string | null = null) => ({
  nodes,
  pageInfo: { hasNextPage: endCursor !== null, endCursor },
});
const viewer = (connections: unknown) =>
  Response.json({ data: { viewer: connections } });

beforeEach(() => {
  vi.restoreAllMocks();
  request.mockReset();
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-18T12:00:00Z"));
});

it("counts the inclusive window and follows unordered comment pages", async () => {
  request
    .mockResolvedValueOnce(
      viewer({
        discussions: page(
          [
            { createdAt: "2026-11-18T12:00:00Z" },
            { createdAt: "2026-11-18T11:59:59Z" },
          ],
          "unused-discussion-cursor"
        ),
        comments: page(
          [{ createdAt: "2026-11-01T12:00:00Z", isAnswer: true }],
          "comment-cursor"
        ),
      })
    )
    .mockResolvedValueOnce(
      viewer({
        comments: page([
          { createdAt: "2026-12-18T12:00:00Z", isAnswer: true },
          { createdAt: "2026-12-17T12:00:00Z", isAnswer: false },
        ]),
      })
    );

  const response = await GET(endpoint);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    discussionsStarted: 1,
    acceptedAnswers: 1,
    commentsPosted: 2,
  });
  expect(request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(request.mock.calls[1][1].body).variables).toEqual({
    discussionsAfter: null,
    commentsAfter: "comment-cursor",
    readDiscussions: false,
    readComments: true,
  });
});

it("fails a GraphQL error rather than fabricating empty totals", async () => {
  request.mockResolvedValueOnce(
    Response.json({
      data: { viewer: { discussions: page([]), comments: page([]) } },
      errors: [{ message: "GraphQL query rejected" }],
    })
  );
  expect((await GET(endpoint)).status).toBe(502);
});

it("fails rather than counting a repeated page and caching partial totals", async () => {
  request
    .mockResolvedValueOnce(
      viewer({ discussions: page([]), comments: page([], "same") })
    )
    .mockResolvedValueOnce(viewer({ comments: page([], "same") }));
  expect((await GET(endpoint)).status).toBe(502);
  expect(request).toHaveBeenCalledTimes(2);
});
