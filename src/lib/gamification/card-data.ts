import "server-only";
import { getRegistration } from "@/lib/guest-profile";
import { rankedCard } from "./card-facts";
import type { CardStat } from "./card-spec";
import type { HallOfFameData } from "./hall-of-fame-types";
import { readRank } from "./live-rank";
import { getPublicWidgetsForLogin } from "./queries";
import type { ShareCardData } from "./share-card";

/** Members get their card; everyone else gets the static one. */
export type CardSource = ShareCardData & {
  /** A read failed, so the rank or stats may be missing: don't keep the card for long. */
  incomplete?: boolean;
};

/** Numbers that aren't in the rank snapshot. */
const FROM_BADGES: readonly CardStat[] = ["reviews", "opensource", "badges"];

/** What a card may show about `login`, who must be a valid GitHub name. */
export async function getCardData(
  login: string,
  stats: readonly CardStat[] = []
): Promise<CardSource> {
  const { row, failed } = await readRank(login, "all");
  if (row) {
    let badges: HallOfFameData | null = null;
    let incomplete = failed;
    if (stats.some((stat) => FROM_BADGES.includes(stat))) {
      try {
        const { getHallOfFameForLogin } = await import("./hall-of-fame");
        badges = await getHallOfFameForLogin(login);
      } catch {
        incomplete = true;
      }
    }
    // Without an answer, hide every stat the member could have hidden.
    const widgets = await getPublicWidgetsForLogin(login).catch(() => null);
    return {
      ...rankedCard(row.login, row, widgets ?? [], badges),
      incomplete: incomplete || widgets === null,
    };
  }

  // Public but not on the leaderboard: name and avatar, no stats. A private
  // account gets exactly what a stranger's name gets, so neither the picture
  // nor the response confirms that it exists.
  const registration = await getRegistration(login).catch(() => undefined);
  if (registration?.isPublic)
    return { state: "unranked", login, incomplete: failed };
  return { state: "guest", incomplete: registration === undefined };
}
