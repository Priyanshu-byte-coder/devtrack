import type { Tier } from "./scoring";
import type { HallOfFameStats } from "./achievements";

export interface HallOfFameOrg {
  owner: string;
  mergedPrs: number;
  maxStars: number;
}

export interface HallOfFameData {
  login: string;
  /** False when the member hasn't joined the leaderboard. */
  ranked: boolean;
  rank: number | null;
  total: number | null;
  tier: Tier | null;
  bestTier: Tier | null;
  score: number | null;
  level: number | null;
  stats: HallOfFameStats;
  /** Owners of 1k+ star repos with a merged PR, most-starred first. */
  orgs: HallOfFameOrg[];
}

export const CARD_THEMES = [
  "arcade",
  "daylight",
  "terminal",
  "synthwave",
] as const;
export type CardTheme = (typeof CARD_THEMES)[number];
