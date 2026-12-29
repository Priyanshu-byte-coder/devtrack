import "server-only";
import { getLeaderboardData } from "@/lib/leaderboard";
import { rankEntriesByScoreV2 } from "@/lib/gamification/ranking";
import { neighboursOf, type Neighbour } from "@/lib/neighbours";
import {
  getRankBadgeRow,
  type BadgeBoardPeriod,
  type RankBadgeRow,
} from "@/lib/gamification/queries";

const LIVE_BOARD_TIMEOUT_MS = 4000;

/** The live (cached) board, ranked. A cold one can take a while to build, so
 *  this gives up on it: a profile shouldn't wait. */
async function liveRanking(board: BadgeBoardPeriod) {
  const live = await Promise.race([
    getLeaderboardData(false, { period: board }),
    new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), LIVE_BOARD_TIMEOUT_MS)
    ),
  ]);
  return live && rankEntriesByScoreV2(Object.values(live.leaders).flat());
}

/** A member and the ranks around them, or null when they aren't ranked. */
export async function getNeighbours(
  login: string
): Promise<{ street: Neighbour[]; total: number } | null> {
  const ranked = await liveRanking("all").catch(() => null);
  const street = ranked && neighboursOf(ranked, login);
  return street ? { street, total: ranked.length } : null;
}

/**
 * A member's rank: the daily snapshot when there is one, else their place on
 * the live (cached) board. Snapshots are only written by the 00:15 UTC cron,
 * so without the fallback anyone who joined today reads "not ranked yet" on
 * their profile and share card, the moment they are most likely to share.
 *
 * Kept out of the README badge route, which must stay on snapshot reads.
 */
export async function getRankRow(
  login: string,
  board: BadgeBoardPeriod
): Promise<RankBadgeRow | null> {
  // A failed snapshot read falls through to the live board, like a missing one.
  const row = await getRankBadgeRow(login, board).catch(() => null);
  if (row) return row;

  try {
    const ranked = await liveRanking(board);
    if (!ranked) return null;
    const me = login.toLowerCase();
    const entry = ranked.find((e) => e.username.toLowerCase() === me);
    if (!entry) return null;
    return {
      rank: entry.rankV2,
      total: ranked.length,
      tier: entry.tier,
      scoreV2: entry.scoreV2,
      previousRank: null,
      hasPrevious: false,
      level: null,
      xp: null,
      streak: entry.streak,
      commits: entry.commits,
      prs: entry.prs,
    };
  } catch {
    return null;
  }
}
