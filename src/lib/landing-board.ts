import type { LandingBoard } from "@/components/landing/arcade/types";
import { getLeaderboardData } from "@/lib/leaderboard";
import { rankEntriesByScoreV2 } from "@/lib/gamification/ranking";

/**
 * The landing page streams without waiting for this, so it can wait out a
 * slow leaderboard build. Past this the board says scores are unavailable
 * (not "no players yet", which would be untrue).
 */
export const LEADERS_TIMEOUT_MS = 8000;

const UNAVAILABLE: LandingBoard = {
  leaders: [],
  playerCount: 0,
  unavailable: true,
};

/** Top five players for the landing page's hi-score table. */
export async function fetchLandingBoard(
  timeoutMs = LEADERS_TIMEOUT_MS
): Promise<LandingBoard> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const board = await Promise.race([
      getLeaderboardData(false, { period: "all" }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    if (!board) return UNAVAILABLE;
    const ranked = rankEntriesByScoreV2(Object.values(board.leaders).flat());
    return {
      leaders: ranked.slice(0, 5).map((e) => ({
        username: e.username,
        scoreV2: e.scoreV2,
        tier: e.tier,
        streak: e.streak,
      })),
      playerCount: ranked.length,
    };
  } catch {
    return UNAVAILABLE;
  } finally {
    clearTimeout(timer);
  }
}
