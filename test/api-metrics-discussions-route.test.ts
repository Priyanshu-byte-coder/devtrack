import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, MAX_DISCUSSION_PAGES } from "@/app/api/metrics/discussions/route";
import { getServerSession } from "@/lib/server-session";
import { githubRequest } from "@/lib/github-request";
import { cacheDelete, metricsCacheKey } from "@/lib/metrics-cache";

vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: vi.fn(),
}));

function makeRequest(query = ""): NextRequest {
  const suffix = query ? `?${query}` : "";
  return new NextRequest(
    `http://localhost:3000/api/metrics/discussions${suffix}`
  );
}

function graphqlResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("GET /api/metrics/discussions", () => {
  const now = new Date("2026-12-30T12:00:00.000Z");
  const windowStartIso = new Date(
    now.getTime() - 30 * 24 * 60 * 60 * 1000
  ).toISOString();
  const justBeforeWindowIso = new Date(
    now.getTime() - 30 * 24 * 60 * 60 * 1000 - 1
  ).toISOString();
  const insideWindowIso = new Date(
    now.getTime() - 5 * 24 * 60 * 60 * 1000
  ).toISOString();

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(now);
    await cacheDelete(metricsCacheKey("user-123", "discussions", { days: 30 }));
    vi.mocked(getServerSession).mockResolvedValue({
      accessToken: "gho_test_token",
      githubId: "user-123",
      githubLogin: "octocat",
    } as never);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("enforces the 30-day window boundary on supported discussion connections", async () => {
    vi.mocked(githubRequest).mockResolvedValueOnce(
      graphqlResponse({
        data: {
          viewer: {
            repositoryDiscussions: {
              nodes: [
                { createdAt: insideWindowIso },
                { createdAt: windowStartIso },
                { createdAt: justBeforeWindowIso },
              ],
              // Ordered DESC: seeing an older node stops pagination even if hasNextPage is true.
              pageInfo: { hasNextPage: true, endCursor: "disc-1" },
            },
            repositoryDiscussionComments: {
              nodes: [
                { createdAt: windowStartIso, isAnswer: true },
                { createdAt: insideWindowIso, isAnswer: false },
                { createdAt: justBeforeWindowIso, isAnswer: true },
              ],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      })
    );

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      discussionsStarted: 2,
      acceptedAnswers: 1,
      commentsPosted: 2,
    });

    expect(githubRequest).toHaveBeenCalledOnce();
    const requestInit = vi.mocked(githubRequest).mock.calls[0]?.[1];
    const parsedBody = JSON.parse(String(requestInit?.body)) as {
      query: string;
    };
    expect(parsedBody.query).toContain("repositoryDiscussions");
    expect(parsedBody.query).toContain("repositoryDiscussionComments");
    expect(parsedBody.query).not.toContain("contributionsCollection");
  });

  it("paginates to include discussion and comment results on later pages", async () => {
    vi.mocked(githubRequest)
      .mockResolvedValueOnce(
        graphqlResponse({
          data: {
            viewer: {
              repositoryDiscussions: {
                nodes: [{ createdAt: insideWindowIso }],
                pageInfo: { hasNextPage: true, endCursor: "disc-cursor-1" },
              },
              repositoryDiscussionComments: {
                nodes: [{ createdAt: justBeforeWindowIso, isAnswer: false }],
                pageInfo: { hasNextPage: true, endCursor: "comment-cursor-1" },
              },
            },
          },
        })
      )
      .mockResolvedValueOnce(
        graphqlResponse({
          data: {
            viewer: {
              repositoryDiscussions: {
                nodes: [
                  { createdAt: windowStartIso },
                  { createdAt: justBeforeWindowIso },
                ],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
              repositoryDiscussionComments: {
                nodes: [
                  { createdAt: insideWindowIso, isAnswer: true },
                  { createdAt: insideWindowIso, isAnswer: false },
                ],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          },
        })
      );

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      discussionsStarted: 2,
      acceptedAnswers: 1,
      commentsPosted: 2,
    });
    expect(githubRequest).toHaveBeenCalledTimes(2);
  });

  it("treats an HTTP 200 GraphQL error as unavailable and does not cache zero", async () => {
    vi.mocked(githubRequest)
      .mockResolvedValueOnce(
        graphqlResponse({
          data: { viewer: { repositoryDiscussions: null } },
          errors: [{ message: "Field 'foo' doesn't exist" }],
        })
      )
      .mockResolvedValueOnce(
        graphqlResponse({
          data: {
            viewer: {
              repositoryDiscussions: {
                nodes: [{ createdAt: insideWindowIso }],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
              repositoryDiscussionComments: {
                nodes: [{ createdAt: insideWindowIso, isAnswer: true }],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          },
        })
      );

    const first = await GET(makeRequest());
    expect(first.status).toBe(502);
    expect(await first.json()).toEqual({ error: "GitHub API error" });

    // Second call must hit GitHub again rather than serving cached zeros.
    const second = await GET(makeRequest());
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({
      discussionsStarted: 1,
      acceptedAnswers: 1,
      commentsPosted: 1,
    });
    expect(githubRequest).toHaveBeenCalledTimes(2);
  });

  it("treats an incomplete scan past the page limit as unavailable", async () => {
    for (let i = 0; i < MAX_DISCUSSION_PAGES; i += 1) {
      vi.mocked(githubRequest).mockResolvedValueOnce(
        graphqlResponse({
          data: {
            viewer: {
              repositoryDiscussions: {
                nodes: [{ createdAt: insideWindowIso }],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
              repositoryDiscussionComments: {
                nodes: [{ createdAt: insideWindowIso, isAnswer: false }],
                pageInfo: { hasNextPage: true, endCursor: `cursor-${i}` },
              },
            },
          },
        })
      );
    }

    const res = await GET(makeRequest());
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "GitHub API error" });
    expect(githubRequest).toHaveBeenCalledTimes(MAX_DISCUSSION_PAGES);
  });
});
