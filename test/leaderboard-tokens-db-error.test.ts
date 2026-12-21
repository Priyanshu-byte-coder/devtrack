/**
 * A failed user_tokens read must not make every player look like one with
 * no token of their own. The shared token can't see private-repo work, so
 * its public-only stats would be saved over each player's last good ones.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  store: new Map<string, unknown>(),
  tokensRead: vi.fn(),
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
    const result = () =>
      table === "users"
        ? Promise.resolve({
            data: [{ id: "u1", github_login: "brijesh", is_sponsor: false }],
            error: null,
          })
        : mocks.tokensRead();
    for (const m of ["select", "eq", "in", "order"]) chain[m] = () => chain;
    chain.limit = () => result();
    chain.then = (
      resolve: (v: unknown) => unknown,
      reject: (e: unknown) => unknown
    ) => result().then(resolve, reject);
    return chain;
  };
  return { supabaseAdmin: { from: query } };
});

const LAST_GOOD_KEY = "leaderboard:player:last-good:all:brijesh";

// Stats fetched with the player's own token, private repositories included,
// and due for a refresh.
const saved = {
  stats: {
    streak: 3,
    commits: 2560,
    prs: 332,
    activeDays: 221,
    reviews: 334,
    repos: 73,
  },
  savedAt: Date.now() - 8 * 60 * 60 * 1000,
};

const day = (n: number) =>
  new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

function contributions(commits: number) {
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
            totalCommitContributions: commits,
            totalPullRequestContributions: 30,
            totalPullRequestReviewContributions: 40,
            totalRepositoriesWithContributedCommits: 9,
          },
        },
      },
    }),
  };
}

const searchCount = { ok: true, json: async () => ({ total_count: 100 }) };

function auth(init?: { headers?: Record<string, string> }) {
  return init?.headers?.Authorization ?? "";
}

const sharedTokenCalls = () =>
  mocks.githubRequest.mock.calls.filter(([, init]) =>
    auth(init).includes("shared-token")
  );

describe("leaderboard rebuild when the user_tokens read fails", () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.store.clear();
    mocks.store.set(LAST_GOOD_KEY, saved);
    mocks.githubRequest.mockReset();
    mocks.tokensRead.mockReset();
    process.env.GITHUB_TOKEN = "shared-token";
    // The player's own token sees 2,560 commits; the shared one only the
    // 1,775 in public repositories.
    mocks.githubRequest.mockImplementation(async (url: string, init) =>
      String(url).includes("/graphql")
        ? contributions(auth(init).includes("user-token") ? 2560 : 1775)
        : searchCount
    );
  });

  it("refreshes a player's stats with their own token", async () => {
    mocks.tokensRead.mockResolvedValue({
      data: [{ user_id: "u1", encrypted_token: "x", token_iv: "y" }],
      error: null,
    });

    const { buildLeaderboard } = await import("@/lib/leaderboard");
    await buildLeaderboard({ period: "all" });

    expect(
      mocks.githubRequest.mock.calls.some(([, init]) =>
        auth(init).includes("user-token")
      )
    ).toBe(true);
    expect(sharedTokenCalls()).toHaveLength(0);
  });

  it("fails the rebuild instead of ranking players by the shared token's view", async () => {
    mocks.tokensRead.mockResolvedValue({
      data: null,
      error: { message: "canceling statement due to statement timeout" },
    });

    const { buildLeaderboard } = await import("@/lib/leaderboard");

    await expect(buildLeaderboard({ period: "all" })).rejects.toThrow();
  });

  it("keeps the player's last good stats", async () => {
    mocks.tokensRead.mockResolvedValue({
      data: null,
      error: { message: "canceling statement due to statement timeout" },
    });

    const { buildLeaderboard } = await import("@/lib/leaderboard");
    await buildLeaderboard({ period: "all" }).catch(() => null);

    expect(mocks.store.get(LAST_GOOD_KEY)).toBe(saved);
    expect(sharedTokenCalls()).toHaveLength(0);
  });
});
