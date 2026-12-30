import type { PublicWidgetKey } from "@/lib/public-profile-data";
import type { AchievementTrackId } from "./achievements";

/** What a profile shows until its owner chooses. */
export const DEFAULT_PUBLIC_WIDGETS: readonly PublicWidgetKey[] = [
  "streak",
  "contributions",
  "opensource",
];

/**
 * The profile widget that covers each stat; hiding the widget hides the stat
 * on the trophy shelf, the share card and the README cards.
 *
 * Null: always shown to people on the leaderboard. That covers pull requests
 * and reviews too: their widget is off by default, so an unticked box doesn't
 * mean "hide this", and the leaderboard shows them anyway.
 */
const STAT_WIDGET: Record<AchievementTrackId, PublicWidgetKey | null> = {
  commits: "contributions",
  streak: "streak",
  opensource: "opensource",
  prs: null,
  reviews: null,
  rank: null,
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
  const widget = STAT_WIDGET[stat];
  return widget === null || widgets.includes(widget);
}
