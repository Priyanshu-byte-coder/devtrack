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
  /** Stats the member hides are missing, not zero. */
  stats: Partial<HallOfFameStats>;
  /** Whether the member permits the public open-source logo row. */
  showOpenSource?: boolean;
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

/** What people pick from: the colour of the card. The keys stay in its URL. */
export const CARD_COLORS: Record<CardTheme, string> = {
  arcade: "Black",
  daylight: "White",
  terminal: "Green",
  synthwave: "Purple",
};

/** Themes of the classic (non-pixel) card. */
export const CLASSIC_THEMES = ["dark", "light"] as const;
export type ClassicTheme = (typeof CLASSIC_THEMES)[number];

export const CARD_STYLES = ["arcade", "classic"] as const;
export type CardStyle = (typeof CARD_STYLES)[number];
