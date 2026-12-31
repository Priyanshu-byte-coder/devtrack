import type { Tier } from "@/lib/gamification/scoring";

/** The tiers in the 3D scenes: brighter than TIER_STYLE, for lit blocks. */
export const TIER_COLORS: Record<Tier, string> = {
  bronze: "#d9803f",
  silver: "#a9b9d6",
  gold: "#ffbe2e",
  platinum: "#2fe0cd",
  diamond: "#4b86ff",
  legend: "#b257ff",
};
