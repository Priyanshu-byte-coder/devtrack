import { evaluateHallOfFame, medalCount } from "./achievements";
import { isCardStatPublic, type CardStat } from "./card-spec";
import type { HallOfFameData } from "./hall-of-fame-types";
import type { RankBadgeRow } from "./queries";
import { rankMovement } from "./ranking";
import type { ShareCardData } from "./share-card";

/**
 * A ranked member's numbers for a card. The ones their settings hide are null
 * here already, so nothing that draws a card has to know about settings.
 *
 * `badges` is only needed for reviews, open source and badges; it holds public
 * stats alone.
 */
export function rankedCard(
  login: string,
  row: RankBadgeRow,
  widgets: readonly string[],
  badges: HallOfFameData | null
): Extract<ShareCardData, { state: "ranked" }> {
  const shown = (stat: CardStat, value: number | null | undefined) =>
    isCardStatPublic(stat, widgets) ? (value ?? null) : null;
  return {
    state: "ranked",
    login,
    rank: row.rank,
    total: row.total,
    tier: row.tier,
    scoreV2: row.scoreV2,
    level: shown("level", row.level),
    movement: rankMovement(
      row.rank,
      row.previousRank ?? undefined,
      row.hasPrevious
    ),
    streak: shown("streak", row.streak),
    commits: shown("commits", row.commits),
    prs: shown("prs", row.prs),
    reviews: shown("reviews", badges?.stats.reviews),
    opensource: shown("opensource", badges?.stats.openSourcePrs),
    badges: badges ? medalCount(evaluateHallOfFame(badges.stats)) : null,
  };
}
