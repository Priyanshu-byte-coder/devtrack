import { afterEach, describe, expect, it, vi } from "vitest";

const githubRequestMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/github-request", () => ({
  githubRequest: githubRequestMock,
}));

import {
  fetchProfileStatsGraphql,
  fetchPublicPullRequests,
} from "@/lib/public-profile-data";

function response(data: unknown) {
  return {
    ok: true,
    json: async () => ({
      data: { publicPrs: { issueCount: 0 }, ...(data as object) },
    }),
  };
}

function baseUser(repositories: {
  nodes: Array<{ primaryLanguage: { name: string } | null } | null>;
  pageInfo?: { endCursor: string | null; hasNextPage: boolean };
}) {
  return {
    hasSponsorsListing: false,
    repositories,
    year: { contributionCalendar: { weeks: [] } },
    recent: { commitContributionsByRepository: [] },
  };
}

afterEach(() => vi.clearAllMocks());

describe("public profile PR count", () => {
  it("rejects a partial GraphQL response instead of caching zero", async () => {
    githubRequestMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: { user: baseUser({ nodes: [] }), publicPrs: null },
        errors: [{ message: "Search unavailable", path: ["publicPrs"] }],
      }),
    });
    await expect(fetchProfileStatsGraphql("alice", "token")).rejects.toThrow(
      "Public profile PR count unavailable"
    );
  });
  it("preserves a verified count", async () => {
    githubRequestMock.mockResolvedValueOnce(
      response({
        user: baseUser({ nodes: [] }),
        publicPrs: { issueCount: 17 },
      })
    );
    expect(
      (await fetchProfileStatsGraphql("alice", "token"))?.pullRequests
    ).toBe(17);
  });
});
describe("public profile PR count", () => {
  it("rejects a partial GraphQL count", async () => {
    githubRequestMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: { user: baseUser({ nodes: [] }), publicPrs: null },
        errors: [{ message: "Search unavailable", path: ["publicPrs"] }],
      }),
    });
    await expect(fetchProfileStatsGraphql("alice", "token")).rejects.toThrow(
      "Public profile PR count unavailable"
    );
  });
  it("preserves a verified count", async () => {
    githubRequestMock.mockResolvedValueOnce(
      response({ user: baseUser({ nodes: [] }), publicPrs: { issueCount: 17 } })
    );
    expect(
      (await fetchProfileStatsGraphql("alice", "token"))?.pullRequests
    ).toBe(17);
  });
});
describe("public profile language pagination", () => {
  it("counts public PRs through Search even when a server token is available", async () => {
    githubRequestMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ total_count: 17 }),
    });

    await expect(
      fetchPublicPullRequests("alice", "server-token")
    ).resolves.toBe(17);

    const [url, options] = githubRequestMock.mock.calls[0];
    expect(new URL(url).searchParams.get("q")).toBe(
      "type:pr author:alice is:public"
    );
    expect(options.headers.Authorization).toBe("Bearer server-token");
  });

  it("includes languages from repositories beyond the first 100", async () => {
    const firstPage = Array.from({ length: 100 }, () => ({
      primaryLanguage: { name: "TypeScript" },
    }));
    githubRequestMock
      .mockResolvedValueOnce(
        response({
          user: baseUser({
            nodes: firstPage,
            pageInfo: { endCursor: "cursor-100", hasNextPage: true },
          }),
        })
      )
      .mockResolvedValueOnce(
        response({
          user: {
            repositories: {
              nodes: [{ primaryLanguage: { name: "Rust" } }],
              pageInfo: { endCursor: null, hasNextPage: false },
            },
          },
        })
      );

    const stats = await fetchProfileStatsGraphql("alice", "token");

    expect(stats?.topLanguages).toEqual([
      { name: "TypeScript", count: 100, percentage: 99 },
      { name: "Rust", count: 1, percentage: 1 },
    ]);
    expect(githubRequestMock).toHaveBeenCalledTimes(2);
    const nextRequest = JSON.parse(githubRequestMock.mock.calls[1][1].body);
    expect(nextRequest.variables).toEqual({
      login: "alice",
      after: "cursor-100",
    });
  });

  it("does not send an unnecessary page request when the first page is complete", async () => {
    githubRequestMock.mockResolvedValueOnce(
      response({
        user: baseUser({
          nodes: [{ primaryLanguage: { name: "Go" } }],
          pageInfo: { endCursor: "cursor-1", hasNextPage: false },
        }),
      })
    );

    await fetchProfileStatsGraphql("alice", "token");

    expect(githubRequestMock).toHaveBeenCalledTimes(1);
  });

  it("caps additional language requests at five pages", async () => {
    githubRequestMock.mockResolvedValueOnce(
      response({
        user: baseUser({
          nodes: Array.from({ length: 100 }, () => ({
            primaryLanguage: { name: "TypeScript" },
          })),
          pageInfo: { endCursor: "cursor-100", hasNextPage: true },
        }),
      })
    );

    for (let page = 1; page <= 5; page++) {
      githubRequestMock.mockResolvedValueOnce(
        response({
          user: {
            repositories: {
              nodes: Array.from({ length: 100 }, () => ({
                primaryLanguage: { name: "Rust" },
              })),
              pageInfo: {
                endCursor: `cursor-${page * 100 + 100}`,
                hasNextPage: true,
              },
            },
          },
        })
      );
    }

    const stats = await fetchProfileStatsGraphql("alice", "token");

    expect(githubRequestMock).toHaveBeenCalledTimes(6);
    expect(stats?.topLanguages).toEqual([
      { name: "Rust", count: 500, percentage: 83.3 },
      { name: "TypeScript", count: 100, percentage: 16.7 },
    ]);
  });

  it("keeps languages from successful pages when a later page fails", async () => {
    githubRequestMock
      .mockResolvedValueOnce(
        response({
          user: baseUser({
            nodes: Array.from({ length: 100 }, () => ({
              primaryLanguage: { name: "TypeScript" },
            })),
            pageInfo: { endCursor: "cursor-100", hasNextPage: true },
          }),
        })
      )
      .mockResolvedValueOnce(
        response({
          user: {
            repositories: {
              nodes: [{ primaryLanguage: { name: "Rust" } }],
              pageInfo: { endCursor: "cursor-101", hasNextPage: true },
            },
          },
        })
      )
      .mockResolvedValueOnce({ ok: false, status: 503 });

    const stats = await fetchProfileStatsGraphql("alice", "token");

    expect(githubRequestMock).toHaveBeenCalledTimes(3);
    expect(stats?.topLanguages).toEqual([
      { name: "TypeScript", count: 100, percentage: 99 },
      { name: "Rust", count: 1, percentage: 1 },
    ]);
  });

  it("keeps languages from successful pages when a later request throws", async () => {
    githubRequestMock
      .mockResolvedValueOnce(
        response({
          user: baseUser({
            nodes: [{ primaryLanguage: { name: "Go" } }],
            pageInfo: { endCursor: "cursor-1", hasNextPage: true },
          }),
        })
      )
      .mockRejectedValueOnce(new Error("GitHub is unavailable"));

    const stats = await fetchProfileStatsGraphql("alice", "token");

    expect(githubRequestMock).toHaveBeenCalledTimes(2);
    expect(stats?.topLanguages).toEqual([
      { name: "Go", count: 1, percentage: 100 },
    ]);
  });
});
