import { afterEach, describe, expect, it, vi } from "vitest";

const githubRequestMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/github-request", () => ({
  githubRequest: githubRequestMock,
}));

import {
  fetchProfileStatsGraphql,
  fetchPublicTopLanguages,
  fetchPublicPullRequests,
} from "@/lib/public-profile-data";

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
    repositories,
    year: { contributionCalendar: { weeks: [] } },
    recent: { commitContributionsByRepository: [] },
  };
}

afterEach(() => githubRequestMock.mockReset());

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

describe("REST public profile language pagination", () => {
  const nextPageHeader = (page: number) =>
    `<https://api.github.com/users/alice/repos?sort=pushed&per_page=100&page=${page}>; rel="next"`;

  function restPage(
    languages: Array<string | null>,
    link?: string,
    remaining?: string
  ) {
    return Response.json(
      languages.map((language) => ({ language })),
      {
        headers: {
          ...(link ? { Link: link } : {}),
          ...(remaining ? { "X-RateLimit-Remaining": remaining } : {}),
        },
      }
    );
  }

  it("includes all pages and matches GraphQL for the reported 80 repositories", async () => {
    const rust = Array<string>(30).fill("Rust");
    const go = Array<string>(50).fill("Go");
    githubRequestMock
      .mockResolvedValueOnce(restPage(rust, nextPageHeader(2)))
      .mockResolvedValueOnce(restPage(go))
      .mockResolvedValueOnce(
        response({
          user: baseUser({
            nodes: [...rust, ...go].map((name) => ({
              primaryLanguage: { name },
            })),
          }),
        })
      );

    const languages = await fetchPublicTopLanguages("alice");
    expect(languages).toEqual([
      { name: "Go", count: 50, percentage: 62.5 },
      { name: "Rust", count: 30, percentage: 37.5 },
    ]);
    const graph = await fetchProfileStatsGraphql("alice", "token");
    expect(languages).toEqual(graph?.topLanguages);
    expect(githubRequestMock).toHaveBeenCalledTimes(3);
    for (const [url, options] of githubRequestMock.mock.calls.slice(0, 2)) {
      const query = new URL(url).searchParams;
      expect(query.get("per_page")).toBe("100");
      expect(query.get("sort")).toBe("pushed");
      expect(options.headers.Authorization).toBeUndefined();
    }
    expect(
      new URL(githubRequestMock.mock.calls[1][0]).searchParams.get("page")
    ).toBe("2");
  });

  it("does not fetch another page for a full final page with no next link", async () => {
    githubRequestMock.mockResolvedValueOnce(
      restPage(
        Array<string>(100).fill("Go"),
        '<https://api.github.com/users/alice/repos?page=1>; rel="first"'
      )
    );

    await expect(fetchPublicTopLanguages("alice")).resolves.toEqual([
      { name: "Go", count: 100, percentage: 100 },
    ]);
    expect(githubRequestMock).toHaveBeenCalledTimes(1);
  });

  it("ignores missing languages and uses the GraphQL alphabetical tie-breaker", async () => {
    githubRequestMock
      .mockResolvedValueOnce(restPage(["Rust", null, "Go"], nextPageHeader(2)))
      .mockResolvedValueOnce(
        restPage(["TypeScript", "Rust", null, "Go", "Zig", "C", "Python"])
      );

    await expect(fetchPublicTopLanguages("alice", "token")).resolves.toEqual([
      { name: "Go", count: 2, percentage: 25 },
      { name: "Rust", count: 2, percentage: 25 },
      { name: "C", count: 1, percentage: 12.5 },
      { name: "Python", count: 1, percentage: 12.5 },
      { name: "TypeScript", count: 1, percentage: 12.5 },
    ]);
    for (const [, options] of githubRequestMock.mock.calls) {
      expect(options.headers.Authorization).toBe("Bearer token");
    }
  });

  it("returns an empty array for an empty language collection", async () => {
    githubRequestMock.mockResolvedValueOnce(restPage([null, null]));
    await expect(fetchPublicTopLanguages("alice")).resolves.toEqual([]);
    expect(githubRequestMock).toHaveBeenCalledTimes(1);
  });

  it("caps requests at six pages and rejects incomplete array-only results", async () => {
    for (let page = 1; page <= 6; page++) {
      githubRequestMock.mockResolvedValueOnce(
        restPage(
          Array<string>(100).fill(page === 1 ? "Go" : "Rust"),
          nextPageHeader(page + 1)
        )
      );
    }

    await expect(fetchPublicTopLanguages("alice")).rejects.toThrow(
      "Public languages incomplete"
    );
    expect(githubRequestMock).toHaveBeenCalledTimes(6);
  });

  it("rejects incomplete array-only results on later-page HTTP failure", async () => {
    githubRequestMock
      .mockResolvedValueOnce(restPage(["Go"], nextPageHeader(2)))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));

    await expect(fetchPublicTopLanguages("alice")).rejects.toThrow(
      "Public languages incomplete"
    );
    expect(githubRequestMock).toHaveBeenCalledTimes(2);
  });

  it("rejects incomplete array-only results when a later request throws", async () => {
    githubRequestMock
      .mockResolvedValueOnce(restPage(["Go"], nextPageHeader(2)))
      .mockRejectedValueOnce(new Error("GitHub is unavailable"));

    await expect(fetchPublicTopLanguages("alice")).rejects.toThrow(
      "Public languages incomplete"
    );
    expect(githubRequestMock).toHaveBeenCalledTimes(2);
  });

  it("stops after a successful page if GitHub's remaining rate limit is zero", async () => {
    githubRequestMock.mockResolvedValueOnce(
      restPage(["Go"], nextPageHeader(2), "0")
    );

    await expect(fetchPublicTopLanguages("alice")).rejects.toThrow(
      "Public languages incomplete"
    );
    expect(githubRequestMock).toHaveBeenCalledTimes(1);
  });

  it("rejects if the first page fails rather than returning false zeroes", async () => {
    githubRequestMock.mockResolvedValueOnce(
      new Response(null, { status: 503 })
    );

    await expect(fetchPublicTopLanguages("alice")).rejects.toThrow(
      "Public languages unavailable"
    );
    expect(githubRequestMock).toHaveBeenCalledTimes(1);
  });

  it("does not follow an arbitrary host from the Link header", async () => {
    githubRequestMock.mockResolvedValueOnce(
      restPage(["Go"], '<https://evil.example/repos?page=2>; rel="next"')
    );

    await expect(fetchPublicTopLanguages("alice", "token")).rejects.toThrow(
      "Public languages incomplete"
    );
    expect(githubRequestMock).toHaveBeenCalledTimes(1);
  });
});
