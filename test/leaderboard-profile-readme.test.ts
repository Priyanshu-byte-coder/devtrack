/**
 * Commits to a player's profile README (`login/login`) are showcase edits,
 * often from a scheduled "update my README" workflow. They must not count as
 * coding: not as commits or a repository on the week/month boards, and a day
 * with only README commits must not keep a streak alive.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { commitCollections } from "./contribution-collections-shim";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  users: [] as Array<{ id: string; github_login: string; is_sponsor: boolean }>,
}));

vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/crypto", () => ({ decryptToken: vi.fn(() => null) }));
vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: vi.fn(),
  cacheGetMany: vi.fn(async (keys: string[]) => keys.map(() => null)),
  cacheSet: vi.fn(),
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
        ? { data: mocks.users, error: null }
        : { data: [], error: null };
    for (const m of ["select", "eq", "in", "order"]) chain[m] = () => chain;
    chain.limit = () => Promise.resolve(result);
    chain.then = (resolve: (v: unknown) => void) => resolve(result);
    return chain;
  };
  return { supabaseAdmin: { from: query } };
});

const today = new Date();
const daysAgo = (n: number) =>
  new Date(today.getTime() - n * 86400000).toISOString().slice(0, 10);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

type Player = {
  /** date → all contributions that day (what the calendar shows) */
  calendar: Record<string, number>;
  /** date → commits to login/login that day */
  readme: Record<string, number>;
  /** repositories with more commits than the README, one a day */
  busierRepos?: number;
  /** period totals as GitHub reports them, README included */
  commits: number;
  prs: number;
  repos: number;
};

const players: Record<string, Player> = {
  // A scheduled job commits to the README 5 times a day, every day.
  readmebot: {
    calendar: Object.fromEntries(range(40).map((i) => [daysAgo(i), 5])),
    readme: Object.fromEntries(range(40).map((i) => [daysAgo(i), 5])),
    commits: 150,
    prs: 0,
    repos: 1,
  },
  // Codes every day for 20 days, touches the README now and then: once on a
  // coding day, and once on a day with nothing else.
  editor: {
    calendar: {
      ...Object.fromEntries(range(20).map((i) => [daysAgo(i), 3])),
      [daysAgo(3)]: 4,
      [daysAgo(25)]: 2,
    },
    readme: { [daysAgo(3)]: 1, [daysAgo(25)]: 2 },
    commits: 63,
    prs: 4,
    repos: 4,
  },
  // Never touches a README.
  coder: {
    calendar: Object.fromEntries(range(12).map((i) => [daysAgo(i), 3])),
    readme: {},
    commits: 36,
    prs: 4,
    repos: 3,
  },
  // Codes in 12 repositories, so the README is only their 13th busiest. The
  // last five days were README commits and nothing else.
  manyrepos: {
    calendar: {
      ...Object.fromEntries(range(5).map((i) => [daysAgo(i), 1])),
      ...Object.fromEntries(range(10).map((i) => [daysAgo(i + 5), 12])),
    },
    readme: Object.fromEntries(range(5).map((i) => [daysAgo(i), 1])),
    busierRepos: 12,
    commits: 125,
    prs: 0,
    repos: 13,
  },
  // A year of daily README commits. The only coding was 200 to 209 days ago.
  yearbot: {
    calendar: {
      ...Object.fromEntries(range(365).map((i) => [daysAgo(i), 1])),
      ...Object.fromEntries(range(10).map((i) => [daysAgo(i + 200), 4])),
    },
    readme: Object.fromEntries(range(365).map((i) => [daysAgo(i), 1])),
    commits: 395,
    prs: 0,
    repos: 2,
  },
};

function respond(
  login: string,
  query: string,
  variables: Record<string, unknown>
) {
  const p = players[login];
  if (query.includes("LeaderboardAllTime")) {
    return {
      ok: true,
      json: async () => ({
        data: {
          user: {
            y2026: {
              totalCommitContributions: p.commits,
              totalPullRequestContributions: p.prs,
              totalPullRequestReviewContributions: 0,
            },
          },
        },
      }),
    };
  }
  const { year, ...collections } = commitCollections(query, variables, {
    ...Object.fromEntries(
      range(p.busierRepos ?? 0).map((repo) => [
        `${login}/app-${repo}`,
        Object.fromEntries(range(10).map((i) => [daysAgo(i + 5), 1])),
      ])
    ),
    // GitHub keeps the owner's casing; matching ignores it.
    [`${login.toUpperCase()}/${login}`]: p.readme,
  });
  return {
    ok: true,
    json: async () => ({
      data: {
        user: {
          ...collections,
          year: {
            ...year,
            contributionYears: [2026],
            contributionCalendar: {
              weeks: [
                {
                  contributionDays: Object.entries(p.calendar).map(
                    ([date, contributionCount]) => ({
                      date,
                      contributionCount,
                    })
                  ),
                },
              ],
            },
          },
          period: {
            totalCommitContributions: p.commits,
            totalPullRequestContributions: p.prs,
            totalPullRequestReviewContributions: 0,
            totalRepositoriesWithContributedCommits: p.repos,
          },
        },
      },
    }),
  };
}

beforeEach(() => {
  vi.resetModules();
  process.env.GITHUB_TOKEN = "test-token";
  mocks.users = Object.keys(players).map((login) => ({
    id: `u-${login}`,
    github_login: login,
    is_sponsor: false,
  }));
  mocks.githubRequest.mockReset();
  mocks.githubRequest.mockImplementation(
    async (_url: string, init: { body: string }) => {
      const { query, variables } = JSON.parse(init.body);
      return respond(variables.login, query, variables);
    }
  );
});

async function board(period: "week" | "month" | "all") {
  const { buildLeaderboard } = await import("@/lib/leaderboard");
  const payload = await buildLeaderboard({ period });
  const by = (login: string) =>
    payload.leaders.commits.find((e) => e.username === login)!;
  return { payload, by };
}

describe("profileReadmeCommits", () => {
  it("sums README commits per day and ignores every other repository", async () => {
    const { profileReadmeCommits } = await import("@/lib/leaderboard");
    const byDay = profileReadmeCommits("Alice", [
      {
        repository: { nameWithOwner: "alice/alice" },
        contributions: {
          totalCount: 3,
          nodes: [
            { occurredAt: "2026-12-01T08:00:00Z", commitCount: 2 },
            { occurredAt: "2026-12-02T08:00:00Z", commitCount: 1 },
          ],
        },
      },
      {
        repository: { nameWithOwner: "alice/alice-website" },
        contributions: {
          totalCount: 9,
          nodes: [{ occurredAt: "2026-12-01T08:00:00Z", commitCount: 9 }],
        },
      },
    ]);
    expect(Object.fromEntries(byDay)).toEqual({
      "2026-12-01": 2,
      "2026-12-02": 1,
    });
  });

  it("is empty when there is no README repo or no repository data", async () => {
    const { profileReadmeCommits } = await import("@/lib/leaderboard");
    expect(profileReadmeCommits("alice", undefined).size).toBe(0);
    expect(
      profileReadmeCommits("alice", [
        {
          repository: { nameWithOwner: "someone/alice" },
          contributions: {
            totalCount: 1,
            nodes: [{ occurredAt: "2026-12-01T08:00:00Z", commitCount: 1 }],
          },
        },
      ]).size
    ).toBe(0);
  });
});

describe("buildLeaderboard and profile README commits", () => {
  it("a README-only streak is no streak, and its commits and repo don't count", async () => {
    const { by } = await board("month");
    expect(by("readmebot")).toMatchObject({
      streak: 0,
      activeDays: 0,
      commits: 0,
      repos: 0,
    });
  });

  it("an occasional README edit only loses the README itself", async () => {
    const { by } = await board("month");
    // The coding day with a README commit still counts; the README-only day
    // 25 days ago doesn't. One README commit and the README repo come off.
    expect(by("editor")).toMatchObject({
      streak: 20,
      activeDays: 20,
      commits: 60,
      repos: 3,
    });
  });

  it("players who never touch a README are unchanged", async () => {
    const { by } = await board("month");
    expect(by("coder")).toMatchObject({
      streak: 12,
      activeDays: 12,
      commits: 36,
      repos: 3,
    });
  });

  it("finds the README outside a player's ten busiest repositories (#5512)", async () => {
    const { by } = await board("month");
    expect(by("manyrepos")).toMatchObject({
      streak: 0,
      activeDays: 10,
      commits: 120,
      repos: 12,
    });
  });

  it("drops README-only days older than the newest 100 (#5512)", async () => {
    const { by } = await board("all");
    expect(by("yearbot")).toMatchObject({ streak: 0, activeDays: 10 });
  });

  it("the README bot no longer tops the streak board or outscores real coders", async () => {
    const { payload, by } = await board("month");
    expect(payload.leaders.streak[0].username).toBe("editor");
    expect(by("readmebot").streak).toBe(0);
    expect(by("coder").scoreV2!).toBeGreaterThan(by("readmebot").scoreV2!);
  });

  it("all time keeps lifetime commits, so XP never goes down, but still fixes the streak", async () => {
    const { by } = await board("all");
    expect(by("readmebot").commits).toBe(150);
    expect(by("readmebot").streak).toBe(0);
    expect(by("editor").commits).toBe(63);
  });

  it("asks for the README days in the same request: no extra API calls", async () => {
    await board("month");
    // One GraphQL request per player, exactly as before.
    expect(mocks.githubRequest).toHaveBeenCalledTimes(
      Object.keys(players).length
    );
    const { query } = JSON.parse(mocks.githubRequest.mock.calls[0][1].body);
    expect(query).toContain("commitContributionsByRepository");
  });
});
