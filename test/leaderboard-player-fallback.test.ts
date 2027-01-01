/**
 * A failed GitHub lookup must not sink a player's rank. The search fallback
 * has no active days, streak, reviews or repositories, so falling back to it
 * dropped a near-top player ~400 points whenever their token was briefly
 * rate limited.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  store: new Map<string, unknown>(),
}));

vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/crypto", () => ({ decryptToken: vi.fn(() => "user-token") }));
vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: vi.fn(async (key: string) => mocks.store.get(key) ?? null),
  cacheGetMany: vi.fn(async (keys: string[]) =>
    keys.map((key) => mocks.store.get(key) ?? null)
  ),
  cacheSet: vi.fn(async (key: string, value: unknown) => {
    mocks.store.set(key, value);
  }),
  cacheDelete: vi.fn(),
  invalidateLeaderboardCache: vi.fn(),
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/supabase", () => {
  const query = (table: string) => {
    const chain: Record<string, unknown> = {};
    const result =
      table === "users"
        ? {
            data: [{ id: "u1", github_login: "brijesh", is_sponsor: false }],
            error: null,
          }
        : {
            data: [{ user_id: "u1", encrypted_token: "x", token_iv: "y" }],
            error: null,
          };
    for (const m of ["select", "eq", "in", "order"]) chain[m] = () => chain;
    chain.limit = () => Promise.resolve(result);
    chain.then = (resolve: (v: unknown) => void) => resolve(result);
    return chain;
  };
  return { supabaseAdmin: { from: query } };
});

const day = (n: number) =>
  new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

function contributions() {
  return {
    ok: true,
    json: async () => ({
      data: {
        user: {
          year: {
            contributionYears: [2026],
            contributionCalendar: {
              weeks: [
                {
                  contributionDays: Array.from({ length: 20 }, (_, i) => ({
                    date: day(i),
                    contributionCount: 2,
                  })),
                },
              ],
            },
          },
          period: {
            totalCommitContributions: 120,
            totalPullRequestContributions: 30,
            totalPullRequestReviewContributions: 40,
            totalRepositoriesWithContributedCommits: 9,
          },
        },
      },
    }),
  };
}

const failed = { ok: false, status: 429, json: async () => ({}) };
const searchCount = {
  ok: true,
  json: async () => ({ total_count: 100 }),
};

function auth(init?: { headers?: Record<string, string> }) {
  return init?.headers?.Authorization ?? "";
}

describe("leaderboard player stats when GitHub fails", () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.store.clear();
    mocks.githubRequest.mockReset();
    process.env.GITHUB_TOKEN = "shared-token";
  });

  it("retries with the shared token before giving up", async () => {
    mocks.githubRequest.mockImplementation(async (url: string, init) =>
      String(url).includes("/graphql")
        ? auth(init).includes("user-token")
          ? failed
          : contributions()
        : searchCount
    );
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const [entry] = (await buildLeaderboard({ period: "month" })).leaders
      .commits;
    expect(entry).toMatchObject({ activeDays: 20, reviews: 40, repos: 9 });
  });

  it("keeps the last good stats when every lookup fails", async () => {
    // A good build first...
    mocks.githubRequest.mockImplementation(async (url: string) =>
      String(url).includes("/graphql") ? contributions() : searchCount
    );
    let { buildLeaderboard } = await import("@/lib/leaderboard");
    const good = (await buildLeaderboard({ period: "month" })).leaders
      .commits[0];

    // ...then GitHub fails for both tokens.
    vi.resetModules();
    mocks.githubRequest.mockImplementation(async (url: string) =>
      String(url).includes("/graphql") ? failed : searchCount
    );
    ({ buildLeaderboard } = await import("@/lib/leaderboard"));
    const after = (await buildLeaderboard({ period: "month" })).leaders
      .commits[0];

    expect(after).toMatchObject({
      activeDays: good.activeDays,
      reviews: good.reviews,
      repos: good.repos,
      scoreV2: good.scoreV2,
    });
  });

  it("serves fresh saved stats without calling GitHub, even after a deploy", async () => {
    mocks.store.set("leaderboard:player:last-good:month:brijesh", {
      stats: {
        streak: 3,
        commits: 50,
        prs: 9,
        activeDays: 12,
        reviews: 4,
        repos: 5,
      },
      savedAt: Date.now(),
    });
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const [entry] = (await buildLeaderboard({ period: "month" })).leaders
      .commits;
    expect(entry).toMatchObject({ activeDays: 12, reviews: 4, repos: 5 });
    expect(
      mocks.githubRequest.mock.calls.filter(([url]) =>
        String(url).includes("/graphql")
      )
    ).toHaveLength(0);
  });

  it("reads every player's saved stats in one Redis command", async () => {
    const { cacheGet, cacheGetMany } = await import("@/lib/metrics-cache");
    vi.mocked(cacheGet).mockClear();
    vi.mocked(cacheGetMany).mockClear();
    mocks.store.set("leaderboard:player:last-good:month:brijesh", {
      stats: {
        streak: 3,
        commits: 50,
        prs: 9,
        activeDays: 12,
        reviews: 4,
        repos: 5,
      },
      savedAt: Date.now(),
    });
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    await buildLeaderboard({ period: "month" });
    expect(cacheGetMany).toHaveBeenCalledTimes(1);
    expect(cacheGetMany).toHaveBeenCalledWith([
      "leaderboard:player:last-good:month:brijesh",
    ]);
    expect(
      vi
        .mocked(cacheGet)
        .mock.calls.filter(([key]) => String(key).includes("last-good"))
    ).toHaveLength(0);
  });

  it("refreshes stale saved stats and keeps them if the refresh fails", async () => {
    mocks.store.set("leaderboard:player:last-good:month:brijesh", {
      stats: {
        streak: 3,
        commits: 50,
        prs: 9,
        activeDays: 12,
        reviews: 4,
        repos: 5,
      },
      savedAt: Date.now() - 8 * 60 * 60 * 1000,
    });
    mocks.githubRequest.mockImplementation(async (url: string) =>
      String(url).includes("/graphql") ? failed : searchCount
    );
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const [entry] = (await buildLeaderboard({ period: "month" })).leaders
      .commits;
    expect(mocks.githubRequest).toHaveBeenCalled();
    expect(entry).toMatchObject({ activeDays: 12, reviews: 4, repos: 5 });
  });

  it("keeps saved stats over the shared token's view when the player's own token fails", async () => {
    // The shared token can't see private repositories, so its counts for a
    // player with their own token run low.
    mocks.store.set("leaderboard:player:last-good:all:brijesh", {
      stats: {
        streak: 3,
        commits: 2560,
        prs: 332,
        activeDays: 221,
        reviews: 334,
        repos: 73,
      },
      savedAt: Date.now() - 8 * 60 * 60 * 1000,
    });
    mocks.githubRequest.mockImplementation(async (url: string, init) =>
      String(url).includes("/graphql")
        ? auth(init).includes("user-token")
          ? failed
          : contributions()
        : searchCount
    );
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const [entry] = (await buildLeaderboard({ period: "all" })).leaders.commits;
    expect(entry).toMatchObject({ commits: 2560, prs: 332, repos: 73 });
    expect(
      mocks.githubRequest.mock.calls.some(([, init]) =>
        auth(init).includes("shared-token")
      )
    ).toBe(false);
  });

  describe("when the player's own token keeps failing", () => {
    const HOUR = 60 * 60 * 1000;
    const savedStats = {
      streak: 7,
      commits: 900,
      prs: 12,
      activeDays: 7,
      reviews: 6,
      repos: 5,
    };

    async function build(
      period: "week" | "month" | "all",
      savedHoursAgo: number,
      sharedTokenReply: unknown = contributions()
    ) {
      mocks.store.set(`leaderboard:player:last-good:${period}:brijesh`, {
        stats: savedStats,
        savedAt: Date.now() - savedHoursAgo * HOUR,
      });
      mocks.githubRequest.mockImplementation(async (url: string, init) =>
        String(url).includes("/graphql")
          ? auth(init).includes("user-token")
            ? failed
            : sharedTokenReply
          : searchCount
      );
      const { buildLeaderboard } = await import("@/lib/leaderboard");
      return (await buildLeaderboard({ period })).leaders.commits[0];
    }

    it.each(["week", "month"] as const)(
      "keeps %s stats saved less than a day ago",
      async (period) => {
        expect(await build(period, 23)).toMatchObject(savedStats);
      }
    );

    it.each(["week", "month"] as const)(
      "replaces %s stats older than a day with public ones",
      async (period) => {
        expect(await build(period, 25)).toMatchObject({
          commits: 120,
          prs: 30,
          reviews: 40,
          repos: 9,
        });
      }
    );

    it("keeps lifetime totals however old they are", async () => {
      expect(await build("all", 13 * 24)).toMatchObject(savedStats);
    });

    it("keeps old week stats when the shared token fails too", async () => {
      expect(await build("week", 25, failed)).toMatchObject(savedStats);
    });
  });

  it("keeps saved lifetime totals when the all-time lookup fails", async () => {
    // The year's data loads but the per-year lifetime totals time out.
    mocks.store.set("leaderboard:player:last-good:all:brijesh", {
      stats: {
        streak: 3,
        commits: 1190,
        prs: 10,
        activeDays: 96,
        reviews: 0,
        repos: 19,
      },
      savedAt: Date.now() - 8 * 60 * 60 * 1000,
    });
    mocks.githubRequest.mockImplementation(
      async (url: string, init?: { body?: string }) =>
        String(url).includes("/graphql")
          ? String(init?.body).includes("LeaderboardAllTime")
            ? failed
            : contributions()
          : searchCount
    );
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const [entry] = (await buildLeaderboard({ period: "all" })).leaders.commits;
    // Not the last year's 120 commits passed off as lifetime.
    expect(entry).toMatchObject({ commits: 1190, prs: 10 });
  });

  it("sums every year for all-time totals when the lookup works", async () => {
    mocks.githubRequest.mockImplementation(
      async (url: string, init?: { body?: string }) =>
        String(url).includes("/graphql")
          ? String(init?.body).includes("LeaderboardAllTime")
            ? {
                ok: true,
                json: async () => ({
                  data: {
                    user: {
                      y2025: {
                        totalCommitContributions: 900,
                        totalPullRequestContributions: 5,
                        totalPullRequestReviewContributions: 1,
                      },
                      y2026: {
                        totalCommitContributions: 120,
                        totalPullRequestContributions: 30,
                        totalPullRequestReviewContributions: 40,
                      },
                    },
                  },
                }),
              }
            : contributions()
          : searchCount
    );
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const [entry] = (await buildLeaderboard({ period: "all" })).leaders.commits;
    expect(entry).toMatchObject({ commits: 1020, prs: 35, reviews: 41 });
  });

  it("only uses the search counts for a player never loaded before", async () => {
    mocks.githubRequest.mockImplementation(async (url: string) =>
      String(url).includes("/graphql") ? failed : searchCount
    );
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const [entry] = (await buildLeaderboard({ period: "month" })).leaders
      .commits;
    expect(entry).toMatchObject({ commits: 100, activeDays: 0, reviews: 0 });
  });

  it("doesn't look up again on the next build for a login GitHub can't find", async () => {
    // A deleted or renamed login: GraphQL finds nobody and /users answers 404.
    const notFound = { ok: false, status: 404, json: async () => ({}) };
    mocks.githubRequest.mockImplementation(async (url: string) =>
      String(url).includes("/graphql") ? failed : notFound
    );
    const lookups = () =>
      mocks.githubRequest.mock.calls.filter(([url]) =>
        String(url).includes("/users/")
      ).length;

    let { buildLeaderboard } = await import("@/lib/leaderboard");
    await buildLeaderboard({ period: "month" });
    const first = lookups();
    expect(first).toBeGreaterThan(0);

    vi.resetModules();
    ({ buildLeaderboard } = await import("@/lib/leaderboard"));
    const [entry] = (await buildLeaderboard({ period: "month" })).leaders
      .commits;

    expect(lookups()).toBe(first);
    expect(entry).toMatchObject({ commits: 0, prs: 0 });
  });

  it("never counts all of GitHub's commits for a deleted account", async () => {
    // With a date qualifier, commit search ignores an author it can't find
    // and counts every public commit since then: 452 million for one board.
    const notFound = { ok: false, status: 404, json: async () => ({}) };
    const allOfGitHub = {
      ok: true,
      json: async () => ({ total_count: 452117432 }),
    };
    mocks.githubRequest.mockImplementation(async (url: string) => {
      const u = String(url);
      if (u.includes("/graphql")) return failed;
      if (u.includes("/users/")) return notFound;
      return allOfGitHub;
    });
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    for (const period of ["week", "month"] as const) {
      const [entry] = (await buildLeaderboard({ period })).leaders.commits;
      expect(entry).toMatchObject({ commits: 0, prs: 0 });
    }
    expect(
      mocks.githubRequest.mock.calls.some(([url]) =>
        String(url).includes("/search/")
      )
    ).toBe(false);
  });

  it("doesn't search or keep zeros when the login check fails", async () => {
    mocks.githubRequest.mockImplementation(async (url: string) => {
      const u = String(url);
      if (u.includes("/graphql") || u.includes("/users/")) return failed;
      return searchCount;
    });
    let { buildLeaderboard } = await import("@/lib/leaderboard");
    const [first] = (await buildLeaderboard({ period: "month" })).leaders
      .commits;
    expect(first).toMatchObject({ commits: 0, prs: 0 });
    expect(
      mocks.githubRequest.mock.calls.some(([url]) =>
        String(url).includes("/search/")
      )
    ).toBe(false);

    // GitHub answers by the next build: the real counts, not kept zeros.
    vi.resetModules();
    mocks.githubRequest.mockImplementation(async (url: string) =>
      String(url).includes("/graphql") ? failed : searchCount
    );
    ({ buildLeaderboard } = await import("@/lib/leaderboard"));
    const [entry] = (await buildLeaderboard({ period: "month" })).leaders
      .commits;
    expect(entry).toMatchObject({ commits: 100, prs: 100 });
  });

  it.each([
    ["is rate limited", async () => failed],
    [
      "can't be reached",
      async () => {
        throw new Error("fetch failed");
      },
    ],
  ])(
    "doesn't keep zeros for a new player when the search %s",
    async (_, search) => {
      mocks.githubRequest.mockImplementation(async (url: string) =>
        String(url).includes("/graphql") ? failed : search()
      );
      let { buildLeaderboard } = await import("@/lib/leaderboard");
      await buildLeaderboard({ period: "month" });

      // Search answers again by the next build.
      vi.resetModules();
      mocks.githubRequest.mockImplementation(async (url: string) =>
        String(url).includes("/graphql") ? failed : searchCount
      );
      ({ buildLeaderboard } = await import("@/lib/leaderboard"));
      const [entry] = (await buildLeaderboard({ period: "month" })).leaders
        .commits;

      expect(entry).toMatchObject({ commits: 100, prs: 100 });
    }
  );
});
