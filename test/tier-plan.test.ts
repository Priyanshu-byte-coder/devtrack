import { describe, expect, it } from "vitest";
import {
  TIER_THRESHOLDS,
  scoreCohort,
  scoreInCohort,
  tierForScore,
  type ActivityStats,
  type ScoringPeriod,
} from "@/lib/gamification/scoring";
import {
  activityStatsOf,
  planNextTier,
  remainingMonthDays,
  type TierLever,
} from "@/lib/gamification/tier-plan";
import type { LeaderboardEntry } from "@/lib/leaderboard";

/** A repeatable cohort of month-board players. */
function cohortOf(size: number, seed: number): ActivityStats[] {
  let state = seed;
  const next = (max: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % (max + 1);
  };
  return Array.from({ length: size }, () => ({
    activeDays: next(30),
    streak: next(30),
    commits: next(200),
    prs: next(40),
    reviews: next(60),
    repos: next(12),
  }));
}

const more: Record<
  TierLever,
  (stats: ActivityStats, n: number) => ActivityStats
> = {
  prs: (s, n) => ({ ...s, prs: s.prs + n }),
  reviews: (s, n) => ({ ...s, reviews: s.reviews + n }),
  days: (s, n) => ({
    ...s,
    activeDays: s.activeDays + n,
    streak: s.streak + n,
  }),
  commits: (s, n) => ({ ...s, commits: s.commits + n }),
  repos: (s, n) => ({ ...s, repos: s.repos + n }),
};

const player: ActivityStats = {
  activeDays: 8,
  streak: 2,
  commits: 30,
  prs: 3,
  reviews: 2,
  repos: 2,
};

describe("scoreInCohort", () => {
  it("gives the same score as scoring the whole cohort", () => {
    for (const size of [1, 2, 5, 30]) {
      for (const period of ["week", "month", "all"] as ScoringPeriod[]) {
        const cohort = cohortOf(size, size * 7 + 1);
        expect(scoreInCohort(cohort[0], cohort.slice(1), period)).toBe(
          scoreCohort(cohort, period)[0]
        );
      }
    }
  });
});

describe("planNextTier", () => {
  const others = cohortOf(40, 3);
  const score = scoreInCohort(player, others, "month");

  it("aims at the tier above the current score", () => {
    const plan = planNextTier({
      stats: player,
      score,
      others,
      period: "month",
      maxExtraDays: 20,
    });

    expect(plan).not.toBeNull();
    expect(plan!.tier).toBe(tierForScore(score));
    expect(plan!.pointsToGo).toBe(TIER_THRESHOLDS[plan!.nextTier] - score);
    expect(plan!.progress).toBeGreaterThanOrEqual(0);
    expect(plan!.progress).toBeLessThan(1);
  });

  it("suggests the least of each activity that reaches the next tier", () => {
    const plan = planNextTier({
      stats: player,
      score,
      others,
      period: "month",
      maxExtraDays: 20,
    })!;
    const threshold = TIER_THRESHOLDS[plan.nextTier];
    const scoreWith = (lever: TierLever, n: number) =>
      scoreCohort([more[lever](player, n), ...others], "month")[0];

    expect(plan.steps.map((s) => s.lever)).toEqual([
      "prs",
      "reviews",
      "days",
      "commits",
      "repos",
    ]);
    for (const { lever, amount } of plan.steps) {
      expect(scoreWith(lever, amount)).toBeGreaterThanOrEqual(threshold);
      expect(scoreWith(lever, amount - 1)).toBeLessThan(threshold);
    }
  });

  it("leaves out more days than the season has left", () => {
    const days = (maxExtraDays: number) =>
      planNextTier({
        stats: player,
        score,
        others,
        period: "month",
        maxExtraDays,
      })!.steps.find((s) => s.lever === "days");

    const needed = days(30)!.amount;
    expect(days(needed)?.amount).toBe(needed);
    expect(days(needed - 1)).toBeUndefined();
    expect(days(0)).toBeUndefined();
  });

  it("plans on absolute progress alone for a player with no rivals", () => {
    const alone = scoreInCohort(player, [], "month");
    const plan = planNextTier({
      stats: player,
      score: alone,
      others: [],
      period: "month",
      maxExtraDays: 20,
    })!;
    const threshold = TIER_THRESHOLDS[plan.nextTier];

    expect(plan.steps.length).toBeGreaterThan(0);
    for (const { lever, amount } of plan.steps) {
      expect(
        scoreCohort([more[lever](player, amount)], "month")[0]
      ).toBeGreaterThanOrEqual(threshold);
    }
  });

  it("has no next tier at Legend", () => {
    expect(
      planNextTier({
        stats: player,
        score: 950,
        others,
        period: "month",
        maxExtraDays: 20,
      })
    ).toBeNull();
  });
});

describe("remainingMonthDays", () => {
  it("counts today and the rest of the month", () => {
    expect(remainingMonthDays(new Date("2026-06-17T12:00:00Z"), 10)).toBe(14);
    expect(remainingMonthDays(new Date("2026-06-30T23:00:00Z"), 0)).toBe(1);
  });

  it("never exceeds the days the month still has room for", () => {
    // Active on all 17 days so far, today included.
    expect(remainingMonthDays(new Date("2026-06-17T12:00:00Z"), 17)).toBe(13);
    expect(remainingMonthDays(new Date("2026-06-17T12:00:00Z"), 30)).toBe(0);
  });
});

describe("activityStatsOf", () => {
  it("reads missing board fields as zero", () => {
    const entry = {
      id: "1",
      rank: 1,
      username: "octo",
      avatarUrl: "",
      profileUrl: "",
      streak: 4,
      commits: 12,
      prs: 2,
      score: 0,
      isSponsor: false,
    } satisfies LeaderboardEntry;

    expect(activityStatsOf(entry)).toEqual({
      activeDays: 0,
      streak: 4,
      commits: 12,
      prs: 2,
      reviews: 0,
      repos: 0,
    });
  });
});
