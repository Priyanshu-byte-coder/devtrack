import type { PublicWidgetKey } from "@/lib/public-profile-data";
import type { AchievementTrackId } from "./achievements";

/** What a profile shows until its owner chooses. */
export const DEFAULT_PUBLIC_WIDGETS: readonly PublicWidgetKey[] = [
  "streak",
  "contributions",
  "opensource",
];

/**
 * The profile widgets that cover each stat; hiding any of them hides the stat
 * on the trophy shelf, the share card and the README cards.
 *
 * None: always shown to people on the leaderboard. That covers pull requests
 * and reviews too: their widget is off by default, so an unticked box doesn't
 * mean "hide this", and the leaderboard shows them anyway.
 */
const STAT_WIDGETS: Record<AchievementTrackId, readonly PublicWidgetKey[]> = {
  commits: ["contributions"],
  streak: ["streak"],
  opensource: ["opensource"],
  prs: [],
  reviews: [],
  rank: [],
  // Counted from contributions, and shown beside the streak.
  activeDays: ["contributions", "streak"],
  repos: ["contributions"],
  owners: ["opensource"],
  stars: ["opensource"],
  // Mostly commits, so a level would give away roughly how many.
  level: ["contributions"],
};

/** `users.public_widgets` as stored, or the defaults when it isn't a list. */
export function publicWidgetsFrom(raw: unknown): readonly string[] {
  return Array.isArray(raw)
    ? raw.filter((widget): widget is string => typeof widget === "string")
    : DEFAULT_PUBLIC_WIDGETS;
}

export function isStatPublic(
  stat: AchievementTrackId,
  widgets: readonly string[]
): boolean {
  return STAT_WIDGETS[stat].every((widget) => widgets.includes(widget));
}
