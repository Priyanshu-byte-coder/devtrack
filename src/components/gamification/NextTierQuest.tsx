import { getUserByGithubId } from "@/lib/supabase";
import { getLeaderboardData } from "@/lib/leaderboard";
import { rankEntriesByScoreV2 } from "@/lib/gamification/ranking";
import {
  activityStatsOf,
  planNextTier,
  remainingMonthDays,
} from "@/lib/gamification/tier-plan";
import NextTierQuestCard from "./NextTierQuestCard";

/**
 * The signed-in player's way to the next tier on the month board, the board
 * RankCard ranks them on. Players who aren't on it get nothing here; RankCard
 * already invites them to join.
 */
export default async function NextTierQuest({
  githubId,
}: {
  githubId?: string;
}) {
  const isPlaywright = process.env.PLAYWRIGHT_TEST === "true";
  const user = isPlaywright
    ? { id: "fixture-1" }
    : githubId
      ? await getUserByGithubId(githubId)
      : null;
  if (!user) return null;

  const board = await getLeaderboardData(false, { period: "month" });
  const ranked = board
    ? rankEntriesByScoreV2(Object.values(board.leaders).flat())
    : [];
  const me = ranked.find((e) => e.id === user.id);
  if (!me) return null;

  const stats = activityStatsOf(me);
  const plan = planNextTier({
    stats,
    score: me.scoreV2,
    others: ranked.filter((e) => e.id !== me.id).map(activityStatsOf),
    period: "month",
    maxExtraDays: remainingMonthDays(new Date(), stats.activeDays),
  });

  return <NextTierQuestCard tier={me.tier} plan={plan} />;
}
