import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  getAllAccounts: vi.fn(),
  githubRequest: vi.fn(),
  withMetricsCache: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/github-accounts", () => ({
  getAllAccounts: mocks.getAllAccounts,
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/metrics-cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/metrics-cache")>();
  return {
    ...actual,
    withMetricsCache: mocks.withMetricsCache,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: null,
}));

vi.mock("@/lib/supabase-admin", () => ({
  isSupabaseAdminAvailable: false,
}));

import { GET } from "@/app/api/metrics/impact-map/route";

describe("GET /api/metrics/impact-map", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.withMetricsCache.mockImplementation(
      async (_opts: unknown, fetcher: () => Promise<unknown>) => fetcher()
    );
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.getAllAccounts.mockResolvedValue([
      { token: "tok-1", githubId: "1", githubLogin: "pratik" },
    ]);
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const res = await GET(
      new NextRequest("http://localhost/api/metrics/impact-map")
    );
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid accountId parameter", async () => {
    mocks.getServerSession.mockResolvedValue({
      accessToken: "secret-token",
      githubLogin: "pratik",
      githubId: "1",
    });
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/impact-map?accountId=org:bad"
      )
    );
    expect(res.status).toBe(400);
  });

  it("returns sanitized impact dataset and never exposes GitHub tokens", async () => {
    mocks.getServerSession.mockResolvedValue({
      accessToken: "gho_super_secret_token",
      githubLogin: "pratik",
      githubId: "1",
    });
    mocks.githubRequest.mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            user: {
              login: "pratik",
              name: "Pratik",
              avatarUrl: "https://avatars.githubusercontent.com/u/1",
              url: "https://github.com/pratik",
              contributionsCollection: {
                pullRequestContributions: {
                  nodes: [
                    {
                      occurredAt: "2026-12-10T10:00:00Z",
                      pullRequest: {
                        number: 1,
                        title: "Add feature",
                        url: "https://github.com/org/repo/pull/1",
                        state: "MERGED",
                        createdAt: "2026-12-09T10:00:00Z",
                        mergedAt: "2026-12-10T10:00:00Z",
                        repository: {
                          nameWithOwner: "org/repo",
                          url: "https://github.com/org/repo",
                          stargazerCount: 250,
                          isPrivate: false,
                          owner: { login: "org" },
                          primaryLanguage: {
                            name: "TypeScript",
                            color: "#3178c6",
                          },
                        },
                        reviews: {
                          nodes: [
                            {
                              submittedAt: "2026-12-10T09:00:00Z",
                              author: {
                                login: "alice",
                                avatarUrl:
                                  "https://avatars.githubusercontent.com/u/2",
                                url: "https://github.com/alice",
                              },
                            },
                          ],
                        },
                      },
                    },
                  ],
                },
                pullRequestReviewContributions: { nodes: [] },
                issueContributions: { nodes: [] },
                commitContributionsByRepository: [],
              },
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const res = await GET(
      new NextRequest("http://localhost/api/metrics/impact-map")
    );
    expect(res.status).toBe(200);
    const bodyText = await res.text();
    expect(bodyText).not.toContain("gho_super_secret_token");

    const json = JSON.parse(bodyText);
    expect(json.developer.login).toBe("pratik");
    expect(json.repositories["org/repo"]).toBeDefined();
    expect(json.collaborators.alice).toBeDefined();
    expect(json.events).toHaveLength(1);
  });

  it("propagates 429 when GitHub rate limits the request", async () => {
    mocks.getServerSession.mockResolvedValue({
      accessToken: "tok-1",
      githubLogin: "pratik",
      githubId: "1",
    });
    mocks.githubRequest.mockResolvedValue(
      new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
        status: 403,
        headers: {
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 120),
        },
      })
    );

    const res = await GET(
      new NextRequest("http://localhost/api/metrics/impact-map")
    );
    expect(res.status).toBe(429);
  });

  it("returns 502 when GitHub GraphQL returns an error status", async () => {
    mocks.getServerSession.mockResolvedValue({
      accessToken: "tok-1",
      githubLogin: "pratik",
      githubId: "1",
    });
    mocks.githubRequest.mockResolvedValue(
      new Response("Server error", { status: 500 })
    );

    const res = await GET(
      new NextRequest("http://localhost/api/metrics/impact-map")
    );
    expect(res.status).toBe(502);
  });
});
