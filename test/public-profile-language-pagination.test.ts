import { afterEach, describe, expect, it, vi } from "vitest";

const githubRequestMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/github-request", () => ({
  githubRequest: githubRequestMock,
}));

import { fetchProfileStatsGraphql } from "@/lib/public-profile-data";

function response(data: unknown) {
  return {
    ok: true,
    json: async () => ({ data }),
  };
}

function baseUser(repositories: {
  nodes: Array<{ primaryLanguage: { name: string } | null } | null>;
  pageInfo?: { endCursor: string | null; hasNextPage: boolean };
}) {
  return {
    hasSponsorsListing: false,
    pullRequests: { totalCount: 0 },
    repositories,
    year: { contributionCalendar: { weeks: [] } },
    recent: { commitContributionsByRepository: [] },
  };
}

afterEach(() => vi.clearAllMocks());

describe("public profile language pagination", () => {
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
});
