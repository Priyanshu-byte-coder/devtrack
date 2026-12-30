import Link from "@/components/Link";
import { getUserByGithubId } from "@/lib/supabase";
import { leaderboardMembership } from "@/lib/leaderboard-membership";
import { getLeaderboardData } from "@/lib/leaderboard";
import { rankEntriesByScoreV2, rankMovement } from "@/lib/gamification/ranking";
import {
  getBaselineRanks,
  getProgressForUser,
} from "@/lib/gamification/queries";
import { TIER_STYLE } from "./tier-style";
import RankWatcher from "./RankWatcher";
import XpBar from "./XpBar";
import RankMovementBadge from "./RankMovementBadge";
import LevelUpCelebration from "./LevelUpCelebration";
import { AnimatedNumber } from "@/components/motion/AnimatedNumber";
import ShowOnScreen from "@/components/dashboard/cabinet/ShowOnScreen";
import { getLocale, getTranslations } from "next-intl/server";

/**
 * The signed-in user's season standing: rank on the month board (that's what
 * a season is judged on) with movement, tier, score and XP. People not on the
 * leaderboard get an invitation instead, which is the point of the card.
 */
export default async function RankCard({ githubId }: { githubId?: string }) {
  const t = await getTranslations("dashboard");
  const locale = await getLocale();
  const isPlaywright = process.env.PLAYWRIGHT_TEST === "true";
  const user = isPlaywright
    ? { id: "fixture-1" }
    : githubId
      ? await getUserByGithubId(githubId)
      : null;

  const [board, progress] = await Promise.all([
    getLeaderboardData(false, { period: "month" }),
    // A failed read shows the card without XP for this request only.
    user
      ? getProgressForUser(user.id).catch(() => null)
      : Promise.resolve(null),
  ]);
  const ranked = board
    ? rankEntriesByScoreV2(Object.values(board.leaders).flat())
    : [];
  const me = user ? ranked.find((e) => e.id === user.id) : undefined;

  if (!me) {
    const membership =
      user && !isPlaywright
        ? await leaderboardMembership({ id: user.id })
        : "out";
    return (
      <section
        className="hq-rank nd-bleed [--tier:var(--c-cyan)]"
        aria-labelledby="rank-card-title"
      >
        <div className="hq-rank__invite">
          {membership === "out" ? (
            <>
              <h2 id="rank-card-title" className="nd-h2">
                {t("season.notOnLeaderboardTitle")}
              </h2>
              <p>{t("season.notOnLeaderboardDescription")}</p>
            </>
          ) : (
            <RankWatcher
              board="month"
              start={membership === "new" ? "counting" : "late"}
              titleId="rank-card-title"
              labels={{
                countingTitle: t("season.joiningLeaderboardTitle"),
                countingText: t("season.joiningLeaderboardDescription"),
                readyTitle: t("season.rankReadyTitle"),
                readyText: t("season.rankReadyDescription"),
                lateTitle: t("season.rankLateTitle"),
                lateText: t("season.rankLateDescription"),
                privateTitle: t("season.rankPrivateTitle"),
                privateText: t("season.rankPrivateDescription"),
                again: t("season.checkRankAgain"),
                settings: t("season.openSettings"),
              }}
            />
          )}
        </div>
        <div className="nd-row">
          {membership === "out" && (
            <Link href="/claim" className="nd-btn">
              {t("season.joinLeaderboard")}
            </Link>
          )}
          <Link href="/leaderboard" className="nd-btn">
            {t("season.seeWhosOnIt")}
          </Link>
        </div>
      </section>
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  const baseline = await getBaselineRanks("month", today);
  const movement = rankMovement(
    me.rankV2,
    baseline.ranks[me.id],
    baseline.date !== null
  );
  const season = new Intl.DateTimeFormat(locale, {
    month: "long",
    timeZone: "UTC",
  }).format(new Date());

  const formattedRankedLength = new Intl.NumberFormat(locale).format(
    ranked.length
  );

  return (
    <section
      className="hq-rank nd-bleed"
      data-tier={me.tier}
      aria-labelledby="rank-card-title"
    >
      <ShowOnScreen score={me.scoreV2} tier={me.tier} />
      <LevelUpCelebration
        login={me.username}
        level={progress?.level ?? null}
        tier={me.tier}
      />
      <div className="hq-rank__place">
        <b>
          #<AnimatedNumber value={me.rankV2} />
        </b>
        <RankMovementBadge movement={movement} />
        <p>{t("season.ofTotalOnBoard", { total: formattedRankedLength })}</p>
      </div>

      <div className="hq-rank__score">
        <h2 id="rank-card-title" className="nd-h3">
          {t("season.monthSeason", { month: season })}
        </h2>
        <p className="nd-h2">{TIER_STYLE[me.tier].label}</p>
        <p>
          {t("season.scoreOutOfThousand", {
            score: new Intl.NumberFormat(locale).format(me.scoreV2),
          })}
          {progress && progress.bestTier !== me.tier && (
            <>
              <br />
              {t("season.bestThisFar", {
                tier: TIER_STYLE[progress.bestTier].label,
              })}
              {progress.bestRank
                ? ` · ${t("season.bestRank", {
                    rank: new Intl.NumberFormat(locale).format(
                      progress.bestRank
                    ),
                  })}`
                : ""}
            </>
          )}
        </p>
      </div>

      <div className="hq-rank__level">
        {progress ? (
          <XpBar xp={progress.xp} />
        ) : (
          <p>{t("season.xpAppearsAfterUpdate")}</p>
        )}
        <div className="nd-row">
          <Link href="/leaderboard" className="nd-btn">
            {t("season.viewLeaderboard")}
          </Link>
          <Link
            href={`/u/${me.username.toLowerCase()}#readme-badges`}
            className="nd-btn"
          >
            {t("season.addToReadme")}
          </Link>
        </div>
      </div>
    </section>
  );
}
