import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  supabaseFrom: vi.fn(),
  resolveServerGitHubToken: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
  getUserByUsername: vi.fn(),
}));

vi.mock("@/lib/github-app", () => ({
  resolveServerGitHubToken: mocks.resolveServerGitHubToken,
}));

import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import {
  aggregateOpenSourceContributions,
  groupContributionsByOwner,
  isBotLandedPr,
  syncAllMembersOpenSourceContributions,
  syncOpenSourceContributionsForUser,
  type OpenSourceContributionRow,
  type OpenSourcePrInput,
} from "@/lib/open-source-contributions";

describe("aggregateOpenSourceContributions", () => {
  const basePr: OpenSourcePrInput = {
    owner: "pytorch",
    ownerType: "Organization",
    repo: "pytorch/pytorch",
    stars: 85000,
    isPrivate: false,
    isFork: false,
    isArchived: false,
    mergedAt: "2026-11-10T12:00:00.000Z",
    mergedBy: "maintainer",
  };

  it("drops repos below 1,000 stars, own repos, self-merged PRs, private/fork/archived, and unmerged", () => {
    const prs: OpenSourcePrInput[] = [
      basePr,
      { ...basePr, repo: "small/lib", owner: "small", stars: 999 },
      { ...basePr, repo: "octocat/own", owner: "OctoCat" },
      { ...basePr, mergedBy: "octocat" },
      { ...basePr, isPrivate: true, repo: "priv/repo" },
      { ...basePr, isFork: true, repo: "fork/repo" },
      { ...basePr, isArchived: true, repo: "arch/repo" },
      { ...basePr, mergedAt: null, repo: "unmerged/repo" },
    ];

    const rows = aggregateOpenSourceContributions(
      "user-1",
      "octocat",
      prs,
      new Date("2026-12-03T00:00:00.000Z")
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      user_id: "user-1",
      owner: "pytorch",
      owner_type: "Organization",
      repo: "pytorch/pytorch",
      stars: 85000,
      merged_prs: 1,
    });
  });

  it("aggregates multiple merged PRs in the same repo and sorts by stars desc", () => {
    const prs: OpenSourcePrInput[] = [
      {
        ...basePr,
        mergedAt: "2026-11-15T10:00:00.000Z",
      },
      {
        ...basePr,
        mergedAt: "2026-11-01T10:00:00.000Z",
      },
      {
        ...basePr,
        owner: "vercel",
        repo: "vercel/next.js",
        stars: 125000,
        mergedAt: "2026-11-20T10:00:00.000Z",
      },
    ];

    const rows = aggregateOpenSourceContributions("user-1", "octocat", prs);

    expect(rows).toHaveLength(2);
    expect(rows[0].repo).toBe("vercel/next.js");
    expect(rows[1].repo).toBe("pytorch/pytorch");
    expect(rows[1].merged_prs).toBe(2);
    expect(rows[1].first_merged_at).toBe("2026-11-01T10:00:00.000Z");
    expect(rows[1].last_merged_at).toBe("2026-11-15T10:00:00.000Z");
  });
});

describe("groupContributionsByOwner", () => {
  it("groups repos by owner, sums merged PRs, and sorts by maxStars desc", () => {
    const owners = groupContributionsByOwner([
      {
        owner: "vercel",
        owner_type: "Organization",
        repo: "vercel/next.js",
        stars: 125000,
        merged_prs: 3,
        first_merged_at: "2026-10-01T00:00:00Z",
        last_merged_at: "2026-11-01T00:00:00Z",
      },
      {
        owner: "vercel",
        owner_type: "Organization",
        repo: "vercel/swr",
        stars: 30000,
        merged_prs: 2,
        first_merged_at: "2026-09-01T00:00:00Z",
        last_merged_at: "2026-10-15T00:00:00Z",
      },
      {
        owner: "sindresorhus",
        owner_type: "User",
        repo: "sindresorhus/awesome",
        stars: 330000,
        merged_prs: 1,
        first_merged_at: "2026-11-10T00:00:00Z",
        last_merged_at: "2026-11-10T00:00:00Z",
      },
    ]);

    expect(owners).toHaveLength(2);
    expect(owners[0]).toMatchObject({
      owner: "sindresorhus",
      ownerType: "User",
      avatarUrl: "https://avatars.githubusercontent.com/sindresorhus",
      totalMergedPrs: 1,
      maxStars: 330000,
    });
    expect(owners[1]).toMatchObject({
      owner: "vercel",
      ownerType: "Organization",
      totalMergedPrs: 5,
      maxStars: 125000,
    });
    expect(owners[1].repos).toHaveLength(2);
  });
});

interface StoredUser {
  id: string;
  github_login: string | null;
  is_public?: boolean;
}

interface MockDbOptions {
  initialRows?: OpenSourceContributionRow[];
  users?: StoredUser[];
  upsertError?: { message: string } | null;
  selectError?: { message: string } | null;
  deleteError?: { message: string } | null;
}

function createInMemorySupabase(options: MockDbOptions = {}) {
  const rows: OpenSourceContributionRow[] = (options.initialRows ?? []).map(
    (r) => ({ ...r })
  );
  const users: StoredUser[] = (options.users ?? []).map((u) => ({ ...u }));
  const operations: string[] = [];

  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "open_source_contributions") {
      return {
        upsert: vi.fn(
          async (
            newRows: OpenSourceContributionRow[],
            opts?: { onConflict?: string }
          ) => {
            operations.push(`upsert:${opts?.onConflict ?? ""}`);
            if (options.upsertError) {
              return { error: options.upsertError };
            }
            for (const incoming of newRows) {
              const idx = rows.findIndex(
                (r) =>
                  r.user_id === incoming.user_id && r.repo === incoming.repo
              );
              if (idx >= 0) {
                rows[idx] = { ...incoming };
              } else {
                rows.push({ ...incoming });
              }
            }
            return { error: null };
          }
        ),
        select: vi.fn(() => ({
          eq: vi.fn(async (_col: string, userId: string) => {
            operations.push("select");
            if (options.selectError) {
              return { data: null, error: options.selectError };
            }
            return {
              data: rows
                .filter((r) => r.user_id === userId)
                .map((r) => ({ ...r })),
              error: null,
            };
          }),
        })),
        delete: vi.fn(() => ({
          eq: vi.fn((_col: string, userId: string) => {
            const runDeleteAll = async () => {
              operations.push("delete:all");
              if (options.deleteError) {
                return { error: options.deleteError };
              }
              for (let i = rows.length - 1; i >= 0; i--) {
                if (rows[i].user_id === userId) rows.splice(i, 1);
              }
              return { error: null };
            };
            const chain = {
              in: vi.fn(async (_repoCol: string, repos: string[]) => {
                operations.push(`delete:in:${repos.join(",")}`);
                if (options.deleteError) {
                  return { error: options.deleteError };
                }
                const repoSet = new Set(repos);
                for (let i = rows.length - 1; i >= 0; i--) {
                  if (rows[i].user_id === userId && repoSet.has(rows[i].repo)) {
                    rows.splice(i, 1);
                  }
                }
                return { error: null };
              }),
              then: (
                resolve: (value: {
                  error: { message: string } | null;
                }) => unknown,
                reject?: (reason: unknown) => unknown
              ) => runDeleteAll().then(resolve, reject),
            };
            return chain;
          }),
        })),
      };
    }

    if (table === "users") {
      let onlyPublic = false;
      let afterId: string | null = null;
      let rowLimit = Infinity;
      const runUsersQuery = async () => {
        let filtered = users.filter((u) =>
          onlyPublic ? u.is_public !== false : true
        );
        filtered = filtered.sort((a, b) => a.id.localeCompare(b.id));
        if (afterId) {
          filtered = filtered.filter((u) => u.id > afterId!);
        }
        return { data: filtered.slice(0, rowLimit), error: null };
      };
      const q = {
        select: vi.fn(() => q),
        eq: vi.fn((col: string, val: unknown) => {
          if (col === "is_public" && val === true) onlyPublic = true;
          return q;
        }),
        order: vi.fn(() => q),
        limit: vi.fn((n: number) => {
          rowLimit = n;
          return q;
        }),
        gt: vi.fn((col: string, val: string) => {
          if (col === "id") afterId = val;
          return q;
        }),
        then: (
          resolve: (value: { data: StoredUser[]; error: null }) => unknown,
          reject?: (reason: unknown) => unknown
        ) => runUsersQuery().then(resolve, reject),
      };
      return q;
    }

    throw new Error(`Unexpected table: ${table}`);
  });

  return { rows, operations };
}

function makeExistingRow(
  overrides: Partial<OpenSourceContributionRow> = {}
): OpenSourceContributionRow {
  return {
    user_id: "user-1",
    owner: "pytorch",
    owner_type: "Organization",
    repo: "pytorch/pytorch",
    stars: 85000,
    merged_prs: 2,
    first_merged_at: "2026-10-01T00:00:00.000Z",
    last_merged_at: "2026-11-01T00:00:00.000Z",
    synced_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function searchJsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Empty Search page, the default answer for the landed-PR search. */
function emptySearchResponse() {
  return searchJsonResponse({
    total_count: 0,
    incomplete_results: false,
    items: [],
  });
}

function graphqlJsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeRepoGraphqlNode(
  prs: Array<{ mergedAt: string | null; mergedBy: string | null } | null>,
  overrides: Partial<{
    ownerLogin: string;
    ownerType: "Organization" | "User";
    stars: number;
    isPrivate: boolean;
    isFork: boolean;
    isArchived: boolean;
  }> = {}
) {
  const node: Record<string, unknown> = {
    isPrivate: overrides.isPrivate ?? false,
    isFork: overrides.isFork ?? false,
    isArchived: overrides.isArchived ?? false,
    stargazerCount: overrides.stars ?? 50000,
    owner: {
      login: overrides.ownerLogin ?? "vercel",
      __typename: overrides.ownerType ?? "Organization",
    },
  };
  prs.forEach((pr, idx) => {
    node[`pr${idx}`] =
      pr === null
        ? null
        : {
            mergedAt: pr.mergedAt,
            mergedBy: pr.mergedBy ? { login: pr.mergedBy } : null,
          };
  });
  return node;
}

describe("syncOpenSourceContributionsForUser", () => {
  const user = { id: "user-1", github_login: "octocat" };
  const token = "ghs_test_token";
  const now = new Date("2026-12-07T00:00:00.000Z");

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.githubRequest.mockReset();
    // Queued responses feed the merged pass; once they run out, the
    // landed-PR search finds nothing.
    mocks.githubRequest.mockImplementation(async () => emptySearchResponse());
    mocks.supabaseFrom.mockReset();
  });

  describe("GitHub Search error handling", () => {
    it("throws on first-page HTTP failure without touching the database", async () => {
      const existing = makeExistingRow();
      const db = createInMemorySupabase({ initialRows: [existing] });

      mocks.githubRequest.mockResolvedValueOnce(
        new Response("Internal Server Error", { status: 500 })
      );

      await expect(
        syncOpenSourceContributionsForUser(user, token, now)
      ).rejects.toThrow("GitHub Search API error: 500");

      expect(db.operations).toEqual([]);
      expect(db.rows).toEqual([existing]);
    });

    it("throws on mid-pagination HTTP failure without touching the database", async () => {
      const existing = makeExistingRow();
      const db = createInMemorySupabase({ initialRows: [existing] });

      const page1Items = Array.from({ length: 100 }, (_, i) => ({
        number: i + 1,
        repository_url: "https://api.github.com/repos/vercel/next.js",
      }));

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 150,
            incomplete_results: false,
            items: page1Items,
          })
        )
        .mockResolvedValueOnce(new Response("Bad Gateway", { status: 502 }));

      await expect(
        syncOpenSourceContributionsForUser(user, token, now)
      ).rejects.toThrow("GitHub Search API error: 502");

      expect(db.operations).toEqual([]);
      expect(db.rows).toEqual([existing]);
    });

    it("throws when GitHub Search returns incomplete_results: true and preserves stored rows", async () => {
      const existing = makeExistingRow();
      const db = createInMemorySupabase({ initialRows: [existing] });

      mocks.githubRequest.mockResolvedValueOnce(
        searchJsonResponse({
          total_count: 1,
          incomplete_results: true,
          items: [
            {
              number: 42,
              repository_url: "https://api.github.com/repos/vercel/next.js",
            },
          ],
        })
      );

      await expect(
        syncOpenSourceContributionsForUser(user, token, now)
      ).rejects.toThrow("incomplete results");

      expect(db.operations).toEqual([]);
      expect(db.rows).toEqual([existing]);
    });

    it.each([
      { label: "null payload", payload: null },
      { label: "missing items", payload: { total_count: 0 } },
      { label: "non-array items", payload: { total_count: 1, items: {} } },
      { label: "missing total_count", payload: { items: [] } },
      {
        label: "negative total_count",
        payload: { total_count: -1, items: [] },
      },
      {
        label: "non-zero total_count with empty page 1 items",
        payload: { total_count: 3, incomplete_results: false, items: [] },
      },
    ])(
      "throws on malformed Search payload ($label) without touching the database",
      async ({ payload }) => {
        const existing = makeExistingRow();
        const db = createInMemorySupabase({ initialRows: [existing] });

        mocks.githubRequest.mockResolvedValueOnce(searchJsonResponse(payload));

        await expect(
          syncOpenSourceContributionsForUser(user, token, now)
        ).rejects.toThrow();

        expect(db.operations).toEqual([]);
        expect(db.rows).toEqual([existing]);
      }
    );

    it.each([
      { number: "123", repository_url: "https://api.github.com/repos/a/b" },
      { number: 0, repository_url: "https://api.github.com/repos/a/b" },
      { number: 10, repository_url: "https://api.github.com/invalid" },
      { number: 10, repository_url: null },
    ])(
      "throws on invalid Search item %j without touching the database",
      async (badItem) => {
        const existing = makeExistingRow();
        const db = createInMemorySupabase({ initialRows: [existing] });

        mocks.githubRequest.mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 1,
            incomplete_results: false,
            items: [badItem],
          })
        );

        await expect(
          syncOpenSourceContributionsForUser(user, token, now)
        ).rejects.toThrow();

        expect(db.operations).toEqual([]);
        expect(db.rows).toEqual([existing]);
      }
    );

    it("deduplicates identical PR references across Search pages", async () => {
      const db = createInMemorySupabase();
      const page1Items = Array.from({ length: 100 }, (_, i) => ({
        number: i + 1,
        repository_url: "https://api.github.com/repos/vercel/next.js",
      }));
      const page2Items = [
        // Duplicate of PR #100 from page 1
        {
          number: 100,
          repository_url: "https://api.github.com/repos/vercel/next.js",
        },
        {
          number: 101,
          repository_url: "https://api.github.com/repos/vercel/next.js",
        },
      ];

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 102,
            incomplete_results: false,
            items: page1Items,
          })
        )
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 102,
            incomplete_results: false,
            items: page2Items,
          })
        )
        // 101 unique PRs -> 3 GraphQL batches (50 + 50 + 1)
        .mockResolvedValueOnce(
          graphqlJsonResponse({
            data: {
              r0: makeRepoGraphqlNode(
                Array.from({ length: 50 }, () => ({
                  mergedAt: "2026-11-01T00:00:00.000Z",
                  mergedBy: "maintainer",
                })),
                { ownerLogin: "vercel", stars: 125000 }
              ),
            },
          })
        )
        .mockResolvedValueOnce(
          graphqlJsonResponse({
            data: {
              r0: makeRepoGraphqlNode(
                Array.from({ length: 50 }, () => ({
                  mergedAt: "2026-11-02T00:00:00.000Z",
                  mergedBy: "maintainer",
                })),
                { ownerLogin: "vercel", stars: 125000 }
              ),
            },
          })
        )
        .mockResolvedValueOnce(
          graphqlJsonResponse({
            data: {
              r0: makeRepoGraphqlNode(
                [
                  {
                    mergedAt: "2026-11-03T00:00:00.000Z",
                    mergedBy: "maintainer",
                  },
                ],
                { ownerLogin: "vercel", stars: 125000 }
              ),
            },
          })
        );

      const count = await syncOpenSourceContributionsForUser(user, token, now);
      expect(count).toBe(1);
      expect(db.rows).toHaveLength(1);
      expect(db.rows[0].merged_prs).toBe(101);
    });

    it("throws on an unexpectedly empty second Search page while results remain without touching the database", async () => {
      const existing = makeExistingRow();
      const db = createInMemorySupabase({ initialRows: [existing] });

      const page1Items = Array.from({ length: 100 }, (_, i) => ({
        number: i + 1,
        repository_url: "https://api.github.com/repos/vercel/next.js",
      }));

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 150,
            incomplete_results: false,
            items: page1Items,
          })
        )
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 150,
            incomplete_results: false,
            items: [],
          })
        );

      await expect(
        syncOpenSourceContributionsForUser(user, token, now)
      ).rejects.toThrow(
        "GitHub Search returned empty items while results remained"
      );

      expect(db.operations).toEqual([]);
      expect(db.rows).toEqual([existing]);
    });

    it("completes pagination cleanly on a legitimate final Search page with fewer than 100 items", async () => {
      const db = createInMemorySupabase();
      const allItems = Array.from({ length: 125 }, (_, i) => ({
        number: i + 1,
        repository_url: "https://api.github.com/repos/vercel/next.js",
      }));

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 125,
            incomplete_results: false,
            items: allItems.slice(0, 100),
          })
        )
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 125,
            incomplete_results: false,
            items: allItems.slice(100),
          })
        );

      for (const prCount of [50, 50, 25]) {
        mocks.githubRequest.mockResolvedValueOnce(
          graphqlJsonResponse({
            data: {
              r0: makeRepoGraphqlNode(
                Array.from({ length: prCount }, () => ({
                  mergedAt: "2026-11-01T00:00:00.000Z",
                  mergedBy: "maintainer",
                })),
                { ownerLogin: "vercel", stars: 125000 }
              ),
            },
          })
        );
      }

      const count = await syncOpenSourceContributionsForUser(user, token, now);
      expect(count).toBe(1);
      // 2 Search pages + 3 GraphQL batches (50 + 50 + 25) + landed-PR Search
      expect(mocks.githubRequest).toHaveBeenCalledTimes(6);
      expect(db.rows).toHaveLength(1);
      expect(db.rows[0].merged_prs).toBe(125);
    });
  });

  describe("GraphQL error handling and bounded batching", () => {
    it("throws on GraphQL HTTP failure without modifying existing records", async () => {
      const existing = makeExistingRow();
      const db = createInMemorySupabase({ initialRows: [existing] });

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 1,
            incomplete_results: false,
            items: [
              {
                number: 10,
                repository_url: "https://api.github.com/repos/vercel/next.js",
              },
            ],
          })
        )
        .mockResolvedValueOnce(
          new Response("Service Unavailable", { status: 503 })
        );

      await expect(
        syncOpenSourceContributionsForUser(user, token, now)
      ).rejects.toThrow("GitHub GraphQL API error: 503");

      expect(db.operations).toEqual([]);
      expect(db.rows).toEqual([existing]);
    });

    it("throws on fatal GraphQL errors even when partial data is returned", async () => {
      const existing = makeExistingRow();
      const db = createInMemorySupabase({ initialRows: [existing] });

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 1,
            incomplete_results: false,
            items: [
              {
                number: 10,
                repository_url: "https://api.github.com/repos/vercel/next.js",
              },
            ],
          })
        )
        .mockResolvedValueOnce(
          graphqlJsonResponse({
            data: {
              r0: makeRepoGraphqlNode([
                {
                  mergedAt: "2026-11-01T00:00:00.000Z",
                  mergedBy: "maintainer",
                },
              ]),
            },
            errors: [{ type: "INTERNAL", message: "Something went wrong" }],
          })
        );

      await expect(
        syncOpenSourceContributionsForUser(user, token, now)
      ).rejects.toThrow("GitHub GraphQL error: Something went wrong");

      expect(db.operations).toEqual([]);
      expect(db.rows).toEqual([existing]);
    });

    it("propagates GitHubRateLimitError on GraphQL RATE_LIMITED errors", async () => {
      const existing = makeExistingRow();
      const db = createInMemorySupabase({ initialRows: [existing] });

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 1,
            incomplete_results: false,
            items: [
              {
                number: 10,
                repository_url: "https://api.github.com/repos/vercel/next.js",
              },
            ],
          })
        )
        .mockResolvedValueOnce(
          graphqlJsonResponse({
            data: null,
            errors: [
              {
                type: "RATE_LIMITED",
                message: "API rate limit already exceeded",
              },
            ],
          })
        );

      await expect(
        syncOpenSourceContributionsForUser(user, token, now)
      ).rejects.toBeInstanceOf(GitHubRateLimitError);

      expect(db.operations).toEqual([]);
      expect(db.rows).toEqual([existing]);
    });

    it("handles scoped NOT_FOUND errors for deleted/inaccessible repositories and PRs while keeping valid nodes", async () => {
      const db = createInMemorySupabase();

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 3,
            incomplete_results: false,
            items: [
              {
                number: 1,
                repository_url: "https://api.github.com/repos/deleted/repo",
              },
              {
                number: 2,
                repository_url: "https://api.github.com/repos/vercel/next.js",
              },
              {
                number: 3,
                repository_url: "https://api.github.com/repos/vercel/next.js",
              },
            ],
          })
        )
        .mockResolvedValueOnce(
          graphqlJsonResponse({
            data: {
              r0: null,
              r1: makeRepoGraphqlNode(
                [
                  null,
                  {
                    mergedAt: "2026-11-10T00:00:00.000Z",
                    mergedBy: "maintainer",
                  },
                ],
                { ownerLogin: "vercel", stars: 125000 }
              ),
            },
            errors: [
              {
                type: "NOT_FOUND",
                path: ["r0"],
                message:
                  "Could not resolve to a Repository with the name 'deleted/repo'.",
              },
              {
                type: "NOT_FOUND",
                path: ["r1", "pr0"],
                message:
                  "Could not resolve to a PullRequest with the number 2.",
              },
            ],
          })
        );

      const count = await syncOpenSourceContributionsForUser(user, token, now);
      expect(count).toBe(1);
      expect(db.rows).toHaveLength(1);
      expect(db.rows[0]).toMatchObject({
        repo: "vercel/next.js",
        merged_prs: 1,
      });
    });

    it.each([
      { label: "missing data", payload: {} },
      { label: "null data", payload: { data: null } },
      { label: "missing repository alias", payload: { data: {} } },
      {
        label: "missing PR alias",
        payload: {
          data: {
            r0: {
              isPrivate: false,
              isFork: false,
              isArchived: false,
              stargazerCount: 5000,
              owner: { login: "vercel", __typename: "Organization" },
            },
          },
        },
      },
      {
        label: "malformed repository fields",
        payload: {
          data: {
            r0: {
              isPrivate: false,
              isFork: false,
              isArchived: false,
              stargazerCount: "5000",
              owner: { login: "vercel", __typename: "Organization" },
              pr0: { mergedAt: "2026-11-01T00:00:00.000Z", mergedBy: null },
            },
          },
        },
      },
      {
        label: "malformed PR fields",
        payload: {
          data: {
            r0: {
              isPrivate: false,
              isFork: false,
              isArchived: false,
              stargazerCount: 5000,
              owner: { login: "vercel", __typename: "Organization" },
              pr0: { mergedAt: 12345, mergedBy: null },
            },
          },
        },
      },
    ])(
      "throws on GraphQL payload issue ($label) without touching the database",
      async ({ payload }) => {
        const existing = makeExistingRow();
        const db = createInMemorySupabase({ initialRows: [existing] });

        mocks.githubRequest
          .mockResolvedValueOnce(
            searchJsonResponse({
              total_count: 1,
              incomplete_results: false,
              items: [
                {
                  number: 10,
                  repository_url: "https://api.github.com/repos/vercel/next.js",
                },
              ],
            })
          )
          .mockResolvedValueOnce(graphqlJsonResponse(payload));

        await expect(
          syncOpenSourceContributionsForUser(user, token, now)
        ).rejects.toThrow();

        expect(db.operations).toEqual([]);
        expect(db.rows).toEqual([existing]);
      }
    );

    it("batches GraphQL queries at most 20 repositories per request", async () => {
      const db = createInMemorySupabase();
      const items = Array.from({ length: 45 }, (_, i) => ({
        number: 1,
        repository_url: `https://api.github.com/repos/org-${i}/repo-${i}`,
      }));

      mocks.githubRequest.mockResolvedValueOnce(
        searchJsonResponse({
          total_count: 45,
          incomplete_results: false,
          items,
        })
      );

      const batchSizes = [20, 20, 5];
      let repoOffset = 0;
      for (const size of batchSizes) {
        const data: Record<string, unknown> = {};
        for (let i = 0; i < size; i++) {
          data[`r${i}`] = makeRepoGraphqlNode(
            [{ mergedAt: "2026-11-01T00:00:00.000Z", mergedBy: "maintainer" }],
            { ownerLogin: `org-${repoOffset + i}`, stars: 2000 + i }
          );
        }
        repoOffset += size;
        mocks.githubRequest.mockResolvedValueOnce(
          graphqlJsonResponse({ data })
        );
      }

      const count = await syncOpenSourceContributionsForUser(user, token, now);
      expect(count).toBe(45);
      // 1 Search request + 3 GraphQL batch requests + landed-PR Search
      expect(mocks.githubRequest).toHaveBeenCalledTimes(5);

      const graphqlCalls = mocks.githubRequest.mock.calls.slice(1, 4);
      expect(
        JSON.parse(String(graphqlCalls[0][1].body)).query.match(/\br\d+:/g)
      ).toHaveLength(20);
      expect(
        JSON.parse(String(graphqlCalls[1][1].body)).query.match(/\br\d+:/g)
      ).toHaveLength(20);
      expect(
        JSON.parse(String(graphqlCalls[2][1].body)).query.match(/\br\d+:/g)
      ).toHaveLength(5);
      expect(db.rows).toHaveLength(45);
    });

    it("splits a single repository with more than 50 PRs across bounded GraphQL batches", async () => {
      const db = createInMemorySupabase();
      const items = Array.from({ length: 120 }, (_, i) => ({
        number: i + 1,
        repository_url: "https://api.github.com/repos/vercel/next.js",
      }));

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 120,
            incomplete_results: false,
            items: items.slice(0, 100),
          })
        )
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 120,
            incomplete_results: false,
            items: items.slice(100),
          })
        );

      for (const prCount of [50, 50, 20]) {
        mocks.githubRequest.mockResolvedValueOnce(
          graphqlJsonResponse({
            data: {
              r0: makeRepoGraphqlNode(
                Array.from({ length: prCount }, (_, idx) => ({
                  mergedAt: `2026-11-${String((idx % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
                  mergedBy: "maintainer",
                })),
                { ownerLogin: "vercel", stars: 125000 }
              ),
            },
          })
        );
      }

      const count = await syncOpenSourceContributionsForUser(user, token, now);
      expect(count).toBe(1);
      // 2 Search pages + 3 GraphQL batches (50 + 50 + 20) + landed-PR Search
      expect(mocks.githubRequest).toHaveBeenCalledTimes(6);
      const graphqlCalls = mocks.githubRequest.mock.calls.slice(2, 5);
      expect(
        JSON.parse(String(graphqlCalls[0][1].body)).query.match(/\bpr\d+:/g)
      ).toHaveLength(50);
      expect(
        JSON.parse(String(graphqlCalls[1][1].body)).query.match(/\bpr\d+:/g)
      ).toHaveLength(50);
      expect(
        JSON.parse(String(graphqlCalls[2][1].body)).query.match(/\bpr\d+:/g)
      ).toHaveLength(20);
      expect(db.rows).toHaveLength(1);
      expect(db.rows[0].merged_prs).toBe(120);
    });

    it("aborts collection without touching the database when a later GraphQL batch fails", async () => {
      const existing = makeExistingRow();
      const db = createInMemorySupabase({ initialRows: [existing] });

      const items = Array.from({ length: 25 }, (_, i) => ({
        number: 1,
        repository_url: `https://api.github.com/repos/org-${i}/repo-${i}`,
      }));

      const batch1Data: Record<string, unknown> = {};
      for (let i = 0; i < 20; i++) {
        batch1Data[`r${i}`] = makeRepoGraphqlNode(
          [{ mergedAt: "2026-11-01T00:00:00.000Z", mergedBy: "maintainer" }],
          { ownerLogin: `org-${i}`, stars: 5000 }
        );
      }

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 25,
            incomplete_results: false,
            items,
          })
        )
        .mockResolvedValueOnce(graphqlJsonResponse({ data: batch1Data }))
        .mockResolvedValueOnce(new Response("Bad Gateway", { status: 502 }));

      await expect(
        syncOpenSourceContributionsForUser(user, token, now)
      ).rejects.toThrow("GitHub GraphQL API error: 502");

      expect(db.operations).toEqual([]);
      expect(db.rows).toEqual([existing]);
    });
  });

  describe("Database persistence and preservation", () => {
    it("does not trigger stale deletion when upsert fails and preserves existing rows", async () => {
      const existing = makeExistingRow();
      const db = createInMemorySupabase({
        initialRows: [existing],
        upsertError: { message: "unique/constraint write error" },
      });

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 1,
            incomplete_results: false,
            items: [
              {
                number: 10,
                repository_url: "https://api.github.com/repos/vercel/next.js",
              },
            ],
          })
        )
        .mockResolvedValueOnce(
          graphqlJsonResponse({
            data: {
              r0: makeRepoGraphqlNode(
                [
                  {
                    mergedAt: "2026-11-10T00:00:00.000Z",
                    mergedBy: "maintainer",
                  },
                ],
                { ownerLogin: "vercel", stars: 125000 }
              ),
            },
          })
        );

      await expect(
        syncOpenSourceContributionsForUser(user, token, now)
      ).rejects.toThrow("Failed to upsert open_source_contributions");

      expect(db.operations).toEqual(["upsert:user_id,repo"]);
      expect(db.rows).toEqual([existing]);
    });

    it("upserts new rows first and deletes only stale repositories", async () => {
      const stale = makeExistingRow({ repo: "stale/repo", owner: "stale" });
      const kept = makeExistingRow({
        repo: "pytorch/pytorch",
        owner: "pytorch",
        merged_prs: 1,
      });
      const otherUserRow = makeExistingRow({
        user_id: "user-2",
        repo: "stale/repo",
      });
      const db = createInMemorySupabase({
        initialRows: [stale, kept, otherUserRow],
      });

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 2,
            incomplete_results: false,
            items: [
              {
                number: 10,
                repository_url: "https://api.github.com/repos/pytorch/pytorch",
              },
              {
                number: 20,
                repository_url: "https://api.github.com/repos/vercel/next.js",
              },
            ],
          })
        )
        .mockResolvedValueOnce(
          graphqlJsonResponse({
            data: {
              r0: makeRepoGraphqlNode(
                [
                  {
                    mergedAt: "2026-11-15T00:00:00.000Z",
                    mergedBy: "maintainer",
                  },
                ],
                { ownerLogin: "pytorch", stars: 86000 }
              ),
              r1: makeRepoGraphqlNode(
                [
                  {
                    mergedAt: "2026-11-20T00:00:00.000Z",
                    mergedBy: "maintainer",
                  },
                ],
                { ownerLogin: "vercel", stars: 125000 }
              ),
            },
          })
        );

      const count = await syncOpenSourceContributionsForUser(user, token, now);
      expect(count).toBe(2);
      expect(db.operations).toEqual([
        "upsert:user_id,repo",
        "select",
        "delete:in:stale/repo",
      ]);
      expect(
        db.rows
          .filter((r) => r.user_id === "user-1")
          .map((r) => r.repo)
          .sort()
      ).toEqual(["pytorch/pytorch", "vercel/next.js"]);
      // Other user's rows are untouched
      expect(db.rows.some((r) => r.user_id === "user-2")).toBe(true);
    });

    it("surfaces stale-row deletion errors after successful upsert", async () => {
      const stale = makeExistingRow({ repo: "stale/repo", owner: "stale" });
      const db = createInMemorySupabase({
        initialRows: [stale],
        deleteError: { message: "delete timeout" },
      });

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 1,
            incomplete_results: false,
            items: [
              {
                number: 10,
                repository_url: "https://api.github.com/repos/vercel/next.js",
              },
            ],
          })
        )
        .mockResolvedValueOnce(
          graphqlJsonResponse({
            data: {
              r0: makeRepoGraphqlNode(
                [
                  {
                    mergedAt: "2026-11-20T00:00:00.000Z",
                    mergedBy: "maintainer",
                  },
                ],
                { ownerLogin: "vercel", stars: 125000 }
              ),
            },
          })
        );

      await expect(
        syncOpenSourceContributionsForUser(user, token, now)
      ).rejects.toThrow("Failed to delete stale open_source_contributions");

      expect(db.operations).toEqual([
        "upsert:user_id,repo",
        "select",
        "delete:in:stale/repo",
      ]);
      // Upserted contribution is preserved despite cleanup error
      expect(db.rows.some((r) => r.repo === "vercel/next.js")).toBe(true);
    });

    it("clears stale rows when GitHub Search returns a verified empty result", async () => {
      const existing = makeExistingRow();
      const otherUserRow = makeExistingRow({ user_id: "user-2" });
      const db = createInMemorySupabase({
        initialRows: [existing, otherUserRow],
      });

      mocks.githubRequest.mockResolvedValueOnce(
        searchJsonResponse({
          total_count: 0,
          incomplete_results: false,
          items: [],
        })
      );

      const count = await syncOpenSourceContributionsForUser(user, token, now);
      expect(count).toBe(0);
      expect(db.operations).toEqual(["delete:all"]);
      expect(db.rows).toEqual([otherUserRow]);
    });

    it("clears stale rows when all PRs are legitimately filtered out after successful collection", async () => {
      const existing = makeExistingRow();
      const db = createInMemorySupabase({ initialRows: [existing] });

      mocks.githubRequest
        .mockResolvedValueOnce(
          searchJsonResponse({
            total_count: 1,
            incomplete_results: false,
            items: [
              {
                number: 10,
                repository_url: "https://api.github.com/repos/small/repo",
              },
            ],
          })
        )
        .mockResolvedValueOnce(
          graphqlJsonResponse({
            data: {
              r0: makeRepoGraphqlNode(
                [
                  {
                    mergedAt: "2026-11-01T00:00:00.000Z",
                    mergedBy: "maintainer",
                  },
                ],
                { ownerLogin: "small", stars: 500 }
              ),
            },
          })
        );

      const count = await syncOpenSourceContributionsForUser(user, token, now);
      expect(count).toBe(0);
      expect(db.operations).toEqual(["delete:all"]);
      expect(db.rows).toEqual([]);
    });
  });
});

describe("bot-landed PRs", () => {
  const user = { id: "user-1", github_login: "octocat" };
  const token = "ghs_test_token";
  const now = new Date("2026-12-07T00:00:00.000Z");
  const closedAt = "2026-12-01T10:00:00Z";

  interface ClosedPrFixture {
    state?: string;
    merged?: boolean;
    closedBy: string | null;
    closer:
      | null
      | { type: "Commit"; author: string | null; coAuthors?: string[] }
      | { type: "PullRequest" };
  }

  interface SearchFixture {
    repo: string;
    number: number;
    labels?: string[];
  }

  interface Scenario {
    merged?: SearchFixture[];
    unmerged?: SearchFixture[];
    /** Stars per repo, answered by every GraphQL query that asks for it. */
    stars: Record<string, number>;
    closedPrs?: Record<string, ClosedPrFixture>;
    landedSearchResponse?: () => Response;
    landedGraphqlResponse?: () => Response;
  }

  function closedPrNode(fx: ClosedPrFixture | undefined) {
    if (!fx) return null;
    let closer: Record<string, unknown> | null = null;
    if (fx.closer?.type === "Commit") {
      closer = {
        __typename: "Commit",
        author: { user: fx.closer.author ? { login: fx.closer.author } : null },
        authors: {
          nodes: (fx.closer.coAuthors ?? []).map((login) => ({
            user: { login },
          })),
        },
      };
    } else if (fx.closer?.type === "PullRequest") {
      closer = { __typename: "PullRequest" };
    }
    return {
      state: fx.state ?? "CLOSED",
      merged: fx.merged ?? false,
      closedAt,
      author: { login: "octocat" },
      timelineItems: {
        nodes: [
          {
            actor: fx.closedBy === null ? null : { login: fx.closedBy },
            closer,
          },
        ],
      },
    };
  }

  function answerGraphql(query: string, sc: Scenario) {
    const data: Record<string, unknown> = {};
    const repos = [
      ...query.matchAll(
        /r(\d+): repository\(owner: "([^"]+)", name: "([^"]+)"\)/g
      ),
    ];
    repos.forEach((m, i) => {
      const segment = query.slice(
        m.index,
        i + 1 < repos.length ? repos[i + 1].index : query.length
      );
      const fullName = `${m[2]}/${m[3]}`;
      const stars = sc.stars[fullName];
      if (stars === undefined) {
        data[`r${m[1]}`] = null;
        return;
      }
      const node: Record<string, unknown> = {
        isPrivate: false,
        isFork: false,
        isArchived: false,
        stargazerCount: stars,
        owner: { login: m[2], __typename: "Organization" },
      };
      for (const pm of segment.matchAll(
        /pr(\d+): pullRequest\(number: (\d+)\)/g
      )) {
        node[`pr${pm[1]}`] = query.includes("timelineItems")
          ? closedPrNode(sc.closedPrs?.[`${fullName}#${pm[2]}`])
          : {
              mergedAt: "2026-11-01T00:00:00.000Z",
              mergedBy: { login: "maintainer" },
            };
      }
      data[`r${m[1]}`] = node;
    });
    return data;
  }

  /** Routes requests by URL and query; returns every GraphQL query sent. */
  function routeGitHub(sc: Scenario): string[] {
    const queries: string[] = [];
    mocks.githubRequest.mockImplementation(
      async (url: string, init?: RequestInit) => {
        if (url.includes("/search/issues")) {
          const q = new URL(url).searchParams.get("q") ?? "";
          const landed = q.includes("is:unmerged");
          if (landed && sc.landedSearchResponse) {
            return sc.landedSearchResponse();
          }
          const list = (landed ? sc.unmerged : sc.merged) ?? [];
          return searchJsonResponse({
            total_count: list.length,
            incomplete_results: false,
            items: list.map((pr) => ({
              number: pr.number,
              repository_url: `https://api.github.com/repos/${pr.repo}`,
              labels: (pr.labels ?? []).map((name) => ({ name })),
            })),
          });
        }
        const query = JSON.parse(String(init?.body)).query as string;
        queries.push(query);
        if (query.includes("timelineItems") && sc.landedGraphqlResponse) {
          return sc.landedGraphqlResponse();
        }
        return graphqlJsonResponse({ data: answerGraphql(query, sc) });
      }
    );
    return queries;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.githubRequest.mockReset();
    mocks.supabaseFrom.mockReset();
  });

  it("counts a PyTorch-style PR that a bot closed with the author's commit", async () => {
    const db = createInMemorySupabase();
    const queries = routeGitHub({
      unmerged: [{ repo: "pytorch/pytorch", number: 209361 }],
      stars: { "pytorch/pytorch": 98000 },
      closedPrs: {
        "pytorch/pytorch#209361": {
          closedBy: "pytorchmergebot",
          closer: { type: "Commit", author: "octocat" },
        },
      },
    });

    const count = await syncOpenSourceContributionsForUser(user, token, now);

    expect(count).toBe(1);
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({
      repo: "pytorch/pytorch",
      owner: "pytorch",
      stars: 98000,
      merged_prs: 1,
      first_merged_at: closedAt,
      last_merged_at: closedAt,
    });
    // One star lookup for the new repo, then one closed-PR check.
    expect(queries).toHaveLength(2);
    expect(queries[0]).not.toContain("pullRequest");
    expect(queries[1]).toContain("pullRequest(number: 209361)");
  });

  it("accepts the author from the closing commit's co-author list", async () => {
    const db = createInMemorySupabase();
    routeGitHub({
      unmerged: [{ repo: "pytorch/pytorch", number: 5 }],
      stars: { "pytorch/pytorch": 98000 },
      closedPrs: {
        "pytorch/pytorch#5": {
          closedBy: "pytorchmergebot",
          closer: {
            type: "Commit",
            author: "maintainer",
            coAuthors: ["maintainer", "OctoCat"],
          },
        },
      },
    });

    await syncOpenSourceContributionsForUser(user, token, now);

    expect(db.rows).toHaveLength(1);
    expect(db.rows[0].merged_prs).toBe(1);
  });

  it("counts a PR labelled Merged that a bot closed without a commit", async () => {
    const db = createInMemorySupabase();
    routeGitHub({
      unmerged: [{ repo: "pytorch/pytorch", number: 7, labels: ["Merged"] }],
      stars: { "pytorch/pytorch": 98000 },
      closedPrs: {
        "pytorch/pytorch#7": { closedBy: "pytorchmergebot", closer: null },
      },
    });

    await syncOpenSourceContributionsForUser(user, token, now);

    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({
      repo: "pytorch/pytorch",
      merged_prs: 1,
      last_merged_at: closedAt,
    });
  });

  it.each<{ label: string; labels?: string[]; pr: ClosedPrFixture }>([
    {
      label: "self-closed with a Merged label",
      labels: ["Merged"],
      pr: { closedBy: "octocat", closer: null },
    },
    {
      label: "self-closed by the author's own commit",
      pr: {
        closedBy: "OctoCat",
        closer: { type: "Commit", author: "octocat" },
      },
    },
    {
      label: "closed by someone else's commit",
      pr: {
        closedBy: "pytorchmergebot",
        closer: {
          type: "Commit",
          author: "maintainer",
          coAuthors: ["maintainer"],
        },
      },
    },
    {
      label: "closed by a bot with no closer (Gerrit-style)",
      pr: { closedBy: "gopherbot", closer: null },
    },
    {
      label: "closed by a superseding PR",
      pr: { closedBy: "maintainer", closer: { type: "PullRequest" } },
    },
    {
      label: "a label that only mentions merged",
      labels: ["not merged"],
      pr: { closedBy: "maintainer", closer: null },
    },
    {
      label: "reopened since",
      labels: ["Merged"],
      pr: { state: "OPEN", closedBy: "pytorchmergebot", closer: null },
    },
  ])("does not count a PR $label", async ({ labels, pr }) => {
    const db = createInMemorySupabase();
    routeGitHub({
      unmerged: [{ repo: "pytorch/pytorch", number: 9, labels }],
      stars: { "pytorch/pytorch": 98000 },
      closedPrs: { "pytorch/pytorch#9": pr },
    });

    const count = await syncOpenSourceContributionsForUser(user, token, now);

    expect(count).toBe(0);
    expect(db.rows).toEqual([]);
  });

  it("reuses merged-pass star data and never checks PRs in repos under 1,000 stars", async () => {
    const db = createInMemorySupabase();
    const queries = routeGitHub({
      merged: [
        { repo: "big/repo", number: 1 },
        { repo: "small/lib", number: 1 },
      ],
      unmerged: [
        { repo: "big/repo", number: 9 },
        { repo: "small/lib", number: 7, labels: ["Merged"] },
        { repo: "tiny/thing", number: 3, labels: ["Merged"] },
      ],
      stars: { "big/repo": 5000, "small/lib": 500, "tiny/thing": 10 },
      closedPrs: {
        "big/repo#9": {
          closedBy: "merge-bot",
          closer: { type: "Commit", author: "octocat" },
        },
        "small/lib#7": { closedBy: "merge-bot", closer: null },
        "tiny/thing#3": { closedBy: "merge-bot", closer: null },
      },
    });

    await syncOpenSourceContributionsForUser(user, token, now);

    // Merged-pass metadata, star lookup for the unknown repo, closed-PR check.
    expect(queries).toHaveLength(3);
    const [, starLookup, closedCheck] = queries;
    expect(starLookup).toContain('"tiny"');
    expect(starLookup).not.toContain('"big"');
    expect(starLookup).not.toContain('"small"');
    expect(closedCheck).toContain('"big"');
    expect(closedCheck).toContain("pullRequest(number: 9)");
    expect(closedCheck).not.toContain('"small"');
    expect(closedCheck).not.toContain('"tiny"');

    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({ repo: "big/repo", merged_prs: 2 });
  });

  it.each([
    {
      label: "the closed-PR GraphQL check returns 502",
      landedGraphqlResponse: () => new Response("Bad Gateway", { status: 502 }),
    },
    {
      label: "the closed-PR GraphQL check is rate limited",
      landedGraphqlResponse: () =>
        graphqlJsonResponse({
          data: null,
          errors: [{ type: "RATE_LIMITED", message: "rate limited" }],
        }),
    },
    {
      label: "the closed-PR Search fails",
      landedSearchResponse: () =>
        new Response("Internal Server Error", { status: 500 }),
    },
  ])(
    "still saves merged results when $label",
    async ({ landedGraphqlResponse, landedSearchResponse }) => {
      const consoleErrSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const db = createInMemorySupabase();
      routeGitHub({
        merged: [{ repo: "pytorch/pytorch", number: 1 }],
        unmerged: [{ repo: "pytorch/pytorch", number: 2 }],
        stars: { "pytorch/pytorch": 98000 },
        closedPrs: {
          "pytorch/pytorch#2": {
            closedBy: "pytorchmergebot",
            closer: { type: "Commit", author: "octocat" },
          },
        },
        landedGraphqlResponse,
        landedSearchResponse,
      });

      const count = await syncOpenSourceContributionsForUser(user, token, now);

      expect(count).toBe(1);
      expect(db.rows).toHaveLength(1);
      expect(db.rows[0]).toMatchObject({
        repo: "pytorch/pytorch",
        merged_prs: 1,
      });
      expect(consoleErrSpy).toHaveBeenCalledWith(
        expect.stringContaining("keeping merged results"),
        expect.anything()
      );
      consoleErrSpy.mockRestore();
    }
  );

  it("skips the closed-PR check once its deadline has passed", async () => {
    createInMemorySupabase();
    routeGitHub({
      merged: [{ repo: "pytorch/pytorch", number: 1 }],
      unmerged: [{ repo: "pytorch/pytorch", number: 2 }],
      stars: { "pytorch/pytorch": 98000 },
    });

    await syncOpenSourceContributionsForUser(user, token, now, Date.now() - 1);

    const searches = mocks.githubRequest.mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.includes("/search/issues"));
    expect(searches).toHaveLength(1);
    expect(searches[0]).not.toContain("unmerged");
  });

  describe("when the closed-PR check doesn't finish", () => {
    // Saved by an earlier sync whose closed-PR check confirmed the landed PRs.
    function storedRow(
      repo: string,
      mergedPrs: number,
      firstMergedAt = "2026-10-01T00:00:00.000Z"
    ): OpenSourceContributionRow {
      return {
        user_id: user.id,
        owner: repo.split("/")[0],
        owner_type: "Organization",
        repo,
        stars: 98000,
        merged_prs: mergedPrs,
        first_merged_at: firstMergedAt,
        last_merged_at: "2026-11-20T00:00:00.000Z",
        synced_at: "2026-12-06T00:00:00.000Z",
      };
    }

    const failingCheck = () => new Response("Bad Gateway", { status: 502 });

    beforeEach(() => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("keeps a repo whose PRs were all landed by a bot", async () => {
      const db = createInMemorySupabase({
        initialRows: [storedRow("pytorch/pytorch", 2)],
      });
      routeGitHub({
        unmerged: [
          { repo: "pytorch/pytorch", number: 2 },
          { repo: "pytorch/pytorch", number: 3 },
        ],
        stars: { "pytorch/pytorch": 98000 },
        landedGraphqlResponse: failingCheck,
      });

      await syncOpenSourceContributionsForUser(user, token, now);

      expect(db.rows).toHaveLength(1);
      expect(db.rows[0]).toMatchObject({
        repo: "pytorch/pytorch",
        merged_prs: 2,
      });
      expect(db.operations).not.toContain("delete:all");
    });

    it("keeps the landed PRs in a repo's count next to merged ones", async () => {
      const db = createInMemorySupabase({
        initialRows: [storedRow("pytorch/pytorch", 3)],
      });
      routeGitHub({
        merged: [{ repo: "pytorch/pytorch", number: 1 }],
        unmerged: [
          { repo: "pytorch/pytorch", number: 2 },
          { repo: "pytorch/pytorch", number: 3 },
        ],
        stars: { "pytorch/pytorch": 98000 },
        landedGraphqlResponse: failingCheck,
      });

      await syncOpenSourceContributionsForUser(user, token, now);

      expect(db.rows).toHaveLength(1);
      expect(db.rows[0]).toMatchObject({
        repo: "pytorch/pytorch",
        merged_prs: 3,
        first_merged_at: "2026-10-01T00:00:00.000Z",
        synced_at: now.toISOString(),
      });
    });

    it("keeps landed-only repos when the check runs out of time", async () => {
      const db = createInMemorySupabase({
        initialRows: [
          storedRow("pytorch/pytorch", 2),
          storedRow("vercel/next.js", 1),
        ],
      });
      routeGitHub({
        merged: [{ repo: "vercel/next.js", number: 7 }],
        unmerged: [{ repo: "pytorch/pytorch", number: 2 }],
        stars: { "pytorch/pytorch": 98000, "vercel/next.js": 130000 },
      });

      await syncOpenSourceContributionsForUser(
        user,
        token,
        now,
        Date.now() - 1
      );

      expect(db.rows.map((r) => r.repo).sort()).toEqual([
        "pytorch/pytorch",
        "vercel/next.js",
      ]);
      expect(db.rows.find((r) => r.repo === "pytorch/pytorch")).toMatchObject({
        merged_prs: 2,
      });
    });

    it("still removes stale repos once a later check finishes", async () => {
      const db = createInMemorySupabase({
        initialRows: [storedRow("pytorch/pytorch", 2)],
      });
      routeGitHub({
        merged: [{ repo: "vercel/next.js", number: 7 }],
        stars: { "vercel/next.js": 130000 },
      });

      await syncOpenSourceContributionsForUser(user, token, now);

      expect(db.rows.map((r) => r.repo)).toEqual(["vercel/next.js"]);
    });
  });
});

describe("isBotLandedPr", () => {
  const base = {
    state: "CLOSED",
    merged: false,
    closedAt: "2026-12-01T10:00:00Z",
    authorLogin: "octocat",
    closedBy: "merge-bot",
    closerType: null,
    closerCommitAuthors: [],
    labels: [],
  };

  it("matches the Merged label case-insensitively but exactly", () => {
    expect(isBotLandedPr("octocat", { ...base, labels: ["MERGED"] })).toBe(
      true
    );
    expect(
      isBotLandedPr("octocat", { ...base, labels: ["merged-upstream"] })
    ).toBe(false);
  });

  it("never counts a PR the author closed, under either rule", () => {
    expect(
      isBotLandedPr("octocat", {
        ...base,
        closedBy: "OctoCat",
        labels: ["Merged"],
      })
    ).toBe(false);
    expect(
      isBotLandedPr("octocat", {
        ...base,
        closedBy: "octocat",
        closerType: "Commit",
        closerCommitAuthors: ["octocat"],
      })
    ).toBe(false);
  });

  it("needs a known closer for the label rule", () => {
    expect(
      isBotLandedPr("octocat", { ...base, closedBy: null, labels: ["Merged"] })
    ).toBe(false);
  });

  it("ignores PRs by someone else and PRs GitHub reports as merged", () => {
    expect(
      isBotLandedPr("octocat", {
        ...base,
        authorLogin: "someone-else",
        labels: ["Merged"],
      })
    ).toBe(false);
    expect(
      isBotLandedPr("octocat", { ...base, merged: true, labels: ["Merged"] })
    ).toBe(false);
  });
});

describe("syncAllMembersOpenSourceContributions", () => {
  const now = new Date("2026-12-07T00:00:00.000Z");

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.githubRequest.mockReset();
    mocks.githubRequest.mockImplementation(async () => emptySearchResponse());
    mocks.supabaseFrom.mockReset();
    mocks.resolveServerGitHubToken.mockResolvedValue("ghs_server_token");
  });

  it("increments failedUsers on sync errors and syncedUsers on successes while preserving intact rows", async () => {
    const consoleErrSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const existingU1 = makeExistingRow({ user_id: "u1" });
    const db = createInMemorySupabase({
      initialRows: [existingU1],
      users: [
        { id: "u1", github_login: "alice", is_public: true },
        { id: "u2", github_login: "bob", is_public: true },
      ],
    });

    mocks.githubRequest
      // u1 fails during Search
      .mockResolvedValueOnce(new Response("Upstream Error", { status: 500 }))
      // u2 succeeds with empty contributions
      .mockResolvedValueOnce(
        searchJsonResponse({
          total_count: 0,
          incomplete_results: false,
          items: [],
        })
      );

    const summary = await syncAllMembersOpenSourceContributions(now, 25, null);

    expect(summary).toEqual({
      syncedUsers: 1,
      failedUsers: 1,
      nextCursor: null,
    });
    expect(db.rows).toEqual([existingU1]);
    consoleErrSpy.mockRestore();
  });

  it("stops batch early on GitHubRateLimitError and preserves cursor before the rate-limited user", async () => {
    const consoleWarnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => {});
    createInMemorySupabase({
      users: [
        { id: "u1", github_login: "alice", is_public: true },
        { id: "u2", github_login: "bob", is_public: true },
        { id: "u3", github_login: "carol", is_public: true },
      ],
    });

    mocks.githubRequest
      // u1 succeeds: merged Search, then landed-PR Search
      .mockResolvedValueOnce(emptySearchResponse())
      .mockResolvedValueOnce(emptySearchResponse())
      // u2 hits rate limit
      .mockRejectedValueOnce(
        new GitHubRateLimitError(new Date("2026-12-07T01:00:00.000Z"), 60)
      );

    const summary = await syncAllMembersOpenSourceContributions(now, 25, null);

    expect(summary).toEqual({
      syncedUsers: 1,
      failedUsers: 0,
      nextCursor: "u1",
      rateLimited: true,
      // The server said to wait a minute, so the caller can sleep and retry.
      retryAfterSeconds: 60,
    });
    expect(mocks.githubRequest).toHaveBeenCalledTimes(3);
    consoleWarnSpy.mockRestore();
  });

  it("leaves retryAfterSeconds off when the rate limit resets too far away to wait", async () => {
    const consoleWarnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => {});
    createInMemorySupabase({
      users: [{ id: "u1", github_login: "alice", is_public: true }],
    });

    // No retry-after header: the reset itself is an hour out.
    mocks.githubRequest.mockRejectedValueOnce(
      new GitHubRateLimitError(new Date("2026-12-07T01:00:00.000Z"))
    );

    const summary = await syncAllMembersOpenSourceContributions(now, 25, null);

    expect(summary.rateLimited).toBe(true);
    expect(summary.retryAfterSeconds).toBeUndefined();
    consoleWarnSpy.mockRestore();
  });

  it("keeps the cursor and reports noToken when no server token can be resolved", async () => {
    createInMemorySupabase({
      users: [
        { id: "u1", github_login: "alice", is_public: true },
        { id: "u2", github_login: "bob", is_public: true },
      ],
    });
    mocks.resolveServerGitHubToken.mockResolvedValue(undefined);

    const summary = await syncAllMembersOpenSourceContributions(now, 25, "u0");

    // Nobody was synced, so the cursor must not move past anyone.
    expect(summary).toEqual({
      syncedUsers: 0,
      failedUsers: 0,
      nextCursor: "u0",
      noToken: true,
    });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("stops at the deadline, keeps the cursor and reports hasMore", async () => {
    createInMemorySupabase({
      users: [
        { id: "u1", github_login: "alice", is_public: true },
        { id: "u2", github_login: "bob", is_public: true },
      ],
    });
    const nowSpy = vi.spyOn(Date, "now");
    // Before u1: in time. Before u2: past the deadline.
    nowSpy.mockReturnValueOnce(1_000).mockReturnValue(10_000);
    const summary = await syncAllMembersOpenSourceContributions(
      now,
      25,
      null,
      5_000
    );
    nowSpy.mockRestore();

    // Only two users and a batch of 25 would normally mean "reached the
    // end" (cursor null); stopping early must keep u1 so u2 runs next time.
    expect(summary).toEqual({
      syncedUsers: 1,
      failedUsers: 0,
      nextCursor: "u1",
      hasMore: true,
    });
    // u1's merged Search and landed-PR Search; u2 never starts.
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
  });

  it("throws when listing users returns a database error", async () => {
    const consoleErrSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: () => chain,
      gt: () => chain,
      then: <T>(
        resolve: (value: { data: null; error: { message: string } }) => T
      ) =>
        Promise.resolve(
          resolve({ data: null, error: { message: "connection timeout" } })
        ),
    };
    mocks.supabaseFrom.mockReturnValue(chain);

    await expect(
      syncAllMembersOpenSourceContributions(now, 25, "u0")
    ).rejects.toThrow("connection timeout");
    expect(mocks.githubRequest).not.toHaveBeenCalled();
    consoleErrSpy.mockRestore();
  });

  it("throws when listing users returns null data without an error", async () => {
    const consoleErrSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: () => chain,
      gt: () => chain,
      then: <T>(resolve: (value: { data: null; error: null }) => T) =>
        Promise.resolve(resolve({ data: null, error: null })),
    };
    mocks.supabaseFrom.mockReturnValue(chain);

    await expect(
      syncAllMembersOpenSourceContributions(now, 25, null)
    ).rejects.toThrow("Failed to list users for open-source sync");
    expect(mocks.githubRequest).not.toHaveBeenCalled();
    consoleErrSpy.mockRestore();
  });
});
