// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import * as errorHandler from "@/lib/error-handler";
import {
  DEFAULT_SINCE_OVERLAP_MS,
  getUserSyncStatusSummary,
  runIncrementalGraphQLSync,
  syncUserGitHubIncremental,
} from "@/lib/github-incremental-sync";
import { GitHubSyncError } from "@/lib/github-sync-backoff";
import {
  InMemorySyncCheckpointStore,
  type SyncScope,
} from "@/lib/github-sync-store";

const SAMPLE_QUERY = `
  query($cursor: String, $since: DateTime) {
    viewer {
      commits(after: $cursor, since: $since) {
        pageInfo { hasNextPage endCursor }
        nodes { oid authoredDate messageHeadline url }
      }
    }
  }
`;

interface SampleCommit {
  sha: string;
  authoredAt: string;
  messageHeadline: string;
  htmlUrl: string;
  repoUrl: string;
}

function makeScope(overrides: Partial<SyncScope> = {}): SyncScope {
  return {
    userId: "user-1",
    githubAccountId: "gh-1",
    repoFullName: "octo/repo",
    resourceType: "commits",
    ...overrides,
  };
}

describe("github-incremental-sync", () => {
  it("paginates via GraphQL cursors, deduplicates commits, and advances watermark on completion", async () => {
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const store = new InMemorySyncCheckpointStore(() => nowMs);
    const scope = makeScope();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              commits: {
                pageInfo: { hasNextPage: true, endCursor: "c1" },
                nodes: [
                  {
                    oid: "sha-2",
                    authoredDate: "2026-12-10T10:00:00.000Z",
                    messageHeadline: "second",
                    url: "https://github.com/octo/repo/commit/sha-2",
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "x-ratelimit-remaining": "4999" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              commits: {
                pageInfo: { hasNextPage: false, endCursor: "c2" },
                nodes: [
                  {
                    oid: "sha-2", // duplicate across page boundary
                    authoredDate: "2026-12-10T10:00:00.000Z",
                    messageHeadline: "second",
                    url: "https://github.com/octo/repo/commit/sha-2",
                  },
                  {
                    oid: "sha-1",
                    authoredDate: "2026-12-09T10:00:00.000Z",
                    messageHeadline: "first",
                    url: "https://github.com/octo/repo/commit/sha-1",
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "x-ratelimit-remaining": "4998" } }
        )
      );

    const result = await runIncrementalGraphQLSync<SampleCommit>({
      scope,
      store,
      token: "tok_test",
      query: SAMPLE_QUERY,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
      extractPage: (data) => {
        const d = data as {
          commits: {
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
            nodes: Array<{
              oid: string;
              authoredDate: string;
              messageHeadline: string;
              url: string;
            }>;
          };
        };
        return {
          items: d.commits.nodes.map((n) => ({
            sha: n.oid,
            authoredAt: n.authoredDate,
            messageHeadline: n.messageHeadline,
            htmlUrl: n.url,
            repoUrl: "https://github.com/octo/repo",
          })),
          endCursor: d.commits.pageInfo.endCursor,
          hasNextPage: d.commits.pageInfo.hasNextPage,
          newestTimestamp: d.commits.nodes[0]?.authoredDate ?? null,
        };
      },
      persistPage: async ({
        items,
        cursor,
        sinceTimestamp,
        leaseToken,
        rateLimit,
      }) => {
        const res = await store.commitPage({
          scope,
          leaseToken,
          commits: items,
          cursor,
          sinceTimestamp,
          rateLimitRemaining: rateLimit.remaining,
        });
        return res.inserted;
      },
    });

    expect(result.status).toBe("completed");
    expect(result.pagesFetched).toBe(2);
    expect(result.insertedCount).toBe(2);
    expect(result.checkpoint.cursor).toBeNull();
    expect(result.checkpoint.sinceTimestamp).toBe("2026-12-10T10:00:00.000Z");
    expect(result.checkpoint.status).toBe("completed");

    const storedCommits = await store.listSyncedCommits("user-1");
    expect(storedCommits.map((c) => c.commitSha)).toEqual(["sha-2", "sha-1"]);
  });

  it("preserves last successful page cursor when page 2 persistence fails and recovers on resume", async () => {
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const store = new InMemorySyncCheckpointStore(() => nowMs);
    const scope = makeScope();

    const failOnSecondFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              commits: {
                pageInfo: { hasNextPage: true, endCursor: "cursor-page-1" },
                nodes: [
                  {
                    oid: "sha-3",
                    authoredDate: "2026-12-10T11:00:00.000Z",
                    messageHeadline: "page 1",
                    url: "u",
                  },
                ],
              },
            },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              commits: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  {
                    oid: "sha-2",
                    authoredDate: "2026-12-09T11:00:00.000Z",
                    messageHeadline: "page 2",
                    url: "u",
                  },
                ],
              },
            },
          }),
          { status: 200 }
        )
      );

    let persistCall = 0;
    await expect(
      runIncrementalGraphQLSync<SampleCommit>({
        scope,
        store,
        token: "tok_test",
        query: SAMPLE_QUERY,
        backoff: { clock: { now: () => nowMs } },
        fetchFn: failOnSecondFetch,
        extractPage: (data) => {
          const d = data as {
            commits: {
              pageInfo: { hasNextPage: boolean; endCursor: string | null };
              nodes: Array<{
                oid: string;
                authoredDate: string;
                messageHeadline: string;
                url: string;
              }>;
            };
          };
          return {
            items: d.commits.nodes.map((n) => ({
              sha: n.oid,
              authoredAt: n.authoredDate,
              messageHeadline: n.messageHeadline,
              htmlUrl: n.url,
              repoUrl: "https://github.com/octo/repo",
            })),
            endCursor: d.commits.pageInfo.endCursor,
            hasNextPage: d.commits.pageInfo.hasNextPage,
            newestTimestamp: d.commits.nodes[0]?.authoredDate ?? null,
          };
        },
        persistPage: async ({ items, cursor, sinceTimestamp, leaseToken }) => {
          persistCall++;
          if (persistCall === 2) {
            throw new Error("DB write failed on page 2");
          }
          const res = await store.commitPage({
            scope,
            leaseToken,
            commits: items,
            cursor,
            sinceTimestamp,
          });
          return res.inserted;
        },
      })
    ).rejects.toThrow("DB write failed on page 2");

    // Page 1 cursor is preserved and lease is released cleanly with error status.
    const interrupted = await store.getCheckpoint(scope);
    expect(interrupted?.status).toBe("error");
    expect(interrupted?.leaseToken).toBeNull();
    expect(interrupted?.cursor).toBe("cursor-page-1");
    expect(interrupted?.itemsSynced).toBe(1);

    // Resume from persisted cursor-page-1:
    const resumeFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            commits: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [
                {
                  oid: "sha-2",
                  authoredDate: "2026-12-09T11:00:00.000Z",
                  messageHeadline: "page 2",
                  url: "u",
                },
              ],
            },
          },
        }),
        { status: 200 }
      )
    );

    const resumed = await runIncrementalGraphQLSync<SampleCommit>({
      scope,
      store,
      token: "tok_test",
      query: SAMPLE_QUERY,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: resumeFetch,
      extractPage: (data) => {
        const d = data as {
          commits: {
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
            nodes: Array<{
              oid: string;
              authoredDate: string;
              messageHeadline: string;
              url: string;
            }>;
          };
        };
        return {
          items: d.commits.nodes.map((n) => ({
            sha: n.oid,
            authoredAt: n.authoredDate,
            messageHeadline: n.messageHeadline,
            htmlUrl: n.url,
            repoUrl: "https://github.com/octo/repo",
          })),
          endCursor: d.commits.pageInfo.endCursor,
          hasNextPage: d.commits.pageInfo.hasNextPage,
          newestTimestamp: d.commits.nodes[0]?.authoredDate ?? null,
        };
      },
      persistPage: async ({ items, cursor, sinceTimestamp, leaseToken }) => {
        const res = await store.commitPage({
          scope,
          leaseToken,
          commits: items,
          cursor,
          sinceTimestamp,
        });
        return res.inserted;
      },
    });

    const sentBody = JSON.parse(
      String((resumeFetch.mock.calls[0][1] as RequestInit).body)
    );
    expect(sentBody.variables.cursor).toBe("cursor-page-1");
    expect(resumed.status).toBe("completed");
    expect(resumed.insertedCount).toBe(1);
    expect(resumed.checkpoint.itemsSynced).toBe(2);
  });

  it("handles empty pages and missing endCursor without infinite looping", async () => {
    const store = new InMemorySyncCheckpointStore();
    const scope = makeScope();

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            commits: {
              pageInfo: { hasNextPage: true, endCursor: null },
              nodes: [],
            },
          },
        }),
        { status: 200 }
      )
    );

    const result = await runIncrementalGraphQLSync<SampleCommit>({
      scope,
      store,
      token: "tok_test",
      query: SAMPLE_QUERY,
      maxPages: 5,
      fetchFn: fetchMock,
      extractPage: (data) => {
        const d = data as {
          commits: {
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
            nodes: [];
          };
        };
        return {
          items: [],
          endCursor: d.commits.pageInfo.endCursor,
          hasNextPage: d.commits.pageInfo.hasNextPage,
        };
      },
      persistPage: async ({ items, cursor, leaseToken }) => {
        const res = await store.commitPage({
          scope,
          leaseToken,
          commits: items,
          cursor,
        });
        return res.inserted;
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.pagesFetched).toBe(1);
    expect(result.insertedCount).toBe(0);
    expect(result.status).toBe("completed");
  });

  it("prevents concurrent syncs on the same scope when lease is active", async () => {
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const store = new InMemorySyncCheckpointStore(() => nowMs);
    const scope = makeScope();

    await store.acquireLease(scope, "active-lease-1", 120);

    const fetchMock = vi.fn();
    const result = await runIncrementalGraphQLSync({
      scope,
      store,
      token: "tok_test",
      query: SAMPLE_QUERY,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
      extractPage: () => ({ items: [], endCursor: null, hasNextPage: false }),
      persistPage: async () => 0,
    });

    expect(result.status).toBe("already_syncing");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("runs full syncUserGitHubIncremental with ETag 304 short-circuit and GraphQL commit sync", async () => {
    let nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const store = new InMemorySyncCheckpointStore(() => nowMs);

    const fetchMock = vi
      .fn()
      // Run 1: REST /user/repos -> 200 with ETag
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              full_name: "octo/app",
              html_url: "https://github.com/octo/app",
              description: "Main app",
              pushed_at: "2026-12-10T11:30:00.000Z",
            },
          ]),
          {
            status: 200,
            headers: {
              etag: '"repos-etag-1"',
              "x-ratelimit-remaining": "4999",
            },
          }
        )
      )
      // Run 1: GraphQL discovery
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              user: {
                id: "MDQ6VXNlcjE=",
                contributionsCollection: {
                  commitContributionsByRepository: [],
                },
              },
            },
          }),
          { status: 200, headers: { "x-ratelimit-remaining": "4998" } }
        )
      )
      // Run 1: GraphQL repo commit history
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              repository: {
                nameWithOwner: "octo/app",
                url: "https://github.com/octo/app",
                description: "Main app",
                defaultBranchRef: {
                  target: {
                    history: {
                      pageInfo: { hasNextPage: false, endCursor: null },
                      nodes: [
                        {
                          oid: "abc123",
                          messageHeadline: "feat: incremental sync",
                          url: "https://github.com/octo/app/commit/abc123",
                          authoredDate: "2026-12-10T11:30:00.000Z",
                        },
                      ],
                    },
                  },
                },
              },
            },
          }),
          { status: 200, headers: { "x-ratelimit-remaining": "4997" } }
        )
      )
      // Run 2: REST /user/repos -> 304 Not Modified
      .mockResolvedValueOnce(
        new Response(null, {
          status: 304,
          headers: {
            etag: '"repos-etag-1"',
            "x-ratelimit-remaining": "4997",
          },
        })
      )
      // Run 2: GraphQL discovery -> no new repos
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              user: {
                id: "MDQ6VXNlcjE=",
                contributionsCollection: {
                  commitContributionsByRepository: [],
                },
              },
            },
          }),
          { status: 200, headers: { "x-ratelimit-remaining": "4996" } }
        )
      );

    const run1 = await syncUserGitHubIncremental({
      userId: "u1",
      githubAccountId: "gh1",
      githubLogin: "octo",
      token: "tok_test",
      store,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });

    expect(run1.notModified).toBe(false);
    expect(run1.reposSynced).toBe(1);
    expect(run1.commitsInserted).toBe(1);

    nowMs += 60_000;
    const run2 = await syncUserGitHubIncremental({
      userId: "u1",
      githubAccountId: "gh1",
      githubLogin: "octo",
      token: "tok_test",
      store,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });

    expect(run2.notModified).toBe(true);
    expect(run2.reposChecked).toBe(0);
    expect(run2.commitsInserted).toBe(0);

    const summary = await getUserSyncStatusSummary("u1", store, "gh1", nowMs);
    expect(summary.status).toBe("completed");
    expect(summary.inProgress).toBe(false);
    expect(summary.totalItemsSynced).toBe(1);
    expect(summary.rateLimitRemaining).toBe(4996);
    expect(JSON.stringify(summary)).not.toContain("leaseToken");
  });

  it("persists pending discovery repos on maxRepos truncation and resumes across 304 Not Modified without losing repos", async () => {
    const store = new InMemorySyncCheckpointStore();
    let nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);

    const gqlDiscoveryEmpty = () =>
      new Response(
        JSON.stringify({
          data: {
            user: {
              id: "MDQ6VXNlcjE=",
              contributionsCollection: { commitContributionsByRepository: [] },
            },
          },
        }),
        { status: 200, headers: { "x-ratelimit-remaining": "4995" } }
      );

    const gqlRepoCommit = (sha: string, pushedAt: string) =>
      new Response(
        JSON.stringify({
          data: {
            repository: {
              url: "https://github.com/octo/repo",
              description: "Test repo",
              defaultBranchRef: {
                target: {
                  history: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [
                      {
                        oid: sha,
                        authoredDate: pushedAt,
                        messageHeadline: `feat: ${sha}`,
                        url: `https://github.com/octo/repo/commit/${sha}`,
                      },
                    ],
                  },
                },
              },
            },
          },
        }),
        { status: 200, headers: { "x-ratelimit-remaining": "4990" } }
      );

    const fetchMock = vi
      .fn<typeof fetch>()
      // Run 1: REST returns 3 repos -> maxRepos=1 syncs only r1
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              full_name: "octo/r1",
              html_url: "https://github.com/octo/r1",
              pushed_at: "2026-12-10T11:00:00.000Z",
            },
            {
              full_name: "octo/r2",
              html_url: "https://github.com/octo/r2",
              pushed_at: "2026-12-10T11:01:00.000Z",
            },
            {
              full_name: "octo/r3",
              html_url: "https://github.com/octo/r3",
              pushed_at: "2026-12-10T11:02:00.000Z",
            },
          ]),
          {
            status: 200,
            headers: {
              etag: '"repos-v1"',
              "x-ratelimit-remaining": "4999",
            },
          }
        )
      )
      .mockResolvedValueOnce(gqlDiscoveryEmpty())
      .mockResolvedValueOnce(
        gqlRepoCommit("sha-r1", "2026-12-10T11:00:00.000Z")
      )
      // Run 2: REST returns 304 Not Modified -> resumes pending r2
      .mockResolvedValueOnce(
        new Response(null, {
          status: 304,
          headers: { etag: '"repos-v1"', "x-ratelimit-remaining": "4998" },
        })
      )
      .mockResolvedValueOnce(gqlDiscoveryEmpty())
      .mockResolvedValueOnce(
        gqlRepoCommit("sha-r2", "2026-12-10T11:01:00.000Z")
      )
      // Run 3: REST returns 304 Not Modified -> resumes pending r3 and finishes discovery
      .mockResolvedValueOnce(
        new Response(null, {
          status: 304,
          headers: { etag: '"repos-v1"', "x-ratelimit-remaining": "4997" },
        })
      )
      .mockResolvedValueOnce(gqlDiscoveryEmpty())
      .mockResolvedValueOnce(
        gqlRepoCommit("sha-r3", "2026-12-10T11:02:00.000Z")
      );

    const run1 = await syncUserGitHubIncremental({
      userId: "u-page",
      githubAccountId: "gh-page",
      githubLogin: "octo",
      token: "tok_test",
      store,
      maxRepos: 1,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });
    expect(run1.reposSynced).toBe(1);
    expect(run1.commitsInserted).toBe(1);

    const cpAfter1 = await store.getCheckpoint({
      userId: "u-page",
      githubAccountId: "gh-page",
      repoFullName: "__repositories__",
      resourceType: "repositories",
    });
    expect(cpAfter1?.sinceTimestamp).toBeNull();
    expect(cpAfter1?.lastSyncedAt).toBeNull();
    expect(cpAfter1?.cursor).toContain("octo/r2");
    expect(cpAfter1?.cursor).toContain("octo/r3");

    nowMs += 5_000;
    const run2 = await syncUserGitHubIncremental({
      userId: "u-page",
      githubAccountId: "gh-page",
      githubLogin: "octo",
      token: "tok_test",
      store,
      maxRepos: 1,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });
    expect(run2.reposSynced).toBe(1);
    expect(run2.commitsInserted).toBe(1);

    const cpAfter2 = await store.getCheckpoint({
      userId: "u-page",
      githubAccountId: "gh-page",
      repoFullName: "__repositories__",
      resourceType: "repositories",
    });
    expect(cpAfter2?.sinceTimestamp).toBeNull();
    expect(cpAfter2?.cursor).toContain("octo/r3");

    nowMs += 5_000;
    const run3 = await syncUserGitHubIncremental({
      userId: "u-page",
      githubAccountId: "gh-page",
      githubLogin: "octo",
      token: "tok_test",
      store,
      maxRepos: 1,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });
    expect(run3.reposSynced).toBe(1);
    expect(run3.commitsInserted).toBe(1);

    const cpAfter3 = await store.getCheckpoint({
      userId: "u-page",
      githubAccountId: "gh-page",
      repoFullName: "__repositories__",
      resourceType: "repositories",
    });
    expect(cpAfter3?.status).toBe("completed");
    expect(cpAfter3?.sinceTimestamp).not.toBeNull();
    expect(cpAfter3?.lastSyncedAt).not.toBeNull();
    expect(cpAfter3?.cursor).toBeNull();
  });

  it("resumes pending repos after timeBudgetMs exhaustion even when next run gets 304 Not Modified", async () => {
    const store = new InMemorySyncCheckpointStore();
    let nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        const headers = new Headers(init?.headers);
        if (headers.get("if-none-match") === '"budget-etag"') {
          return new Response(null, { status: 304 });
        }
        return new Response(
          JSON.stringify([
            {
              full_name: "octo/fast",
              html_url: "https://github.com/octo/fast",
              pushed_at: "2026-12-10T11:00:00.000Z",
            },
            {
              full_name: "octo/deferred",
              html_url: "https://github.com/octo/deferred",
              pushed_at: "2026-12-10T11:05:00.000Z",
            },
          ]),
          { status: 200, headers: { etag: '"budget-etag"' } }
        );
      }

      const body = JSON.parse(String(init?.body ?? "{}"));
      if (String(body.query).includes("contributionsCollection")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "MDQ6VXNlcjE=",
                contributionsCollection: {
                  commitContributionsByRepository: [],
                },
              },
            },
          }),
          { status: 200 }
        );
      }

      // Advance synthetic clock beyond timeBudgetMs after syncing octo/fast
      const repoName = body.variables?.name;
      if (repoName === "fast") {
        nowMs += 5_000;
      }
      return new Response(
        JSON.stringify({
          data: {
            repository: {
              url: `https://github.com/octo/${repoName}`,
              description: null,
              defaultBranchRef: {
                target: {
                  history: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [
                      {
                        oid: `sha-${repoName}`,
                        authoredDate: "2026-12-10T11:05:00.000Z",
                        messageHeadline: `commit ${repoName}`,
                        url: `https://github.com/octo/${repoName}/commit/sha-${repoName}`,
                      },
                    ],
                  },
                },
              },
            },
          },
        }),
        { status: 200 }
      );
    });

    const run1 = await syncUserGitHubIncremental({
      userId: "u-budget",
      githubAccountId: "gh-budget",
      githubLogin: "octo",
      token: "tok_test",
      store,
      maxRepos: 5,
      timeBudgetMs: 4_000,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });

    expect(run1.reposSynced).toBe(1);
    expect(run1.commitsInserted).toBe(1);

    const cpAfter1 = await store.getCheckpoint({
      userId: "u-budget",
      githubAccountId: "gh-budget",
      repoFullName: "__repositories__",
      resourceType: "repositories",
    });
    expect(cpAfter1?.sinceTimestamp).toBeNull();
    expect(cpAfter1?.cursor).toContain("octo/deferred");

    // Run 2 has ample budget and gets 304 on /user/repos
    const run2 = await syncUserGitHubIncremental({
      userId: "u-budget",
      githubAccountId: "gh-budget",
      githubLogin: "octo",
      token: "tok_test",
      store,
      maxRepos: 5,
      timeBudgetMs: 60_000,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });

    expect(run2.reposSynced).toBe(1);
    expect(run2.commitsInserted).toBe(1);

    const cpAfter2 = await store.getCheckpoint({
      userId: "u-budget",
      githubAccountId: "gh-budget",
      repoFullName: "__repositories__",
      resourceType: "repositories",
    });
    expect(cpAfter2?.sinceTimestamp).not.toBeNull();
    expect(cpAfter2?.cursor).toBeNull();
  });

  it("rethrows fatal repo-level 401 and 429 errors after releasing leases, while keeping isolated 404 non-fatal", async () => {
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);

    const makeDiscoveryFetch = (repoResponseFn: () => Response) =>
      vi.fn<typeof fetch>(async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/user/repos")) {
          return new Response(
            JSON.stringify([
              {
                full_name: "octo/target",
                html_url: "https://github.com/octo/target",
                pushed_at: "2026-12-10T11:00:00.000Z",
              },
            ]),
            { status: 200 }
          );
        }
        const body = JSON.parse(String(init?.body ?? "{}"));
        if (String(body.query).includes("contributionsCollection")) {
          return new Response(
            JSON.stringify({
              data: {
                user: {
                  id: "MDQ6VXNlcjE=",
                  contributionsCollection: {
                    commitContributionsByRepository: [],
                  },
                },
              },
            }),
            { status: 200 }
          );
        }
        return repoResponseFn();
      });

    // 401 auth error must propagate and leave zero stuck leases
    const store401 = new InMemorySyncCheckpointStore();
    await expect(
      syncUserGitHubIncremental({
        userId: "u-401",
        githubAccountId: "gh-401",
        githubLogin: "octo",
        token: "tok_bad",
        store: store401,
        backoff: { clock: { now: () => nowMs } },
        fetchFn: makeDiscoveryFetch(
          () =>
            new Response(JSON.stringify({ message: "Bad credentials" }), {
              status: 401,
            })
        ),
      })
    ).rejects.toMatchObject({
      name: "GitHubSyncError",
      category: "auth_error",
      statusCode: 401,
    });

    const summary401 = await getUserSyncStatusSummary(
      "u-401",
      store401,
      "gh-401",
      nowMs
    );
    expect(summary401.inProgress).toBe(false);
    expect(
      (
        await store401.getCheckpoint({
          userId: "u-401",
          githubAccountId: "gh-401",
          repoFullName: "__repositories__",
          resourceType: "repositories",
        })
      )?.leaseToken
    ).toBeNull();

    // 429 rate-limit error must propagate and leave zero stuck leases
    const store429 = new InMemorySyncCheckpointStore();
    const resetEpoch = Math.floor(nowMs / 1000) + 180;
    await expect(
      syncUserGitHubIncremental({
        userId: "u-429",
        githubAccountId: "gh-429",
        githubLogin: "octo",
        token: "tok_limit",
        store: store429,
        backoff: {
          maxRetries: 2,
          maxInlineWaitMs: 5_000,
          clock: { now: () => nowMs },
        },
        fetchFn: makeDiscoveryFetch(
          () =>
            new Response(JSON.stringify({ message: "rate limit exceeded" }), {
              status: 429,
              headers: {
                "x-ratelimit-remaining": "0",
                "x-ratelimit-reset": String(resetEpoch),
                "retry-after": "180",
              },
            })
        ),
      })
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof GitHubSyncError &&
        err.category === "primary_rate_limit" &&
        err.statusCode === 429
    );

    const summary429 = await getUserSyncStatusSummary(
      "u-429",
      store429,
      "gh-429",
      nowMs
    );
    expect(summary429.inProgress).toBe(false);

    // Isolated 404 repo error should remain non-fatal so subsequent repos still sync
    const store404 = new InMemorySyncCheckpointStore();
    const fetch404 = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        return new Response(
          JSON.stringify([
            {
              full_name: "octo/missing",
              html_url: "https://github.com/octo/missing",
              pushed_at: "2026-12-10T11:00:00.000Z",
            },
            {
              full_name: "octo/healthy",
              html_url: "https://github.com/octo/healthy",
              pushed_at: "2026-12-10T11:01:00.000Z",
            },
          ]),
          { status: 200 }
        );
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (String(body.query).includes("contributionsCollection")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "MDQ6VXNlcjE=",
                contributionsCollection: {
                  commitContributionsByRepository: [],
                },
              },
            },
          }),
          { status: 200 }
        );
      }
      if (body.variables?.name === "missing") {
        return new Response(JSON.stringify({ message: "Not Found" }), {
          status: 404,
        });
      }
      return new Response(
        JSON.stringify({
          data: {
            repository: {
              url: "https://github.com/octo/healthy",
              description: null,
              defaultBranchRef: {
                target: {
                  history: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [
                      {
                        oid: "sha-healthy",
                        authoredDate: "2026-12-10T11:01:00.000Z",
                        messageHeadline: "healthy commit",
                        url: "https://github.com/octo/healthy/commit/sha-healthy",
                      },
                    ],
                  },
                },
              },
            },
          },
        }),
        { status: 200 }
      );
    });

    const run404 = await syncUserGitHubIncremental({
      userId: "u-404",
      githubAccountId: "gh-404",
      githubLogin: "octo",
      token: "tok_ok",
      store: store404,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetch404,
    });

    expect(run404.reposSynced).toBe(1);
    expect(run404.commitsInserted).toBe(1);
    expect(run404.errors).toHaveLength(1);
    expect(run404.errors[0].repo).toBe("octo/missing");
  });

  it("captures older-authored commits pushed later via sinceOverlapMs lookback without duplicating prior commits", async () => {
    const store = new InMemorySyncCheckpointStore();
    const scope: SyncScope = {
      userId: "u-overlap",
      githubAccountId: "gh-overlap",
      repoFullName: "octo/rebased",
      resourceType: "commits",
    };

    const newerAuthored = "2026-12-10T10:00:00.000Z";
    const olderRebasedAuthored = "2026-12-08T08:00:00.000Z"; // 2d2h older than watermark, within 7d lookback
    const seenSinceQueries: Array<string | null> = [];

    const fetchMock = vi
      .fn<typeof fetch>()
      // Run 1 returns commit authored 2026-12-10T10:00:00.000Z
      .mockImplementationOnce(async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        seenSinceQueries.push(body.variables?.since ?? null);
        return new Response(
          JSON.stringify({
            data: {
              viewer: {
                commits: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [
                    {
                      oid: "sha_newer",
                      authoredDate: newerAuthored,
                      messageHeadline: "newer authored commit",
                      url: "https://github.com/octo/rebased/commit/sha_newer",
                    },
                  ],
                },
              },
            },
          }),
          { status: 200 }
        );
      })
      // Run 2 returns both sha_newer and the newly merged older-authored sha_rebased
      .mockImplementationOnce(async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        seenSinceQueries.push(body.variables?.since ?? null);
        return new Response(
          JSON.stringify({
            data: {
              viewer: {
                commits: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [
                    {
                      oid: "sha_newer",
                      authoredDate: newerAuthored,
                      messageHeadline: "newer authored commit",
                      url: "https://github.com/octo/rebased/commit/sha_newer",
                    },
                    {
                      oid: "sha_rebased",
                      authoredDate: olderRebasedAuthored,
                      messageHeadline: "older authored branch merged later",
                      url: "https://github.com/octo/rebased/commit/sha_rebased",
                    },
                  ],
                },
              },
            },
          }),
          { status: 200 }
        );
      });

    const extractPage = (data: unknown) => {
      const payload = data as {
        viewer: {
          commits: {
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
            nodes: Array<{
              oid: string;
              authoredDate: string;
              messageHeadline: string;
              url: string;
            }>;
          };
        };
      };
      const nodes = payload.viewer.commits.nodes;
      return {
        items: nodes.map((n) => ({
          sha: n.oid,
          authoredAt: n.authoredDate,
          messageHeadline: n.messageHeadline,
          htmlUrl: n.url,
          repoUrl: "https://github.com/octo/rebased",
        })),
        endCursor: payload.viewer.commits.pageInfo.endCursor,
        hasNextPage: payload.viewer.commits.pageInfo.hasNextPage,
        newestTimestamp: nodes[0]?.authoredDate ?? null,
      };
    };

    const persistPage = async ({
      items,
      cursor,
      sinceTimestamp,
      leaseToken,
      rateLimit,
    }: {
      items: SampleCommit[];
      cursor: string | null;
      sinceTimestamp: string | null;
      leaseToken: string;
      rateLimit: { remaining: number | null };
    }) => {
      const res = await store.commitPage({
        scope,
        leaseToken,
        commits: items,
        cursor,
        sinceTimestamp,
        rateLimitRemaining: rateLimit.remaining,
      });
      return res.inserted;
    };

    const run1 = await runIncrementalGraphQLSync<SampleCommit>({
      scope,
      store,
      token: "tok_test",
      query: SAMPLE_QUERY,
      extractPage,
      persistPage,
      fetchFn: fetchMock,
    });
    expect(run1.insertedCount).toBe(1);

    const run2 = await runIncrementalGraphQLSync<SampleCommit>({
      scope,
      store,
      token: "tok_test",
      query: SAMPLE_QUERY,
      extractPage,
      persistPage,
      fetchFn: fetchMock,
    });

    // Must wind query `since` back by DEFAULT_SINCE_OVERLAP_MS so sha_rebased is visible
    expect(seenSinceQueries[1]).toBe(
      new Date(
        Date.parse(newerAuthored) - DEFAULT_SINCE_OVERLAP_MS
      ).toISOString()
    );
    expect(run2.items).toHaveLength(2);
    expect(run2.insertedCount).toBe(1);
    const stored = await store.listSyncedCommits("u-overlap");
    expect(stored).toHaveLength(2);

    const cpFinal = await store.getCheckpoint(scope);
    expect(cpFinal?.sinceTimestamp).toBe(newerAuthored);
  });

  it("preserves monotonic watermark and original active scan window when a multi-page overlap scan is interrupted after page 1", async () => {
    const store = new InMemorySyncCheckpointStore();
    const scope: SyncScope = {
      userId: "u-overlap-multi",
      githubAccountId: "gh-overlap-multi",
      repoFullName: "octo/multipage",
      resourceType: "commits",
    };

    const initialWatermark = "2026-12-10T10:00:00.000Z";
    const expectedOverlapSince = new Date(
      Date.parse(initialWatermark) - DEFAULT_SINCE_OVERLAP_MS
    ).toISOString();
    const page1CommitTime = "2026-12-10T12:00:00.000Z";
    const page2OlderCommitTime = "2026-12-05T08:00:00.000Z";

    // Seed an existing completed checkpoint at 2026-12-10T10:00Z.
    const seedLease = await store.acquireLease(scope, "seed-lease");
    expect(seedLease.acquired).toBe(true);
    await store.releaseLease({
      scope,
      leaseToken: "seed-lease",
      status: "completed",
      clearCursor: true,
      sinceTimestamp: initialWatermark,
      lastSyncedAt: initialWatermark,
    });

    const extractPage = (data: unknown) => {
      const payload = data as {
        viewer: {
          commits: {
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
            nodes: Array<{
              oid: string;
              authoredDate: string;
              messageHeadline: string;
              url: string;
            }>;
          };
        };
      };
      const nodes = payload.viewer.commits.nodes;
      return {
        items: nodes.map((n) => ({
          sha: n.oid,
          authoredAt: n.authoredDate,
          messageHeadline: n.messageHeadline,
          htmlUrl: n.url,
          repoUrl: "https://github.com/octo/multipage",
        })),
        endCursor: payload.viewer.commits.pageInfo.endCursor,
        hasNextPage: payload.viewer.commits.pageInfo.hasNextPage,
        newestTimestamp: nodes[0]?.authoredDate ?? null,
      };
    };

    const persistPage = async ({
      items,
      cursor,
      sinceTimestamp,
      leaseToken,
    }: {
      items: SampleCommit[];
      cursor: string | null;
      sinceTimestamp: string | null;
      leaseToken: string;
    }) => {
      const res = await store.commitPage({
        scope,
        leaseToken,
        commits: items,
        cursor,
        sinceTimestamp,
      });
      return res.inserted;
    };

    const seenVars: Array<{ cursor: string | null; since: string | null }> = [];

    // Run 1: Page 1 succeeds (with newer commit), Page 2 hits permanent interruption (404/network error).
    const interruptFetch = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async (_u, init) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        seenVars.push({
          cursor: body.variables?.cursor ?? null,
          since: body.variables?.since ?? null,
        });
        return new Response(
          JSON.stringify({
            data: {
              viewer: {
                commits: {
                  pageInfo: { hasNextPage: true, endCursor: "c-page-1" },
                  nodes: [
                    {
                      oid: "sha-p1",
                      authoredDate: page1CommitTime,
                      messageHeadline: "page 1 newer commit",
                      url: "https://github.com/octo/multipage/commit/sha-p1",
                    },
                  ],
                },
              },
            },
          }),
          { status: 200 }
        );
      })
      .mockImplementationOnce(async (_u, init) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        seenVars.push({
          cursor: body.variables?.cursor ?? null,
          since: body.variables?.since ?? null,
        });
        return new Response(JSON.stringify({ message: "Temp Error" }), {
          status: 500,
        });
      });

    await expect(
      runIncrementalGraphQLSync<SampleCommit>({
        scope,
        store,
        token: "tok_test",
        query: SAMPLE_QUERY,
        extractPage,
        persistPage,
        backoff: { maxRetries: 0 },
        fetchFn: interruptFetch,
      })
    ).rejects.toMatchObject({ statusCode: 500 });

    // Watermark must NEVER regress to Dec 03 after Page 1 commit; cursor preserves active scan window.
    const interruptedCp = await store.getCheckpoint(scope);
    expect(interruptedCp?.sinceTimestamp).toBe(page1CommitTime);
    expect(interruptedCp?.cursor).toContain("c-page-1");

    // Run 2 resumes: GraphQL must receive raw cursor "c-page-1" AND original Dec 03 lower bound!
    const resumeFetch = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async (_u, init) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        seenVars.push({
          cursor: body.variables?.cursor ?? null,
          since: body.variables?.since ?? null,
        });
        return new Response(
          JSON.stringify({
            data: {
              viewer: {
                commits: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [
                    {
                      oid: "sha-p2",
                      authoredDate: page2OlderCommitTime,
                      messageHeadline: "older page 2 commit",
                      url: "https://github.com/octo/multipage/commit/sha-p2",
                    },
                  ],
                },
              },
            },
          }),
          { status: 200 }
        );
      });

    const resumed = await runIncrementalGraphQLSync<SampleCommit>({
      scope,
      store,
      token: "tok_test",
      query: SAMPLE_QUERY,
      extractPage,
      persistPage,
      fetchFn: resumeFetch,
    });

    expect(resumed.status).toBe("completed");
    expect(seenVars[0]).toEqual({ cursor: null, since: expectedOverlapSince });
    expect(seenVars[2]).toEqual({
      cursor: "c-page-1",
      since: expectedOverlapSince,
    });

    // Active scan state is cleared and final watermark stays monotonic at page1CommitTime.
    expect(resumed.checkpoint.cursor).toBeNull();
    expect(resumed.checkpoint.sinceTimestamp).toBe(page1CommitTime);
  });

  it("validates sinceOverlapMs against 0, negative, NaN, and Infinity without corrupting scan window", async () => {
    const store = new InMemorySyncCheckpointStore();
    const watermark = "2026-12-10T10:00:00.000Z";

    for (const badOverlap of [
      0,
      -5_000,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      const scope: SyncScope = {
        userId: "u-bad-overlap",
        githubAccountId: "gh-bad-overlap",
        repoFullName: `octo/repo-${String(badOverlap)}`,
        resourceType: "commits",
      };
      const lease = await store.acquireLease(scope, "seed");
      expect(lease.acquired).toBe(true);
      await store.releaseLease({
        scope,
        leaseToken: "seed",
        status: "completed",
        clearCursor: true,
        sinceTimestamp: watermark,
        lastSyncedAt: watermark,
      });

      let sentSince: string | null = null;
      await runIncrementalGraphQLSync<SampleCommit>({
        scope,
        store,
        token: "tok_test",
        query: SAMPLE_QUERY,
        sinceOverlapMs: badOverlap,
        extractPage: () => ({
          items: [],
          endCursor: null,
          hasNextPage: false,
          newestTimestamp: null,
        }),
        persistPage: async () => 0,
        fetchFn: vi.fn(async (_u, init) => {
          const body = JSON.parse(String(init?.body ?? "{}"));
          sentSince = body.variables?.since ?? null;
          return new Response(JSON.stringify({ data: { commits: [] } }), {
            status: 200,
          });
        }),
      });

      expect(sentSince).toBe(watermark);
    }
  });

  it("retains pending repos after transient DB failures across 304 discovery and stops infinitely retrying permanent 404 errors", async () => {
    const store = new InMemorySyncCheckpointStore();
    let nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);

    // Wrap commitPage to inject one transient DB failure specifically on octo/r2 during Run 2.
    let failR2Commit = false;
    const origCommitPage = store.commitPage.bind(store);
    vi.spyOn(store, "commitPage").mockImplementation(async (params) => {
      if (failR2Commit && params.scope.repoFullName === "octo/r2") {
        throw new Error("Transient Postgres connection reset");
      }
      return origCommitPage(params);
    });

    let repoCalls = 0;
    const fetchedRepoCommits: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        repoCalls++;
        if (repoCalls === 1) {
          return new Response(
            JSON.stringify([
              {
                full_name: "octo/r1",
                html_url: "https://github.com/octo/r1",
                pushed_at: "2026-12-10T11:00:00.000Z",
              },
              {
                full_name: "octo/missing",
                html_url: "https://github.com/octo/missing",
                pushed_at: "2026-12-10T11:01:00.000Z",
              },
              {
                full_name: "octo/r2",
                html_url: "https://github.com/octo/r2",
                pushed_at: "2026-12-10T11:02:00.000Z",
              },
            ]),
            { status: 200, headers: { etag: '"v-db"' } }
          );
        }
        return new Response(null, { status: 304, headers: { etag: '"v-db"' } });
      }

      const body = JSON.parse(String(init?.body ?? "{}"));
      if (String(body.query).includes("contributionsCollection")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "MDQ6VXNlcjE=",
                contributionsCollection: {
                  commitContributionsByRepository: [],
                },
              },
            },
          }),
          { status: 200 }
        );
      }

      const name = String(body.variables?.name);
      fetchedRepoCommits.push(name);
      if (name === "missing") {
        return new Response(JSON.stringify({ message: "Not Found" }), {
          status: 404,
        });
      }
      return new Response(
        JSON.stringify({
          data: {
            repository: {
              url: `https://github.com/octo/${name}`,
              description: null,
              defaultBranchRef: {
                target: {
                  history: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [
                      {
                        oid: `sha-${name}`,
                        authoredDate: "2026-12-10T11:02:00.000Z",
                        messageHeadline: `commit ${name}`,
                        url: `https://github.com/octo/${name}/commit/sha-${name}`,
                      },
                    ],
                  },
                },
              },
            },
          },
        }),
        { status: 200 }
      );
    });

    // Run 1 (maxRepos=1): syncs r1 cleanly; queues octo/missing and octo/r2
    const run1 = await syncUserGitHubIncremental({
      userId: "u-db",
      githubAccountId: "gh-db",
      githubLogin: "octo",
      token: "tok_test",
      store,
      maxRepos: 1,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });
    expect(run1.reposSynced).toBe(1);

    // Run 2 (304, maxRepos=2): octo/missing hits permanent 404, octo/r2 hits transient DB error
    nowMs += 5_000;
    failR2Commit = true;
    const run2 = await syncUserGitHubIncremental({
      userId: "u-db",
      githubAccountId: "gh-db",
      githubLogin: "octo",
      token: "tok_test",
      store,
      maxRepos: 2,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });
    expect(run2.reposFailed).toBe(2);
    // Transient DB error MUST retain octo/r2 in pending cursor, whereas permanent 404 MUST NOT!
    const cpAfter2 = await store.getCheckpoint({
      userId: "u-db",
      githubAccountId: "gh-db",
      repoFullName: "__repositories__",
      resourceType: "repositories",
    });
    expect(cpAfter2?.cursor).toContain("octo/r2");
    expect(cpAfter2?.cursor).not.toContain("octo/missing");

    // Run 3 (+5s inside 30s unexpected backoff): octo/r2 deferred, not called prematurely
    nowMs += 5_000;
    fetchedRepoCommits.length = 0;
    const runDeferred = await syncUserGitHubIncremental({
      userId: "u-db",
      githubAccountId: "gh-db",
      githubLogin: "octo",
      token: "tok_test",
      store,
      maxRepos: 5,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });
    expect(fetchedRepoCommits).toEqual([]);
    expect(runDeferred.reposPending).toBe(1);

    // Run 4 (+30s past backoff): DB recovers -> r1 NOT reprocessed, octo/missing NOT retried, r2 recovers cleanly!
    nowMs += 30_000;
    failR2Commit = false;
    fetchedRepoCommits.length = 0;
    const run3 = await syncUserGitHubIncremental({
      userId: "u-db",
      githubAccountId: "gh-db",
      githubLogin: "octo",
      token: "tok_test",
      store,
      maxRepos: 5,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });

    expect(fetchedRepoCommits).toEqual(["r2"]);
    expect(run3.reposSynced).toBe(1);
    expect(run3.commitsInserted).toBe(1);
    expect(run3.errors).toEqual([]);

    const cpAfter3 = await store.getCheckpoint({
      userId: "u-db",
      githubAccountId: "gh-db",
      repoFullName: "__repositories__",
      resourceType: "repositories",
    });
    expect(cpAfter3?.cursor).toBeNull();
    expect(cpAfter3?.status).toBe("completed");

    // Even if /user/repos returns 200 again with unchanged pushedAt, permanent 404 must not loop infinitely.
    repoCalls = 0;
    nowMs += 5_000;
    fetchedRepoCommits.length = 0;
    const run4 = await syncUserGitHubIncremental({
      userId: "u-db",
      githubAccountId: "gh-db",
      githubLogin: "octo",
      token: "tok_test",
      store,
      maxRepos: 5,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });
    expect(fetchedRepoCommits).toEqual([]);
    expect(run4.reposSkipped).toBeGreaterThanOrEqual(2);
    expect(run4.errors).toEqual([]);

    // Verify isolated permanent 404 never poisons account-wide summary status.
    const summary = await getUserSyncStatusSummary(
      "u-db",
      store,
      "gh-db",
      nowMs
    );
    expect(summary.status).toBe("completed");
    expect(summary.lastError).toBeNull();
    expect(summary.failedReposCount).toBe(1);
    expect(summary.syncedReposCount).toBe(2);
    const missingCp = summary.checkpoints.find(
      (c) => c.repoFullName === "octo/missing"
    );
    expect(missingCp?.status).toBe("error");
    expect(missingCp?.lastErrorCode).toBe("GITHUB_HTTP_404");
  });

  it("preserves original fatal 401/429 GitHubSyncError when lease cleanup fails and logs redacted failure diagnostics", async () => {
    const logSpy = vi
      .spyOn(errorHandler, "logError")
      .mockImplementation(() => {});
    const store = new InMemorySyncCheckpointStore();
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);

    vi.spyOn(store, "releaseLease").mockRejectedValue(
      new Error("DB timeout while releasing Bearer ghp_leak987654")
    );

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        return new Response(
          JSON.stringify([
            {
              full_name: "octo/fatal",
              html_url: "https://github.com/octo/fatal",
              pushed_at: "2026-12-10T11:00:00.000Z",
            },
          ]),
          { status: 200 }
        );
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (String(body.query).includes("contributionsCollection")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "MDQ6VXNlcjE=",
                contributionsCollection: {
                  commitContributionsByRepository: [],
                },
              },
            },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ message: "Bad credentials" }), {
        status: 401,
      });
    });

    await expect(
      syncUserGitHubIncremental({
        userId: "u-lease-fail",
        githubAccountId: "gh-lease-fail",
        githubLogin: "octo",
        token: "tok_bad",
        store,
        backoff: { clock: { now: () => nowMs } },
        fetchFn: fetchMock,
      })
    ).rejects.toMatchObject({
      name: "GitHubSyncError",
      category: "auth_error",
      statusCode: 401,
    });

    expect(logSpy).toHaveBeenCalled();
    const callsJson = JSON.stringify(logSpy.mock.calls);
    expect(callsJson).toContain('"released":false');
    expect(callsJson).not.toContain("ghp_leak987654");
    logSpy.mockRestore();
  });

  it("applies bounded exponential backoff to repeated unexpected failures and stops infinite retry after max retries", async () => {
    let nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const store = new InMemorySyncCheckpointStore(() => nowMs);
    const commitCalls: number[] = [];

    vi.spyOn(store, "commitPage").mockImplementation(async () => {
      commitCalls.push(nowMs);
      throw new Error("Persistent DB constraint failure");
    });

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        return new Response(
          JSON.stringify([
            {
              full_name: "octo/broken-db",
              html_url: "https://github.com/octo/broken-db",
              pushed_at: "2026-12-10T11:00:00.000Z",
            },
          ]),
          { status: 200, headers: { etag: '"etag-broken"' } }
        );
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (String(body.query).includes("contributionsCollection")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "MDQ6VXNlcjE=",
                contributionsCollection: {
                  commitContributionsByRepository: [],
                },
              },
            },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          data: {
            repository: {
              url: "https://github.com/octo/broken-db",
              description: null,
              defaultBranchRef: {
                target: {
                  history: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [
                      {
                        oid: "sha-bad",
                        authoredDate: "2026-12-10T11:00:00.000Z",
                        messageHeadline: "bad",
                        url: "https://github.com/octo/broken-db/commit/sha-bad",
                      },
                    ],
                  },
                },
              },
            },
          },
        }),
        { status: 200 }
      );
    });

    const repoScope: SyncScope = {
      userId: "u-repeat-db",
      githubAccountId: "gh-repeat-db",
      repoFullName: "octo/broken-db",
      resourceType: "commits",
    };

    // Failure #1 -> nextRetryAt +30s
    await syncUserGitHubIncremental({
      userId: "u-repeat-db",
      githubAccountId: "gh-repeat-db",
      githubLogin: "octo",
      token: "tok",
      store,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });
    expect((await store.getCheckpoint(repoScope))?.nextRetryAt).toBe(
      new Date(nowMs + 30_000).toISOString()
    );

    // Failure #2 after +30s -> nextRetryAt +60s
    nowMs += 30_000;
    await syncUserGitHubIncremental({
      userId: "u-repeat-db",
      githubAccountId: "gh-repeat-db",
      githubLogin: "octo",
      token: "tok",
      store,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });
    expect((await store.getCheckpoint(repoScope))?.nextRetryAt).toBe(
      new Date(nowMs + 60_000).toISOString()
    );

    // Failure #3 after +60s -> nextRetryAt +120s
    nowMs += 60_000;
    await syncUserGitHubIncremental({
      userId: "u-repeat-db",
      githubAccountId: "gh-repeat-db",
      githubLogin: "octo",
      token: "tok",
      store,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });
    expect((await store.getCheckpoint(repoScope))?.nextRetryAt).toBe(
      new Date(nowMs + 120_000).toISOString()
    );

    // Failure #4 after +120s -> retry cap exhausted (retryCount=4, nextRetryAt=null, dropped from pending)
    nowMs += 120_000;
    await syncUserGitHubIncremental({
      userId: "u-repeat-db",
      githubAccountId: "gh-repeat-db",
      githubLogin: "octo",
      token: "tok",
      store,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });
    const exhaustedCp = await store.getCheckpoint(repoScope);
    expect(exhaustedCp?.retryCount).toBe(4);
    expect(exhaustedCp?.nextRetryAt).toBeNull();
    expect(commitCalls).toHaveLength(4);

    // Run 5 must NOT retry octo/broken-db indefinitely.
    nowMs += 300_000;
    const finalRun = await syncUserGitHubIncremental({
      userId: "u-repeat-db",
      githubAccountId: "gh-repeat-db",
      githubLogin: "octo",
      token: "tok",
      store,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchMock,
    });
    expect(commitCalls).toHaveLength(4);
    expect(finalRun.reposChecked).toBe(0);
    expect(finalRun.reposSkipped).toBe(1);
  });

  it("does not overwrite completed checkpoint as SYNC_FAILED when final releaseLease fails after page commit", async () => {
    const logSpy = vi
      .spyOn(errorHandler, "logError")
      .mockImplementation(() => {});
    const store = new InMemorySyncCheckpointStore();
    const scope: SyncScope = {
      userId: "u-healthy-release-fail",
      githubAccountId: "gh-healthy-release-fail",
      repoFullName: "octo/completed",
      resourceType: "commits",
    };

    vi.spyOn(store, "releaseLease").mockRejectedValue(
      new Error("DB blip during final cleanup with Bearer ghp_leak999")
    );

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            viewer: {
              commits: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  {
                    oid: "sha-done",
                    authoredDate: "2026-12-10T10:00:00.000Z",
                    messageHeadline: "committed work",
                    url: "https://github.com/octo/completed/commit/sha-done",
                  },
                ],
              },
            },
          },
        }),
        { status: 200 }
      )
    );

    const result = await runIncrementalGraphQLSync<SampleCommit>({
      scope,
      store,
      token: "tok_test",
      query: SAMPLE_QUERY,
      extractPage: (data) => {
        const nodes = (
          data as {
            viewer: {
              commits: {
                nodes: Array<{
                  oid: string;
                  authoredDate: string;
                  messageHeadline: string;
                  url: string;
                }>;
              };
            };
          }
        ).viewer.commits.nodes;
        return {
          items: nodes.map((n) => ({
            sha: n.oid,
            authoredAt: n.authoredDate,
            messageHeadline: n.messageHeadline,
            htmlUrl: n.url,
            repoUrl: "https://github.com/octo/completed",
          })),
          endCursor: null,
          hasNextPage: false,
          newestTimestamp: nodes[0]?.authoredDate ?? null,
        };
      },
      persistPage: async ({ items, cursor, sinceTimestamp, leaseToken }) => {
        const res = await store.commitPage({
          scope,
          leaseToken,
          commits: items,
          cursor,
          sinceTimestamp,
        });
        return res.inserted;
      },
      fetchFn: fetchMock,
    });

    expect(result.status).toBe("completed");
    expect(result.insertedCount).toBe(1);
    expect(result.checkpoint.status).toBe("completed");
    expect(result.checkpoint.lastErrorCode).not.toBe("SYNC_FAILED");
    expect(
      await store.listSyncedCommits("u-healthy-release-fail")
    ).toHaveLength(1);
    expect(logSpy).toHaveBeenCalled();
    expect(JSON.stringify(logSpy.mock.calls)).toContain('"released":false');
    expect(JSON.stringify(logSpy.mock.calls)).not.toContain("ghp_leak999");
    logSpy.mockRestore();
  });

  it("ignores malformed dt_scan_v1 cursor envelopes while keeping valid legacy cursors compatible", async () => {
    const store = new InMemorySyncCheckpointStore();
    const cases = [
      {
        name: "malformed-json",
        stored: "dt_scan_v1:{not-valid-json",
        expectedSent: null,
      },
      {
        name: "empty-cursor",
        stored: 'dt_scan_v1:{"cursor":"","since":"2026-12-03T00:00:00.000Z"}',
        expectedSent: null,
      },
      {
        name: "invalid-type",
        stored: 'dt_scan_v1:{"cursor":123}',
        expectedSent: null,
      },
      {
        name: "legacy-cursor",
        stored: "legacy-cursor-abc",
        expectedSent: "legacy-cursor-abc",
      },
    ];

    for (const c of cases) {
      const scope: SyncScope = {
        userId: "u-cursor",
        githubAccountId: "gh-cursor",
        repoFullName: `octo/${c.name}`,
        resourceType: "commits",
      };
      const lease = await store.acquireLease(scope, `seed-${c.name}`);
      expect(lease.acquired).toBe(true);
      await store.releaseLease({
        scope,
        leaseToken: `seed-${c.name}`,
        status: "idle",
        cursor: c.stored,
        sinceTimestamp: "2026-12-10T00:00:00.000Z",
      });

      let sentCursor: unknown = "UNSET";
      await runIncrementalGraphQLSync<SampleCommit>({
        scope,
        store,
        token: "tok",
        query: SAMPLE_QUERY,
        extractPage: () => ({
          items: [],
          endCursor: null,
          hasNextPage: false,
          newestTimestamp: null,
        }),
        persistPage: async () => 0,
        fetchFn: vi.fn(async (_u, init) => {
          const body = JSON.parse(String(init?.body ?? "{}"));
          sentCursor = body.variables?.cursor;
          return new Response(
            JSON.stringify({ data: { viewer: { commits: { nodes: [] } } } }),
            {
              status: 200,
            }
          );
        }),
      });

      expect(sentCursor).toBe(c.expectedSent);
    }
  });

  it("surfaces failed checkpoints in summary.checkpoints even behind more than 20 newer completed checkpoints", async () => {
    let nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const store = new InMemorySyncCheckpointStore(() => nowMs);

    // Seed oldest checkpoint with a permanent 404 error
    const errScope: SyncScope = {
      userId: "u-many",
      githubAccountId: "gh-many",
      repoFullName: "octo/oldest-broken",
      resourceType: "commits",
    };
    await store.acquireLease(errScope, "lease-err");
    await store.releaseLease({
      scope: errScope,
      leaseToken: "lease-err",
      status: "error",
      lastError: "Not Found",
      lastErrorCode: "GITHUB_HTTP_404",
    });

    // Seed 25 newer completed checkpoints
    for (let i = 1; i <= 25; i++) {
      nowMs += 1_000;
      const okScope: SyncScope = {
        userId: "u-many",
        githubAccountId: "gh-many",
        repoFullName: `octo/ok-${i}`,
        resourceType: "commits",
      };
      await store.acquireLease(okScope, `lease-ok-${i}`);
      await store.releaseLease({
        scope: okScope,
        leaseToken: `lease-ok-${i}`,
        status: "completed",
        lastSyncedAt: new Date(nowMs).toISOString(),
      });
    }

    const summary = await getUserSyncStatusSummary(
      "u-many",
      store,
      "gh-many",
      nowMs
    );
    expect(summary.status).toBe("completed");
    expect(summary.checkpointsCount).toBe(26);
    expect(summary.failedReposCount).toBe(1);
    expect(summary.syncedReposCount).toBe(25);
    expect(summary.checkpoints).toHaveLength(20);
    expect(
      summary.checkpoints.some(
        (cp) =>
          cp.repoFullName === "octo/oldest-broken" && cp.status === "error"
      )
    ).toBe(true);
  });

  it("D1: recovers seamlessly when final discovery releaseLease hits one transient error, and safely handles persistent release failures, lost leases, and TTL expiry recovery", async () => {
    // 1. Transient single release failure recovers on bounded retry (no 120s stale lock)
    let nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const storeTransient = new InMemorySyncCheckpointStore(() => nowMs);
    const origReleaseTransient =
      storeTransient.releaseLease.bind(storeTransient);
    let failOnce = true;
    vi.spyOn(storeTransient, "releaseLease").mockImplementation(
      async (params) => {
        if (
          failOnce &&
          params.scope.repoFullName === "__repositories__" &&
          params.status === "completed"
        ) {
          failOnce = false;
          throw new Error("Transient pooler hiccup");
        }
        return origReleaseTransient(params);
      }
    );

    const makeRepoFetch = (sha: string) =>
      vi.fn<typeof fetch>(async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/user/repos")) {
          const headers = new Headers(init?.headers);
          if (headers.get("if-none-match") === '"d1-etag"') {
            return new Response(null, {
              status: 304,
              headers: { etag: '"d1-etag"' },
            });
          }
          return new Response(
            JSON.stringify([
              {
                full_name: "octo/d1",
                html_url: "https://github.com/octo/d1",
                pushed_at: "2026-12-10T11:00:00.000Z",
              },
            ]),
            { status: 200, headers: { etag: '"d1-etag"' } }
          );
        }
        const body = JSON.parse(String(init?.body ?? "{}"));
        if (String(body.query).includes("contributionsCollection")) {
          return new Response(
            JSON.stringify({
              data: {
                user: {
                  id: "MDQ6VXNlcjE=",
                  contributionsCollection: {
                    commitContributionsByRepository: [],
                  },
                },
              },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              repository: {
                url: "https://github.com/octo/d1",
                description: null,
                defaultBranchRef: {
                  target: {
                    history: {
                      pageInfo: { hasNextPage: false, endCursor: null },
                      nodes: [
                        {
                          oid: sha,
                          authoredDate: "2026-12-10T11:00:00.000Z",
                          messageHeadline: "d1 commit",
                          url: `https://github.com/octo/d1/commit/${sha}`,
                        },
                      ],
                    },
                  },
                },
              },
            },
          }),
          { status: 200 }
        );
      });

    const sleepMock = vi.fn(async () => {});
    const resTransient = await syncUserGitHubIncremental({
      userId: "u-d1-transient",
      githubAccountId: "gh-d1",
      githubLogin: "octo",
      token: "tok_test",
      store: storeTransient,
      backoff: { clock: { now: () => nowMs }, sleep: sleepMock },
      fetchFn: makeRepoFetch("sha-d1-1"),
    });
    expect(resTransient.reposSynced).toBe(1);
    expect(resTransient.commitsInserted).toBe(1);
    expect(sleepMock).toHaveBeenCalledTimes(1);

    const summaryTransient = await getUserSyncStatusSummary(
      "u-d1-transient",
      storeTransient,
      "gh-d1",
      nowMs
    );
    expect(summaryTransient.status).toBe("completed");
    expect(summaryTransient.inProgress).toBe(false);
    expect(
      (
        await storeTransient.getCheckpoint({
          userId: "u-d1-transient",
          githubAccountId: "gh-d1",
          repoFullName: "__repositories__",
          resourceType: "repositories",
        })
      )?.etag
    ).toBe('"d1-etag"');

    // 2. Persistent discovery release failure keeps concurrency lock until TTL expiry, then recovers with 0 duplicate commits
    const logSpy = vi
      .spyOn(errorHandler, "logError")
      .mockImplementation(() => {});
    const storeOutage = new InMemorySyncCheckpointStore(() => nowMs);
    const origReleaseOutage = storeOutage.releaseLease.bind(storeOutage);
    let blockDiscoveryRelease = true;
    vi.spyOn(storeOutage, "releaseLease").mockImplementation(async (params) => {
      if (
        blockDiscoveryRelease &&
        params.scope.repoFullName === "__repositories__"
      ) {
        throw new Error("Sustained DB outage Bearer ghp_secret999");
      }
      return origReleaseOutage(params);
    });

    const outageRun = await syncUserGitHubIncremental({
      userId: "u-d1-outage",
      githubAccountId: "gh-d1-out",
      githubLogin: "octo",
      token: "tok_test",
      store: storeOutage,
      backoff: { clock: { now: () => nowMs }, sleep: async () => {} },
      fetchFn: makeRepoFetch("sha-d1-out"),
    });
    expect(outageRun.reposSynced).toBe(1);
    expect(outageRun.commitsInserted).toBe(1);
    expect(await storeOutage.listSyncedCommits("u-d1-outage")).toHaveLength(1);
    expect(JSON.stringify(logSpy.mock.calls)).not.toContain("ghp_secret999");

    // Immediate retry while lease TTL still active must be blocked (concurrent protection preserved)
    const immediateRetry = await syncUserGitHubIncremental({
      userId: "u-d1-outage",
      githubAccountId: "gh-d1-out",
      githubLogin: "octo",
      token: "tok_test",
      store: storeOutage,
      backoff: { clock: { now: () => nowMs }, sleep: async () => {} },
      fetchFn: makeRepoFetch("sha-d1-out"),
    });
    expect(immediateRetry.alreadySyncing).toBe(true);

    // Advance past 120s TTL -> recovery succeeds without duplicating commits
    nowMs += 125_000;
    blockDiscoveryRelease = false;
    const recoveryRun = await syncUserGitHubIncremental({
      userId: "u-d1-outage",
      githubAccountId: "gh-d1-out",
      githubLogin: "octo",
      token: "tok_test",
      store: storeOutage,
      backoff: { clock: { now: () => nowMs }, sleep: async () => {} },
      fetchFn: makeRepoFetch("sha-d1-out"),
    });
    expect(recoveryRun.alreadySyncing).toBe(false);
    expect(recoveryRun.commitsInserted).toBe(0);
    expect(await storeOutage.listSyncedCommits("u-d1-outage")).toHaveLength(1);
    const recoveredSummary = await getUserSyncStatusSummary(
      "u-d1-outage",
      storeOutage,
      "gh-d1-out",
      nowMs
    );
    expect(recoveredSummary.status).toBe("completed");
    expect(recoveredSummary.inProgress).toBe(false);

    // 3. Lost lease ownership (another worker holds active lease) never retries or clobbers active worker
    const storeStolen = new InMemorySyncCheckpointStore(() => nowMs);
    const stolenScope: SyncScope = {
      userId: "u-d1-stolen",
      githubAccountId: "gh-d1-stolen",
      repoFullName: "octo/stolen",
      resourceType: "commits",
    };
    const releaseSpy = vi.spyOn(storeStolen, "releaseLease");
    let workerBAcquired = false;

    await runIncrementalGraphQLSync<SampleCommit>({
      scope: stolenScope,
      store: storeStolen,
      token: "tok",
      query: SAMPLE_QUERY,
      leaseTokenFactory: () => "lease-worker-A",
      extractPage: () => ({
        items: [],
        endCursor: null,
        hasNextPage: false,
        newestTimestamp: null,
      }),
      persistPage: async () => {
        // Simulate TTL expiry and Worker B taking over the lease mid-sync
        nowMs += 130_000;
        const workerB = await storeStolen.acquireLease(
          stolenScope,
          "lease-worker-B",
          120
        );
        workerBAcquired = workerB.acquired;
        return 0;
      },
      backoff: { clock: { now: () => nowMs }, sleep: async () => {} },
      fetchFn: vi.fn(
        async () =>
          new Response(
            JSON.stringify({ data: { viewer: { commits: { nodes: [] } } } }),
            { status: 200 }
          )
      ),
    });

    expect(workerBAcquired).toBe(true);
    // Worker A must attempt releaseLease ONLY once (no retry on lease_not_held)
    expect(releaseSpy).toHaveBeenCalledTimes(1);
    const activeCp = await storeStolen.getCheckpoint(stolenScope);
    expect(activeCp?.leaseToken).toBe("lease-worker-B");
    expect(activeCp?.status).toBe("syncing");
    logSpy.mockRestore();
  });

  it("Fix 1: accurately distinguishes all-repo failure, partial success, empty discovery, and prior repo sync history in persistent summary", async () => {
    const t0 = Date.UTC(2026, 11, 10, 12, 0, 0);

    // Case A: All discovered repositories fail permanently (404/403) with zero prior history
    const storeAllFail = new InMemorySyncCheckpointStore(() => t0);
    const fetchAllFail = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        return new Response(
          JSON.stringify([
            {
              full_name: "octo/gone",
              html_url: "https://github.com/octo/gone",
              pushed_at: "2026-12-10T11:00:00.000Z",
            },
            {
              full_name: "octo/forbidden",
              html_url: "https://github.com/octo/forbidden",
              pushed_at: "2026-12-10T11:05:00.000Z",
            },
          ]),
          { status: 200, headers: { etag: '"all-fail-etag"' } }
        );
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (String(body.query).includes("contributionsCollection")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "MDQ6VXNlcjE=",
                contributionsCollection: {
                  commitContributionsByRepository: [],
                },
              },
            },
          }),
          { status: 200 }
        );
      }
      if (body.variables?.name === "forbidden") {
        return new Response(JSON.stringify({ message: "Forbidden" }), {
          status: 403,
          headers: { "x-ratelimit-remaining": "4990" },
        });
      }
      return new Response(JSON.stringify({ message: "Not Found" }), {
        status: 404,
      });
    });

    const resAllFail = await syncUserGitHubIncremental({
      userId: "u-all-fail",
      githubAccountId: "gh-all-fail",
      githubLogin: "octo",
      token: "tok",
      store: storeAllFail,
      backoff: { clock: { now: () => t0 } },
      fetchFn: fetchAllFail,
    });
    expect(resAllFail.reposSynced).toBe(0);
    expect(resAllFail.reposFailed).toBe(2);

    const discoveryAllFail = await storeAllFail.getCheckpoint({
      userId: "u-all-fail",
      githubAccountId: "gh-all-fail",
      repoFullName: "__repositories__",
      resourceType: "repositories",
    });
    expect(discoveryAllFail?.status).toBe("completed");

    const summaryAllFail = await getUserSyncStatusSummary(
      "u-all-fail",
      storeAllFail,
      "gh-all-fail",
      t0
    );
    expect(summaryAllFail.status).toBe("error");
    expect(summaryAllFail.syncedReposCount).toBe(0);
    expect(summaryAllFail.failedReposCount).toBe(2);
    expect(summaryAllFail.lastSyncedAt).toBeNull();
    expect(summaryAllFail.lastErrorCode).toBeTruthy();

    // Case B: Partial success (1 repo succeeds, 1 repo fails permanently) retains timestamp and partial counts
    const storePartial = new InMemorySyncCheckpointStore(() => t0);
    const fetchPartial = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        return new Response(
          JSON.stringify([
            {
              full_name: "octo/ok-repo",
              html_url: "https://github.com/octo/ok-repo",
              pushed_at: "2026-12-10T11:00:00.000Z",
            },
            {
              full_name: "octo/missing-repo",
              html_url: "https://github.com/octo/missing-repo",
              pushed_at: "2026-12-10T11:05:00.000Z",
            },
          ]),
          { status: 200 }
        );
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (String(body.query).includes("contributionsCollection")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "MDQ6VXNlcjE=",
                contributionsCollection: {
                  commitContributionsByRepository: [],
                },
              },
            },
          }),
          { status: 200 }
        );
      }
      if (body.variables?.name === "missing-repo") {
        return new Response(JSON.stringify({ message: "Not Found" }), {
          status: 404,
        });
      }
      return new Response(
        JSON.stringify({
          data: {
            repository: {
              url: "https://github.com/octo/ok-repo",
              description: null,
              defaultBranchRef: {
                target: {
                  history: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [
                      {
                        oid: "sha-ok-partial",
                        authoredDate: "2026-12-10T11:00:00.000Z",
                        messageHeadline: "ok",
                        url: "https://github.com/octo/ok-repo/commit/sha-ok-partial",
                      },
                    ],
                  },
                },
              },
            },
          },
        }),
        { status: 200 }
      );
    });

    const resPartial = await syncUserGitHubIncremental({
      userId: "u-partial",
      githubAccountId: "gh-partial",
      githubLogin: "octo",
      token: "tok",
      store: storePartial,
      backoff: { clock: { now: () => t0 } },
      fetchFn: fetchPartial,
    });
    expect(resPartial.reposSynced).toBe(1);
    expect(resPartial.reposFailed).toBe(1);

    const summaryPartial = await getUserSyncStatusSummary(
      "u-partial",
      storePartial,
      "gh-partial",
      t0
    );
    expect(summaryPartial.status).toBe("completed");
    expect(summaryPartial.syncedReposCount).toBe(1);
    expect(summaryPartial.failedReposCount).toBe(1);
    expect(summaryPartial.lastSyncedAt).toBe(new Date(t0).toISOString());

    // Case C: Successful empty discovery (0 repos) is completed, not error
    const storeEmpty = new InMemorySyncCheckpointStore(() => t0);
    const fetchEmpty = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          data: {
            user: {
              id: "MDQ6VXNlcjE=",
              contributionsCollection: { commitContributionsByRepository: [] },
            },
          },
        }),
        { status: 200 }
      );
    });

    await syncUserGitHubIncremental({
      userId: "u-empty",
      githubAccountId: "gh-empty",
      githubLogin: "octo",
      token: "tok",
      store: storeEmpty,
      backoff: { clock: { now: () => t0 } },
      fetchFn: fetchEmpty,
    });

    const summaryEmpty = await getUserSyncStatusSummary(
      "u-empty",
      storeEmpty,
      "gh-empty",
      t0
    );
    expect(summaryEmpty.status).toBe("completed");
    expect(summaryEmpty.syncedReposCount).toBe(0);
    expect(summaryEmpty.failedReposCount).toBe(0);
    expect(summaryEmpty.lastSyncedAt).toBe(new Date(t0).toISOString());

    // Case D: Account with previous successful repository history keeps expected status & lastSyncedAt when a later sync fails
    let nowHistory = t0;
    const storeHistory = new InMemorySyncCheckpointStore(() => nowHistory);
    let phase = 1;
    const fetchHistory = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        return new Response(
          JSON.stringify(
            phase === 1
              ? [
                  {
                    full_name: "octo/prior",
                    html_url: "https://github.com/octo/prior",
                    pushed_at: "2026-12-10T11:00:00.000Z",
                  },
                ]
              : [
                  {
                    full_name: "octo/prior",
                    html_url: "https://github.com/octo/prior",
                    pushed_at: "2026-12-10T11:00:00.000Z",
                  },
                  {
                    full_name: "octo/new-fail",
                    html_url: "https://github.com/octo/new-fail",
                    pushed_at: "2026-12-10T12:05:00.000Z",
                  },
                ]
          ),
          { status: 200 }
        );
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (String(body.query).includes("contributionsCollection")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                id: "MDQ6VXNlcjE=",
                contributionsCollection: {
                  commitContributionsByRepository: [],
                },
              },
            },
          }),
          { status: 200 }
        );
      }
      if (body.variables?.name === "new-fail") {
        return new Response(JSON.stringify({ message: "Not Found" }), {
          status: 404,
        });
      }
      return new Response(
        JSON.stringify({
          data: {
            repository: {
              url: "https://github.com/octo/prior",
              description: null,
              defaultBranchRef: {
                target: {
                  history: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [
                      {
                        oid: "sha-prior",
                        authoredDate: "2026-12-10T11:00:00.000Z",
                        messageHeadline: "prior",
                        url: "https://github.com/octo/prior/commit/sha-prior",
                      },
                    ],
                  },
                },
              },
            },
          },
        }),
        { status: 200 }
      );
    });

    await syncUserGitHubIncremental({
      userId: "u-history",
      githubAccountId: "gh-history",
      githubLogin: "octo",
      token: "tok",
      store: storeHistory,
      backoff: { clock: { now: () => nowHistory } },
      fetchFn: fetchHistory,
    });

    phase = 2;
    nowHistory += 600_000;
    await syncUserGitHubIncremental({
      userId: "u-history",
      githubAccountId: "gh-history",
      githubLogin: "octo",
      token: "tok",
      store: storeHistory,
      backoff: { clock: { now: () => nowHistory } },
      fetchFn: fetchHistory,
    });

    const summaryHistory = await getUserSyncStatusSummary(
      "u-history",
      storeHistory,
      "gh-history",
      nowHistory
    );
    expect(summaryHistory.status).toBe("completed");
    expect(summaryHistory.syncedReposCount).toBe(1);
    expect(summaryHistory.failedReposCount).toBe(1);
    expect(summaryHistory.lastSyncedAt).toBe(
      new Date(nowHistory).toISOString()
    );
  });

  it("Fix 2: classifies malformed GraphQL discovery JSON as permanent GITHUB_INVALID_JSON without retries while preserving GraphQL errors and rate limits", async () => {
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);

    // Case A: Invalid JSON on HTTP 200 GraphQL discovery must fail fast as GITHUB_INVALID_JSON (not NETWORK_ERROR)
    const storeInvalid = new InMemorySyncCheckpointStore(() => nowMs);
    const sleepInvalid = vi.fn(async () => {});
    let gqlCallsInvalid = 0;
    const fetchInvalid = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      gqlCallsInvalid++;
      return new Response("{truncated-invalid-json", {
        status: 200,
        headers: { "x-ratelimit-remaining": "4999" },
      });
    });

    await expect(
      syncUserGitHubIncremental({
        userId: "u-gql-invalid",
        githubAccountId: "gh-gql-invalid",
        githubLogin: "octo",
        token: "tok",
        store: storeInvalid,
        backoff: {
          maxRetries: 3,
          clock: { now: () => nowMs },
          sleep: sleepInvalid,
        },
        fetchFn: fetchInvalid,
      })
    ).rejects.toMatchObject({
      name: "GitHubSyncError",
      category: "permanent_error",
      retryable: false,
      statusCode: 200,
      code: "GITHUB_INVALID_JSON",
    });

    expect(gqlCallsInvalid).toBe(1);
    expect(sleepInvalid).not.toHaveBeenCalled();

    const cpInvalid = await storeInvalid.getCheckpoint({
      userId: "u-gql-invalid",
      githubAccountId: "gh-gql-invalid",
      repoFullName: "__repositories__",
      resourceType: "repositories",
    });
    expect(cpInvalid?.status).toBe("error");
    expect(cpInvalid?.lastErrorCode).toBe("GITHUB_INVALID_JSON");
    expect(cpInvalid?.leaseToken).toBeNull();

    // Case B: Valid JSON discovery succeeds cleanly
    const storeValid = new InMemorySyncCheckpointStore(() => nowMs);
    const fetchValid = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          data: {
            user: {
              id: "MDQ6VXNlcjE=",
              contributionsCollection: { commitContributionsByRepository: [] },
            },
          },
        }),
        { status: 200, headers: { "x-ratelimit-remaining": "4998" } }
      );
    });

    const validRes = await syncUserGitHubIncremental({
      userId: "u-gql-valid",
      githubAccountId: "gh-gql-valid",
      githubLogin: "octo",
      token: "tok",
      store: storeValid,
      backoff: { clock: { now: () => nowMs } },
      fetchFn: fetchValid,
    });
    expect(validRes.reposChecked).toBe(0);
    expect(validRes.errors).toEqual([]);

    // Case C: Existing GraphQL errors and RATE_LIMITED classification remain unchanged
    const storeGqlRate = new InMemorySyncCheckpointStore(() => nowMs);
    const resetEpoch = Math.floor(nowMs / 1000) + 120;
    const fetchGqlRate = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/user/repos")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          errors: [
            { type: "RATE_LIMITED", message: "API rate limit exceeded" },
          ],
        }),
        {
          status: 200,
          headers: {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(resetEpoch),
            "retry-after": "120",
          },
        }
      );
    });

    await expect(
      syncUserGitHubIncremental({
        userId: "u-gql-rate",
        githubAccountId: "gh-gql-rate",
        githubLogin: "octo",
        token: "tok",
        store: storeGqlRate,
        backoff: {
          maxRetries: 2,
          maxInlineWaitMs: 5_000,
          clock: { now: () => nowMs },
          sleep: async () => {},
        },
        fetchFn: fetchGqlRate,
      })
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof GitHubSyncError &&
        err.category === "primary_rate_limit" &&
        err.code === "GITHUB_RATE_LIMITED"
    );
  });
});
