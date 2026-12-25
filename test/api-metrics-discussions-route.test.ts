import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/discussions/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/ssrf-protection", () => ({
  isSafeUrl: vi.fn().mockResolvedValue(true),
}));

const NOW = new Date("2026-06-15T12:00:00.000Z");
const WINDOW_DAYS = 30;
const FROM_MS = NOW.getTime() - WINDOW_DAYS * 24 * 60 * 60 * 1000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeRequest(query = "") {
  const suffix = query ? `?${query}` : "";
  return new NextRequest(`http://localhost/api/metrics/discussions${suffix}`);
}

describe("GET /api/metrics/discussions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("queries supported GitHub connections and filters accurately at the 30-day boundary", async () => {
    mocks.getServerSession.mockResolvedValue({
      accessToken: "valid-token",
      githubLogin: "alice",
      githubId: "disc-user-boundary",
    });

    const exactFromIso = new Date(FROM_MS).toISOString();
    const beforeFromIso = new Date(FROM_MS - 1).toISOString();
    const insideIso = new Date(
      NOW.getTime() - 2 * 60 * 60 * 1000
    ).toISOString();
    const exactToIso = NOW.toISOString();
    const afterToIso = new Date(NOW.getTime() + 1000).toISOString();

    mocks.githubRequest.mockResolvedValueOnce(
      json({
        data: {
          viewer: {
            repositoryDiscussions: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [
                { createdAt: afterToIso },
                { createdAt: exactToIso },
                { createdAt: insideIso },
                { createdAt: exactFromIso },
                { createdAt: beforeFromIso },
              ],
            },
            repositoryDiscussionComments: {
              pageInfo: { hasPreviousPage: false, startCursor: null },
              nodes: [
                { createdAt: beforeFromIso, isAnswer: true },
                { createdAt: exactFromIso, isAnswer: true },
                { createdAt: insideIso, isAnswer: false },
                { createdAt: exactToIso, isAnswer: true },
                { createdAt: afterToIso, isAnswer: true },
              ],
            },
          },
        },
      })
    );

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      discussionsStarted: 3,
      acceptedAnswers: 2,
      commentsPosted: 3,
    });

    const requestBody = JSON.parse(
      String(mocks.githubRequest.mock.calls[0][1].body)
    ) as { query: string };
    expect(requestBody.query).toContain("repositoryDiscussions");
    expect(requestBody.query).toContain("repositoryDiscussionComments");
    expect(requestBody.query).not.toContain("contributionsCollection");
  });

  it("paginates through later pages of discussions and discussion comments", async () => {
    mocks.getServerSession.mockResolvedValue({
      accessToken: "valid-token",
      githubLogin: "alice",
      githubId: "disc-user-pagination",
    });

    const d1 = new Date(NOW.getTime() - 1 * 86_400_000).toISOString();
    const d2 = new Date(NOW.getTime() - 5 * 86_400_000).toISOString();
    const d3 = new Date(NOW.getTime() - 29 * 86_400_000).toISOString();
    const dOld = new Date(NOW.getTime() - 40 * 86_400_000).toISOString();

    mocks.githubRequest.mockImplementation(
      async (_url: string, init: RequestInit) => {
        const parsed = JSON.parse(String(init.body)) as {
          query: string;
          variables?: { after?: string; before?: string };
        };

        if (parsed.query.includes("query DiscussionsMetricsInitial")) {
          return json({
            data: {
              viewer: {
                repositoryDiscussions: {
                  pageInfo: { hasNextPage: true, endCursor: "disc-cursor-1" },
                  nodes: [{ createdAt: d1 }],
                },
                repositoryDiscussionComments: {
                  pageInfo: {
                    hasPreviousPage: true,
                    startCursor: "comment-cursor-1",
                  },
                  nodes: [
                    { createdAt: d2, isAnswer: false },
                    { createdAt: d1, isAnswer: true },
                  ],
                },
              },
            },
          });
        }

        if (
          parsed.query.includes("query DiscussionsMetricsPage") &&
          parsed.variables?.after === "disc-cursor-1"
        ) {
          return json({
            data: {
              viewer: {
                repositoryDiscussions: {
                  pageInfo: { hasNextPage: true, endCursor: "disc-cursor-2" },
                  nodes: [{ createdAt: d3 }, { createdAt: dOld }],
                },
              },
            },
          });
        }

        if (
          parsed.query.includes("query DiscussionCommentsMetricsPage") &&
          parsed.variables?.before === "comment-cursor-1"
        ) {
          return json({
            data: {
              viewer: {
                repositoryDiscussionComments: {
                  pageInfo: {
                    hasPreviousPage: false,
                    startCursor: null,
                  },
                  nodes: [
                    { createdAt: dOld, isAnswer: true },
                    { createdAt: d3, isAnswer: true },
                    { createdAt: d2, isAnswer: false },
                  ],
                },
              },
            },
          });
        }

        throw new Error(`Unexpected GraphQL query: ${parsed.query}`);
      }
    );

    const res = await GET(makeRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      discussionsStarted: 2,
      acceptedAnswers: 2,
      commentsPosted: 4,
    });
    // Initial query + 1 discussions follow-up page (stopped at dOld) + 1 comment follow-up page
    expect(mocks.githubRequest).toHaveBeenCalledTimes(3);
  });

  it("treats HTTP 200 GraphQL errors as unavailable and does not cache fake zeros", async () => {
    mocks.getServerSession.mockResolvedValue({
      accessToken: "valid-token",
      githubLogin: "alice",
      githubId: "disc-user-graphql-error",
    });

    const recentIso = new Date(NOW.getTime() - 86_400_000).toISOString();

    mocks.githubRequest
      .mockResolvedValueOnce(
        json({
          errors: [
            {
              message:
                "Field 'totalDiscussionContributions' doesn't exist on type 'ContributionsCollection'",
            },
          ],
          data: { viewer: null },
        })
      )
      .mockResolvedValueOnce(
        json({
          data: {
            viewer: {
              repositoryDiscussions: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [{ createdAt: recentIso }],
              },
              repositoryDiscussionComments: {
                pageInfo: { hasPreviousPage: false, startCursor: null },
                nodes: [{ createdAt: recentIso, isAnswer: true }],
              },
            },
          },
        })
      );

    const firstRes = await GET(makeRequest());
    expect(firstRes.status).toBe(502);
    expect(await firstRes.json()).toEqual({ error: "GitHub API error" });

    // Without bypassing cache, the next request must retry upstream instead of serving cached zeros.
    const secondRes = await GET(makeRequest());
    expect(secondRes.status).toBe(200);
    expect(await secondRes.json()).toEqual({
      discussionsStarted: 1,
      acceptedAnswers: 1,
      commentsPosted: 1,
    });
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
  });

  it("treats HTTP 200 GraphQL errors on a follow-up page as unavailable", async () => {
    mocks.getServerSession.mockResolvedValue({
      accessToken: "valid-token",
      githubLogin: "alice",
      githubId: "disc-user-page2-error",
    });

    const recentIso = new Date(NOW.getTime() - 86_400_000).toISOString();

    mocks.githubRequest
      .mockResolvedValueOnce(
        json({
          data: {
            viewer: {
              repositoryDiscussions: {
                pageInfo: { hasNextPage: true, endCursor: "disc-cursor-1" },
                nodes: [{ createdAt: recentIso }],
              },
              repositoryDiscussionComments: {
                pageInfo: { hasPreviousPage: false, startCursor: null },
                nodes: [],
              },
            },
          },
        })
      )
      .mockResolvedValueOnce(
        json({
          errors: [
            { message: "Something went wrong while executing your query." },
          ],
        })
      );

    const res = await GET(makeRequest());
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "GitHub API error" });
  });

  it("treats incomplete pagination scans as unavailable instead of returning partial or zero counts", async () => {
    mocks.getServerSession.mockResolvedValue({
      accessToken: "valid-token",
      githubLogin: "alice",
      githubId: "disc-user-incomplete-cursor",
    });

    const recentIso = new Date(NOW.getTime() - 86_400_000).toISOString();

    // Missing cursor while hasPreviousPage is true
    mocks.githubRequest.mockResolvedValueOnce(
      json({
        data: {
          viewer: {
            repositoryDiscussions: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [],
            },
            repositoryDiscussionComments: {
              pageInfo: { hasPreviousPage: true, startCursor: null },
              nodes: [{ createdAt: recentIso, isAnswer: false }],
            },
          },
        },
      })
    );

    const missingCursorRes = await GET(makeRequest());
    expect(missingCursorRes.status).toBe(502);

    // Exceeds scan page cap while still inside window
    mocks.getServerSession.mockResolvedValue({
      accessToken: "valid-token",
      githubLogin: "alice",
      githubId: "disc-user-incomplete-cap",
    });

    let pageCounter = 0;
    mocks.githubRequest.mockImplementation(
      async (_url: string, init: RequestInit) => {
        const parsed = JSON.parse(String(init.body)) as { query: string };
        pageCounter += 1;

        if (parsed.query.includes("query DiscussionsMetricsInitial")) {
          return json({
            data: {
              viewer: {
                repositoryDiscussions: {
                  pageInfo: {
                    hasNextPage: true,
                    endCursor: `c-${pageCounter}`,
                  },
                  nodes: [{ createdAt: recentIso }],
                },
                repositoryDiscussionComments: {
                  pageInfo: { hasPreviousPage: false, startCursor: null },
                  nodes: [],
                },
              },
            },
          });
        }

        return json({
          data: {
            viewer: {
              repositoryDiscussions: {
                pageInfo: {
                  hasNextPage: true,
                  endCursor: `c-${pageCounter}`,
                },
                nodes: [{ createdAt: recentIso }],
              },
            },
          },
        });
      }
    );

    const capExceededRes = await GET(makeRequest());
    expect(capExceededRes.status).toBe(502);
  });
});
