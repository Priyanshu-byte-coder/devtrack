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
 * most members reach and legend is rare. The five tracks that aren't `core`
 * have estimated thresholds, not yet checked against the board.
 */

export type AchievementTrackId =
  | "commits"
  | "prs"
  | "reviews"
  | "streak"
  | "opensource"
  | "rank"
  | "activeDays"
  | "repos"
  | "owners"
  | "stars"
  | "level";

export interface AchievementTrack {
  id: AchievementTrackId;
  /** The number this track grows with. */
  stat: keyof HallOfFameStats;
  /** At most 10 characters, for the README card's narrow plaques. */
  short: string;
  /** Full description on the README cards; pages use `messages`. */
  title: string;
  /** One target per tier, bronze first. */
  thresholds: readonly [number, number, number, number, number, number];
  /** "max": bigger is better. "min": smaller is better (leaderboard rank). */
  better: "max" | "min";
  /** On the README cards too, which have room for six tracks. */
  core: boolean;
  /**
   * A best-ever number: being near the next tier once doesn't make it near
   * now. A 29-day record still needs a whole new run to reach 30.
   */
  record?: boolean;
}

export const ACHIEVEMENT_TRACKS: readonly AchievementTrack[] = [
  {
    id: "commits",
    stat: "commits",
    short: "COMMITS",
    title: "Commits",
    thresholds: [100, 500, 1000, 2500, 5000, 10000],
    better: "max",
    core: true,
  },
  {
    id: "prs",
    stat: "prs",
    short: "PULL REQS",
    title: "Pull requests",
    thresholds: [5, 25, 50, 100, 250, 500],
    better: "max",
    core: true,
  },
  {
    id: "reviews",
    stat: "reviews",
    short: "REVIEWS",
    title: "Code reviews, all time",
    thresholds: [1, 10, 25, 50, 100, 250],
    better: "max",
    core: true,
  },
  {
    id: "streak",
    stat: "bestStreak",
    short: "STREAK",
    title: "Best streak",
    thresholds: [7, 14, 30, 60, 100, 200],
    better: "max",
    core: true,
    record: true,
  },
  {
    id: "opensource",
    stat: "openSourcePrs",
    short: "OPEN SRC",
    title: "Merged PRs into 1k+ star repos",
    thresholds: [1, 3, 10, 25, 50, 100],
    better: "max",
    core: true,
  },
  {
    id: "rank",
    stat: "bestRank",
    short: "BEST RANK",
    title: "Best rank on the season board",
    thresholds: [100, 50, 25, 10, 3, 1],
    better: "min",
    core: true,
    record: true,
  },
  {
    id: "activeDays",
    stat: "activeDays",
    short: "ALL YEAR",
    title: "Most active days in a year",
    thresholds: [30, 75, 150, 225, 300, 350],
    better: "max",
    core: false,
  },
  {
    id: "repos",
    stat: "repos",
    short: "EXPLORER",
    title: "Most repositories committed to in a year",
    thresholds: [3, 8, 15, 30, 50, 100],
    better: "max",
    core: false,
  },
  {
    id: "owners",
    stat: "openSourceOwners",
    short: "TEAM PLAY",
    title: "Owners of 1k+ star repos that merged a PR",
    thresholds: [1, 2, 4, 8, 15, 25],
    better: "max",
    core: false,
  },
  {
    id: "stars",
    stat: "topRepoStars",
    short: "BIG LEAGUE",
    title: "Stars of the biggest repo that merged a PR",
    thresholds: [1000, 5000, 10000, 25000, 50000, 100000],
    better: "max",
    core: false,
    record: true,
  },
  {
    id: "level",
    stat: "level",
    short: "LEVEL",
    title: "Level",
    thresholds: [5, 10, 20, 30, 45, 60],
    better: "max",
    core: false,
  },
] as const;

/** Null for a number DevTrack doesn't have (yet), which isn't the same as 0. */
export interface HallOfFameStats {
  commits: number | null;
  prs: number | null;
  reviews: number | null;
  bestStreak: number | null;
  openSourcePrs: number;
  /** Null until the member has been ranked at least once. */
  bestRank: number | null;
  /** The most active days any 365 days held. */
  activeDays: number | null;
  /** The most repositories committed to in any 365 days. */
  repos: number | null;
  /** Different owners of 1k+ star repositories with a merged PR. */
  openSourceOwners: number;
  /** Stars of the biggest repository with a merged PR. */
  topRepoStars: number;
  level: number | null;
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

/**
 * Every track, in catalog order. A stat that is missing is one the member
 * hides, so its track is left out; one that is null hasn't started yet.
 */
export function evaluateHallOfFame(
  stats: Partial<HallOfFameStats>
): TrackResult[] {
  return ACHIEVEMENT_TRACKS.flatMap((track) => {
    const value = stats[track.stat];
    return value === undefined ? [] : [evaluateTrack(track, value)];
  });
}

/**
 * The same tracks with the one closest to its next tier first. Records come
 * after the numbers that build up, then tracks at zero or without a number,
 * and finished ones last; ties keep catalog order.
 */
export function byCloseness(results: TrackResult[]): TrackResult[] {
  const closeness = (r: TrackResult) => {
    if (!r.next) return -3;
    if (!r.value) return -2;
    return r.track.record ? r.progress - 1 : r.progress;
  };
  return [...results].sort((a, b) => closeness(b) - closeness(a));
}

/** The track closest to its next tier, or null when none is under way. */
export function closestBadge(results: TrackResult[]): TrackResult | null {
  const first = byCloseness(results)[0];
  return first?.next && first.value && !first.track.record ? first : null;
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
