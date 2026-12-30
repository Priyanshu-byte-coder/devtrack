import { TIERS, type Tier } from "@/lib/gamification/scoring";

/**
 * DevTrack's Hall of Fame: one medal track per kind of work, each with six
 * steps named after the leaderboard tiers (bronze → legend).
 *
 * Everything here is computed from numbers DevTrack already stores (the
 * all-time leaderboard snapshot, personal progress, streak milestones and
 * merged open source PRs), so showing a Hall of Fame never costs a GitHub
 * call. The thresholds were set against the live all-time board in
 * December 2026 (474 players): commits median 224 / top 3% about 2,500,
 * merged PRs median 9 / top 3% about 250, so bronze is a first milestone
 * most members reach and legend is rare.
 */

export type AchievementTrackId =
  "commits" | "prs" | "reviews" | "streak" | "opensource" | "rank";

export interface AchievementTrack {
  id: AchievementTrackId;
  /** Upper-case label that the 5x7 pixel font can draw. */
  label: string;
  /** At most 10 characters, for the narrow trophy plaques. */
  short: string;
  /** Short name for HTML cards. */
  name: string;
  /** Full description, for tooltips and screen readers. */
  title: string;
  /** What one unit of `value` is, for the "next step" line. */
  unit: string;
  /** One target per tier, bronze first. */
  thresholds: readonly [number, number, number, number, number, number];
  /** "max": bigger is better. "min": smaller is better (leaderboard rank). */
  better: "max" | "min";
  /** On the README cards too, which have room for six tracks. */
  core: boolean;
}

export const ACHIEVEMENT_TRACKS: readonly AchievementTrack[] = [
  {
    id: "commits",
    name: "Commits",
    short: "COMMITS",
    label: "COMMITS",
    title: "Commits",
    unit: "commits",
    thresholds: [100, 500, 1000, 2500, 5000, 10000],
    better: "max",
    core: true,
  },
  {
    id: "prs",
    name: "Pull requests",
    short: "PULL REQS",
    label: "PULL REQUESTS",
    title: "Pull requests",
    unit: "PRs",
    thresholds: [5, 25, 50, 100, 250, 500],
    better: "max",
    core: true,
  },
  {
    id: "reviews",
    name: "Reviews",
    short: "REVIEWS",
    label: "REVIEWS",
    title: "Code reviews, all time",
    unit: "reviews",
    thresholds: [1, 10, 25, 50, 100, 250],
    better: "max",
    core: true,
  },
  {
    id: "streak",
    name: "Best streak",
    short: "STREAK",
    label: "BEST STREAK",
    title: "Best streak",
    unit: "days",
    thresholds: [7, 14, 30, 60, 100, 200],
    better: "max",
    core: true,
  },
  {
    id: "opensource",
    name: "Open source",
    short: "OPEN SRC",
    label: "OPEN SOURCE",
    title: "Merged PRs into 1k+ star repos",
    unit: "merged PRs",
    thresholds: [1, 3, 10, 25, 50, 100],
    better: "max",
    core: true,
  },
  {
    id: "rank",
    name: "Best rank",
    short: "BEST RANK",
    label: "BEST RANK",
    title: "Best rank on the season board",
    unit: "rank",
    thresholds: [100, 50, 25, 10, 3, 1],
    better: "min",
    core: true,
  },
] as const;

export interface HallOfFameStats {
  commits: number;
  prs: number;
  reviews: number;
  bestStreak: number;
  openSourcePrs: number;
  /** Null until the member has been ranked at least once. */
  bestRank: number | null;
}

export interface TrackResult {
  track: AchievementTrack;
  /** The member's number for this track; null when there is none yet. */
  value: number | null;
  /** Highest tier reached, or null when even bronze is still ahead. */
  tier: Tier | null;
  /** How many of the six steps are unlocked (0–6). */
  unlocked: number;
  /** The next step, or null once legend is reached. */
  next: { tier: Tier; target: number } | null;
  /** Progress from the current step to the next, 0–1 (1 once maxed). */
  progress: number;
}

function reached(track: AchievementTrack, value: number, target: number) {
  return track.better === "max" ? value >= target : value <= target;
}

/** Where `value` sits on one track. */
export function evaluateTrack(
  track: AchievementTrack,
  value: number | null
): TrackResult {
  const usable =
    value !== null &&
    Number.isFinite(value) &&
    (track.better === "max" ? value >= 0 : value >= 1);

  let unlocked = 0;
  if (usable) {
    while (
      unlocked < track.thresholds.length &&
      reached(track, value, track.thresholds[unlocked])
    ) {
      unlocked += 1;
    }
  }

  const tier = unlocked > 0 ? TIERS[unlocked - 1] : null;
  if (unlocked === track.thresholds.length) {
    return { track, value, tier, unlocked, next: null, progress: 1 };
  }

  const target = track.thresholds[unlocked];
  const next = { tier: TIERS[unlocked], target };
  if (!usable) return { track, value, tier, unlocked, next, progress: 0 };

  let progress: number;
  if (track.better === "max") {
    const from = unlocked > 0 ? track.thresholds[unlocked - 1] : 0;
    progress = (value - from) / (target - from);
  } else {
    // Rank: progress runs from the previous step (or twice the first one)
    // down to the next target.
    const from =
      unlocked > 0 ? track.thresholds[unlocked - 1] : track.thresholds[0] * 2;
    progress = (from - value) / (from - target);
  }
  return {
    track,
    value,
    tier,
    unlocked,
    next,
    progress: Math.min(1, Math.max(0, progress)),
  };
}

function statFor(id: AchievementTrackId, stats: Partial<HallOfFameStats>) {
  switch (id) {
    case "commits":
      return stats.commits;
    case "prs":
      return stats.prs;
    case "reviews":
      return stats.reviews;
    case "streak":
      return stats.bestStreak;
    case "opensource":
      return stats.openSourcePrs;
    case "rank":
      return stats.bestRank;
  }
}

/**
 * Every track, in catalog order. A stat that is missing is one the member
 * hides, so its track is left out; one that is null hasn't started yet.
 */
export function evaluateHallOfFame(
  stats: Partial<HallOfFameStats>
): TrackResult[] {
  return ACHIEVEMENT_TRACKS.flatMap((track) => {
    const value = statFor(track.id, stats);
    return value === undefined ? [] : [evaluateTrack(track, value)];
  });
}

/** The tracks the README cards draw. */
export function evaluateCoreTracks(
  stats: Partial<HallOfFameStats>
): TrackResult[] {
  return evaluateHallOfFame(stats).filter((r) => r.track.core);
}

/** Medals earned across all tracks (each unlocked step counts once). */
export function medalCount(results: TrackResult[]): number {
  return results.reduce((sum, r) => sum + r.unlocked, 0);
}

/** The most medals these tracks can give. */
export function maxMedals(results: TrackResult[]): number {
  return results.length * TIERS.length;
}
