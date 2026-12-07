/**
 * What it takes to reach the next tier: for each kind of activity, the least
 * extra amount that lifts a player's score over the next tier's threshold,
 * with everyone else on the board left where they are.
 *
 * Pure, and scored by the same engine as the leaderboard, so a plan never
 * promises a tier the nightly build wouldn't give.
 */

import type { LeaderboardEntry } from "@/lib/leaderboard";
import {
  PERIOD_TARGETS,
  TIERS,
  TIER_THRESHOLDS,
  scoreInCohort,
  tierForScore,
  tierRank,
  type ActivityStats,
  type ScoringPeriod,
  type Tier,
} from "@/lib/gamification/scoring";

/** Kinds of activity a plan can suggest, in the order it lists them. */
export const TIER_LEVERS = [
  "prs",
  "reviews",
  "days",
  "commits",
  "repos",
] as const;
export type TierLever = (typeof TIER_LEVERS)[number];

export interface TierPlan {
  tier: Tier;
  nextTier: Tier;
  /** Points between the current score and the next tier's threshold. */
  pointsToGo: number;
  /** Where the score sits between this tier's threshold and the next, in [0, 1). */
  progress: number;
  /** Each lever that can reach the next tier on its own, with the least amount that does. */
  steps: Array<{ lever: TierLever; amount: number }>;
}

export function activityStatsOf(entry: LeaderboardEntry): ActivityStats {
  return {
    activeDays: entry.activeDays ?? 0,
    streak: entry.streak,
    commits: entry.commits,
    prs: entry.prs,
    reviews: entry.reviews ?? 0,
    repos: entry.repos ?? 0,
    mergedPrs: entry.mergedPrs,
    selfMergedPrs: entry.selfMergedPrs,
  };
}

/** Active days a player can still add to the month board, today included (UTC). */
export function remainingMonthDays(now: Date, activeDays: number): number {
  const daysInMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)
  ).getUTCDate();
  const daysLeft = daysInMonth - now.getUTCDate() + 1;
  return Math.max(0, Math.min(daysLeft, daysInMonth - activeDays));
}

function withMore(
  stats: ActivityStats,
  lever: TierLever,
  amount: number
): ActivityStats {
  switch (lever) {
    case "prs":
      // Where merges are counted, an opened PR only scores once someone else
      // merges or approves it.
      return stats.mergedPrs === undefined
        ? { ...stats, prs: stats.prs + amount }
        : {
            ...stats,
            prs: stats.prs + amount,
            mergedPrs: stats.mergedPrs + amount,
          };
    case "reviews":
      return { ...stats, reviews: stats.reviews + amount };
    case "days":
      // Coding on consecutive days adds active days and streak together.
      return {
        ...stats,
        activeDays: stats.activeDays + amount,
        streak: stats.streak + amount,
      };
    case "commits":
      return { ...stats, commits: stats.commits + amount };
    case "repos":
      return { ...stats, repos: stats.repos + amount };
  }
}

/** The most of a lever worth suggesting; past this a plan isn't a plan. */
function leverCap(
  lever: TierLever,
  period: ScoringPeriod,
  maxExtraDays: number
): number {
  const target = PERIOD_TARGETS[period];
  switch (lever) {
    case "prs":
      return 2 * target.impact;
    case "reviews":
      return 4 * target.impact;
    case "days":
      return maxExtraDays;
    case "commits":
      return 2 * target.volume;
    case "repos":
      return 2 * target.breadth;
  }
}

/**
 * The next tier up and how to reach it, or null at the top tier.
 *
 * `score` is the score the board shows; gains are measured from the player's
 * score in this cohort, so the plan matches the board even if the two were
 * computed moments apart. More activity never lowers a score, so a binary
 * search finds each lever's minimum.
 */
export function planNextTier({
  stats,
  score,
  others,
  period,
  maxExtraDays,
}: {
  stats: ActivityStats;
  score: number;
  others: ActivityStats[];
  period: ScoringPeriod;
  /** Active days still available in the period. */
  maxExtraDays: number;
}): TierPlan | null {
  const tier = tierForScore(score);
  const nextTier = TIERS[tierRank(tier) + 1];
  if (!nextTier) return null;

  const floor = TIER_THRESHOLDS[tier];
  const threshold = TIER_THRESHOLDS[nextTier];
  const pointsToGo = threshold - score;
  const baseline = scoreInCohort(stats, others, period);
  const reaches = (lever: TierLever, amount: number) =>
    scoreInCohort(withMore(stats, lever, amount), others, period) - baseline >=
    pointsToGo;

  const steps: TierPlan["steps"] = [];
  for (const lever of TIER_LEVERS) {
    let high = leverCap(lever, period, maxExtraDays);
    if (high < 1 || !reaches(lever, high)) continue;
    let low = 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (reaches(lever, mid)) high = mid;
      else low = mid + 1;
    }
    steps.push({ lever, amount: low });
  }

  return {
    tier,
    nextTier,
    pointsToGo,
    progress: (score - floor) / (threshold - floor),
    steps,
  };
}
