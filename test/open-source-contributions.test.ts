import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  getUserByUsername: vi.fn(),
  supabaseFrom: vi.fn(),
  resolveServerGitHubToken: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
  getUserByUsername: mocks.getUserByUsername,
}));

vi.mock("@/lib/github-app", () => ({
  resolveServerGitHubToken: mocks.resolveServerGitHubToken,
}));

import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import {
  aggregateOpenSourceContributions,
  groupContributionsByOwner,
  getOpenSourceContributionsForUser,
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

describe("getOpenSourceContributionsForUser visibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.supabaseFrom.mockReset();
  });

  function mockContributionRows(rows: Array<Record<string, unknown>>) {
    const order = vi.fn().mockResolvedValue({ data: rows, error: null });
    const eq = vi.fn(() => ({ order }));
    const select = vi.fn(() => ({ eq }));
    mocks.supabaseFrom.mockReturnValueOnce({ select });
  }

  it("keeps the widget visible when opensource is missing from public_widgets", async () => {
    mocks.getUserByUsername.mockResolvedValueOnce({
      id: "user-1",
      github_login: "octocat",
      public_widgets: ["streak", "contributions"],
    });
    mockContributionRows([]);

    await expect(getOpenSourceContributionsForUser("octocat")).resolves.toEqual(
      { isMember: true, hidden: false, owners: [] }
    );
    expect(mocks.supabaseFrom).toHaveBeenCalledWith(
      "open_source_contributions"
    );
  });

  it("honors the legacy object form when the open-source widget is disabled", async () => {
    mocks.getUserByUsername.mockResolvedValueOnce({
      id: "user-1",
      github_login: "octocat",
      public_widgets: { opensource: false },
    });

    await expect(getOpenSourceContributionsForUser("octocat")).resolves.toEqual(
      { isMember: true, hidden: true, owners: [] }
    );
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
  });

  it("returns contributions when public_widgets includes the open-source widget", async () => {
    mocks.getUserByUsername.mockResolvedValueOnce({
      id: "user-1",
      github_login: "octocat",
      public_widgets: ["streak", "opensource"],
    });
    const rows = [
      {
        owner: "pytorch",
        owner_type: "Organization",
        repo: "pytorch/pytorch",
        stars: 85000,
        merged_prs: 2,
        first_merged_at: "2026-10-01T00:00:00.000Z",
        last_merged_at: "2026-11-01T00:00:00.000Z",
      },
    ];
    mockContributionRows(rows);

    const result = await getOpenSourceContributionsForUser("octocat");

    expect(result).toMatchObject({ isMember: true, hidden: false });
    expect(result.owners).toHaveLength(1);
    expect(mocks.supabaseFrom).toHaveBeenCalledWith(
      "open_source_contributions"
    );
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
                .map((r) => ({ repo: r.repo })),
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
      // 2 Search pages + 3 GraphQL batches (50 + 50 + 25)
      expect(mocks.githubRequest).toHaveBeenCalledTimes(5);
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
      // 1 Search request + 3 GraphQL batch requests
      expect(mocks.githubRequest).toHaveBeenCalledTimes(4);

      const graphqlCalls = mocks.githubRequest.mock.calls.slice(1);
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
      // 2 Search pages + 3 GraphQL batches (50 + 50 + 20)
      expect(mocks.githubRequest).toHaveBeenCalledTimes(5);
      const graphqlCalls = mocks.githubRequest.mock.calls.slice(2);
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

describe("syncAllMembersOpenSourceContributions", () => {
  const now = new Date("2026-12-07T00:00:00.000Z");

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.githubRequest.mockReset();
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
      // u1 succeeds
      .mockResolvedValueOnce(
        searchJsonResponse({
          total_count: 0,
          incomplete_results: false,
          items: [],
        })
      )
      // u2 hits rate limit
      .mockRejectedValueOnce(
        new GitHubRateLimitError(new Date("2026-12-07T01:00:00.000Z"), 60)
      );

    const summary = await syncAllMembersOpenSourceContributions(now, 25, null);

    expect(summary).toEqual({
      syncedUsers: 1,
      failedUsers: 0,
      nextCursor: "u1",
    });
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
    consoleWarnSpy.mockRestore();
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
    mocks.githubRequest.mockResolvedValue(
      searchJsonResponse({
        total_count: 0,
        incomplete_results: false,
        items: [],
      })
    );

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
    expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
  });
});
