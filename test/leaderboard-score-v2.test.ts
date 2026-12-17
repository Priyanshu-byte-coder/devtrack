/**
 * Score v2 runs alongside the legacy score: every entry gets scoreV2 and a
 * tier, but rankings must not change until the cutover.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  TIER_THRESHOLDS,
  scoreCohort,
  scoreInCohort,
} from "@/lib/gamification/scoring";
import { activityStatsOf, planNextTier } from "@/lib/gamification/tier-plan";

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

type Profile = {
  days: string[];
  commits: number;
  prs: number;
  reviews: number;
  repos: number;
  /** Each PR's outcome in the period; null for one that isn't merged. */
  outcomes?: Array<Outcome | null>;
};

type Actor = { __typename: "User" | "Bot"; login: string };
type Outcome = {
  mergedBy: Actor | null;
  approvedBy?: Actor[];
  /** GitHub returned no reviews connection at all. */
  noReviews?: boolean;
};
const user = (login: string): Actor => ({ __typename: "User", login });
const bot = (login: string): Actor => ({ __typename: "Bot", login });

function graphqlResponse(
  profile: Profile,
  prOutcomes = false,
  hasNextPage = false
) {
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
                  contributionDays: profile.days.map((date) => ({
                    date,
                    contributionCount: 1,
                  })),
                },
              ],
            },
          },
          period: {
            totalCommitContributions: profile.commits,
            totalPullRequestContributions: profile.prs,
            totalPullRequestReviewContributions: profile.reviews,
            totalRepositoriesWithContributedCommits: profile.repos,
            ...(prOutcomes && profile.outcomes
              ? {
                  pullRequestContributions: {
                    pageInfo: {
                      hasNextPage,
                      endCursor: hasNextPage ? "next" : null,
                    },
                    nodes: profile.outcomes.map((outcome) => ({
                      pullRequest: {
                        merged: outcome !== null,
                        mergedBy: outcome?.mergedBy ?? null,
                        reviews: outcome?.noReviews
                          ? null
                          : {
                              nodes: (outcome?.approvedBy ?? []).map(
                                (author) => ({ author })
                              ),
                            },
                      },
                    })),
                  },
                }
              : {}),
          },
        },
      },
    }),
  };
}

/** The all-time board's second query: per-year totals. */
function allTimeResponse(profile: Profile) {
  return {
    ok: true,
    json: async () => ({
      data: {
        user: {
          y2026: {
            totalCommitContributions: profile.commits,
            totalPullRequestContributions: profile.prs,
            totalPullRequestReviewContributions: profile.reviews,
          },
        },
      },
    }),
  };
}

const today = new Date();
const daysAgo = (n: number) =>
  new Date(today.getTime() - n * 86400000).toISOString().slice(0, 10);

const profiles: Record<string, Profile> = {
  // Many commits, nothing else: the legacy score loves this.
  spammer: { days: [daysAgo(1)], commits: 300, prs: 0, reviews: 0, repos: 1 },
  // Fewer commits but active most days, with PRs and reviews across repos.
  steady: {
    days: Array.from({ length: 20 }, (_, i) => daysAgo(i)),
    commits: 60,
    prs: 12,
    reviews: 10,
    repos: 6,
  },
};

describe("buildLeaderboard with score v2", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.GITHUB_TOKEN = "test-token";
    mocks.users = [
      { id: "u-spam", github_login: "spammer", is_sponsor: false },
      { id: "u-steady", github_login: "steady", is_sponsor: false },
    ];
    mocks.githubRequest.mockImplementation(
      async (_url: string, init: { body: string }) => {
        const { query, variables } = JSON.parse(init.body);
        const profile = profiles[variables.login];
        // The all-time board asks for per-year totals in a second query.
        if (query.includes("LeaderboardAllTime"))
          return allTimeResponse(profile);
        return graphqlResponse(profile, variables.prOutcomes);
      }
    );
  });

  it("adds scoreV2, a tier and the new activity fields to every entry", async () => {
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const payload = await buildLeaderboard({ period: "month" });

    for (const entry of payload.leaders.commits) {
      expect(entry.scoreV2).toBeGreaterThanOrEqual(0);
      expect(entry.scoreV2).toBeLessThanOrEqual(1000);
      expect(entry.tier).toMatch(
        /^(bronze|silver|gold|platinum|diamond|legend)$/
      );
    }
    const steady = payload.leaders.commits.find(
      (e) => e.username === "steady"
    )!;
    expect(steady.activeDays).toBe(20);
    expect(steady.reviews).toBe(10);
    expect(steady.repos).toBe(6);
  });

  it("scores the steady contributor above the commit spammer under v2", async () => {
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const payload = await buildLeaderboard({ period: "month" });
    const by = (name: string) =>
      payload.leaders.commits.find((e) => e.username === name)!;
    expect(by("steady").scoreV2!).toBeGreaterThan(by("spammer").scoreV2!);
    // ...while the legacy score, still used for ranking, prefers the spammer.
    expect(by("spammer").score).toBeGreaterThan(by("steady").score);
  });

  it("does not change rankings yet: the commits board still ranks by commits", async () => {
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const payload = await buildLeaderboard({ period: "month" });
    expect(payload.leaders.commits.map((e) => e.username)).toEqual([
      "spammer",
      "steady",
    ]);
  });

  it("only attaches XP and level on the all-time board", async () => {
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const month = await buildLeaderboard({ period: "month" });
    expect(month.leaders.commits[0].xp).toBeUndefined();

    const all = await buildLeaderboard({ period: "all" });
    const steady = all.leaders.commits.find((e) => e.username === "steady")!;
    // 60 commits x10 + 12 PRs x40 + 10 reviews x15
    expect(steady.xp).toBe(600 + 480 + 150);
    expect(steady.level).toBeGreaterThan(1);
  });

  it("ranks every player, not just the first fifty", async () => {
    mocks.users = Array.from({ length: 60 }, (_, i) => ({
      id: `u-${i}`,
      github_login: i % 2 ? "steady" : "spammer",
      is_sponsor: false,
    }));
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const payload = await buildLeaderboard({ period: "month" });
    for (const board of Object.values(payload.leaders)) {
      expect(board).toHaveLength(60);
      expect(board.at(-1)!.rank).toBe(60);
    }
  });

  it("never has more GitHub requests in flight than the concurrency limit", async () => {
    mocks.users = Array.from({ length: 30 }, (_, i) => ({
      id: `u-${i}`,
      github_login: "steady",
      is_sponsor: false,
    }));
    let inFlight = 0;
    let peak = 0;
    mocks.githubRequest.mockImplementation(async () => {
      peak = Math.max(peak, ++inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight--;
      return graphqlResponse(profiles.steady);
    });
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    await buildLeaderboard({ period: "month" });
    // LEADERBOARD_USER_CONCURRENCY defaults to 5.
    expect(peak).toBeLessThanOrEqual(5);
    expect(peak).toBeGreaterThan(1);
  });
});

describe("score v2 impact from merged PRs", () => {
  // Same activity except for what happened to their 8 PRs.
  const base = {
    days: Array.from({ length: 5 }, (_, i) => daysAgo(i)),
    commits: 20,
    prs: 8,
    reviews: 0,
    repos: 3,
  };
  const all = (outcome: Outcome | null) => Array(base.prs).fill(outcome);
  const outcomes: Record<string, Profile> = {
    // Merged by a maintainer of another project.
    accepted: { ...base, outcomes: all({ mergedBy: user("maintainer") }) },
    // Merged by a bot, but a reviewer approved it first.
    approved: {
      ...base,
      outcomes: all({
        mergedBy: bot("mergify"),
        approvedBy: [user("reviewer")],
      }),
    },
    // Merged by the player; login case differs from GitHub's.
    selfmerged: { ...base, outcomes: all({ mergedBy: user("SelfMerged") }) },
    // Merged by the player's own bot, approved by an Actions workflow.
    botmerged: {
      ...base,
      outcomes: all({
        mergedBy: bot("mergify"),
        approvedBy: [bot("github-actions")],
      }),
    },
    // Opened and left open.
    unmerged: { ...base, outcomes: all(null) },
    // Bot-merged, and GitHub sent no reviews: reduced credit, refresh kept.
    noreviews: {
      ...base,
      outcomes: all({ mergedBy: bot("mergify"), noReviews: true }),
    },
  };
  // Only joins the all-time test, to show opened PRs still count there.
  const noPrs: Profile = { ...base, prs: 0 };
  const calls: Array<{ query: string; prOutcomes: unknown }> = [];

  beforeEach(() => {
    vi.resetModules();
    process.env.GITHUB_TOKEN = "test-token";
    calls.length = 0;
    mocks.users = Object.keys(outcomes).map((login) => ({
      id: `u-${login}`,
      github_login: login,
      is_sponsor: false,
    }));
    mocks.githubRequest.mockImplementation(
      async (_url: string, init: { body: string }) => {
        const { query, variables } = JSON.parse(init.body);
        const profile = outcomes[variables.login] ?? noPrs;
        if (query.includes("LeaderboardAllTime"))
          return allTimeResponse(profile);
        calls.push({ query, prOutcomes: variables.prOutcomes });
        return graphqlResponse(profile, variables.prOutcomes);
      }
    );
  });

  const scores = async (period: "week" | "month" | "all") => {
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const payload = await buildLeaderboard({ period });
    return Object.fromEntries(
      payload.leaders.prs.map((e) => [e.username, e.scoreV2!])
    );
  };

  it("asks for each PR's merger and approvals on the week and month boards", async () => {
    await scores("week");
    await scores("month");
    expect(calls).toHaveLength(2 * Object.keys(outcomes).length);
    for (const call of calls) {
      expect(call.prOutcomes).toBe(true);
      expect(call.query).toContain("pullRequestContributions");
      expect(call.query).toMatch(/mergedBy \{ __typename login \}/);
      expect(call.query).toContain("reviews(states: APPROVED");
    }
  });

  it("gives full credit only to PRs another person merged or approved", async () => {
    const s = await scores("week");
    expect(s.approved).toBe(s.accepted);
    expect(s.botmerged).toBe(s.selfmerged);
    expect(s.noreviews).toBe(s.selfmerged);
    expect(s.accepted).toBeGreaterThan(s.selfmerged);
    expect(s.selfmerged).toBeGreaterThan(s.unmerged);
  });

  it("lets the next tier plan score merged PRs the way the board does", async () => {
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const { leaders } = await buildLeaderboard({ period: "month" });
    const cohort = leaders.prs.map(activityStatsOf);
    const rest = (i: number) => cohort.filter((_, j) => j !== i);
    leaders.prs.forEach((entry, i) =>
      expect(scoreInCohort(cohort[i], rest(i), "month")).toBe(entry.scoreV2)
    );

    // None of this player's 8 PRs were merged; only merged ones lift them.
    const i = leaders.prs.findIndex((e) => e.username === "unmerged");
    const me = cohort[i];
    expect(me.mergedPrs).toBe(0);
    const plan = planNextTier({
      stats: me,
      score: leaders.prs[i].scoreV2!,
      others: rest(i),
      period: "month",
      maxExtraDays: 0,
    })!;
    const { amount } = plan.steps.find((s) => s.lever === "prs")!;
    const threshold = TIER_THRESHOLDS[plan.nextTier];
    const withMerged = (n: number) =>
      scoreCohort(
        [{ ...me, prs: me.prs + n, mergedPrs: n }, ...rest(i)],
        "month"
      )[0];

    expect(withMerged(amount)).toBeGreaterThanOrEqual(threshold);
    expect(withMerged(amount - 1)).toBeLessThan(threshold);
  });

  it("keeps the PRs board on opened PRs", async () => {
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const payload = await buildLeaderboard({ period: "month" });
    for (const entry of payload.leaders.prs) expect(entry.prs).toBe(base.prs);
  });

  it("leaves the all-time board on opened PRs without asking for outcomes", async () => {
    mocks.users.push({
      id: "u-noprs",
      github_login: "noprs",
      is_sponsor: false,
    });
    const { noprs, ...withPrs } = await scores("all");
    expect(calls.map((call) => call.prOutcomes)).toEqual(
      Array(mocks.users.length).fill(false)
    );
    // Outcomes are ignored: the same 8 opened PRs score the same, above none.
    expect(new Set(Object.values(withPrs)).size).toBe(1);
    expect(noprs).toBeLessThan(withPrs.accepted!);
  });
  it("counts merged PRs from later contribution pages", async () => {
    mocks.users = [{ id: "u-paged", github_login: "paged", is_sponsor: false }];
    const profile: Profile = {
      days: [],
      commits: 0,
      prs: 101,
      reviews: 0,
      repos: 0,
      outcomes: Array(100).fill(null),
    };
    mocks.githubRequest.mockImplementation(
      async (_url: string, init: { body: string }) => {
        const { query, variables } = JSON.parse(init.body);
        if (query.includes("LeaderboardPrPage")) {
          expect(variables.after).toBe("next");
          return {
            ok: true,
            json: async () => ({
              data: {
                user: {
                  period: {
                    pullRequestContributions: {
                      pageInfo: { hasNextPage: false, endCursor: null },
                      nodes: [
                        {
                          pullRequest: {
                            merged: true,
                            mergedBy: user("maintainer"),
                            reviews: null,
                          },
                        },
                      ],
                    },
                  },
                },
              },
            }),
          };
        }
        return graphqlResponse(profile, true, true);
      }
    );
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const result = await buildLeaderboard({ period: "month" });
    const entry = result.leaders.prs[0];
    expect(entry.mergedPrs).toBe(1);
    expect(entry.selfMergedPrs).toBe(0);
  });
  it("does not use partial outcomes when a later page fails", async () => {
    mocks.users = [
      { id: "u-failed", github_login: "failed", is_sponsor: false },
    ];
    const profile: Profile = {
      days: [],
      commits: 0,
      prs: 101,
      reviews: 0,
      repos: 0,
      outcomes: Array(100).fill(null),
    };
    mocks.githubRequest.mockImplementation(
      async (url: string, init?: { body?: string }) => {
        if (url.includes("/search/")) {
          return { ok: true, json: async () => ({ total_count: 0 }) };
        }
        const { query } = JSON.parse(init?.body ?? "{}");
        if (query.includes("LeaderboardPrPage"))
          return { ok: false, status: 500 };
        return graphqlResponse(profile, true, true);
      }
    );
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const result = await buildLeaderboard({ period: "month" });
    expect(result.leaders.prs[0].mergedPrs).toBeUndefined();
  });
});
