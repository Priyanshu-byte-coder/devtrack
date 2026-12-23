import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { revalidateTag } from "next/cache";
import {
  MAX_LEADERBOARD_PLAYERS,
  refreshLeaderboardCache,
  type LeaderboardPeriod,
} from "@/lib/leaderboard";
import { rankByScoreV2, type RankedEntry } from "@/lib/gamification/ranking";

import { cacheGet, cacheSet } from "@/lib/metrics-cache";
import { type LeaderboardPayload } from "@/lib/leaderboard";
import { rebuildLeaderboardStep } from "@/lib/leaderboard-chunked-build";
import { GAMIFICATION_CACHE_TAG } from "@/lib/gamification/queries";

export { rankByScoreV2 } from "@/lib/gamification/ranking";

const PERIODS: LeaderboardPeriod[] = ["week", "month", "all"];

/** UTC calendar date, YYYY-MM-DD. */
export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Monthly season id, YYYY-MM, in UTC. */
export function seasonFor(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export interface CaptureSummary {
  capturedOn: string;
  snapshots: Record<LeaderboardPeriod, number>;
  progressUpdated: number;
  seasonClosed: string | null;
  seasonResults: number;
}

/**
 * Daily job: rebuild each leaderboard (which also refreshes its cache), store
 * the day's ranks, update everyone's progress, and on the 1st of the month
 * record the season that just ended.
 *
 * Safe to re-run: snapshots for the same day are overwritten, progress can
 * only move forward (enforced by a database trigger), and a season's results
 * are written once.
 *
 * Runs everything in one go. The cron uses runGamificationSteps instead,
 * which spreads the same work over several short calls.
 */
export async function captureGamification(
  now: Date = new Date()
): Promise<CaptureSummary> {
  const ranked = {} as Record<LeaderboardPeriod, RankedEntry[]>;

  // One period at a time: each build calls GitHub for every user.
  for (const period of PERIODS) {
    ranked[period] = rankByScoreV2(await refreshLeaderboardCache({ period }));
  }
  return saveCapture(now, ranked);
}

/** Rebuild one board, then save. Kept in order: the save reads all three. */
const STEPS = [...PERIODS, "save"] as const;

// Daily capture must keep its own completed boards. The public board can be
// replaced by the independent refresh job before the save step runs.
const dailyBoardKey = (day: string, period: LeaderboardPeriod) =>
  `gamification:daily-board:v1:${day}:${period}`;
const DAILY_BOARD_TTL = 48 * 60 * 60;

export interface GamificationStepResult {
  capturedOn: string;
  /** Steps finished in this call. */
  ran: string[];
  /** Where the next call picks up; null once the day's capture is saved. */
  nextCursor: string | null;
  /** Present once the capture has been saved. */
  summary?: CaptureSummary;
}

/**
 * The daily capture in short steps, for hosts that cut requests off.
 *
 * Each period uses the same time-boxed, resumable builds as the refresh
 * cron. The final step saves from complete boards in Redis. The cursor
 * includes the UTC day, step and optional build cursor so an unfinished
 * previous day is never saved as today's capture.
 */
export async function runGamificationSteps(
  cursor: string | null,
  deadline: number,
  now: Date = new Date()
): Promise<GamificationStepResult> {
  const today = utcDay(now);
  // The first two fields also accept the older day:step cursor. A
  // partially built period appends its own period:build:next:part cursor.
  const [cursorDay, cursorStep, ...buildParts] = (cursor ?? "").split(":");
  let step =
    cursorDay === today && /^\d+$/.test(cursorStep ?? "")
      ? Math.min(Number(cursorStep), STEPS.length)
      : 0;
  let buildCursor = cursorDay === today ? buildParts.join(":") || null : null;
  const ran: string[] = [];
  let completed = false;

  while (step < STEPS.length) {
    const name = STEPS[step];
    if (name !== "save") {
      // Complete at most one period per call, and checkpoint partial builds.
      if (completed || Date.now() >= deadline) break;
      const result = await rebuildLeaderboardStep(name, buildCursor, deadline);
      if (result.nextCursor) {
        return {
          capturedOn: today,
          ran,
          nextCursor: `${today}:${step}:${result.nextCursor}`,
        };
      }
      if (!result.board) throw new Error(`Missing completed ${name} board`);
      await cacheSet(dailyBoardKey(today, name), result.board, DAILY_BOARD_TTL, {
        throwOnError: true,
      });
      buildCursor = null;
      completed = true;
      ran.push(name);
      step++;
      continue;
    }

    const ranked = {} as Record<LeaderboardPeriod, RankedEntry[]>;
    const missing = [] as LeaderboardPeriod[];
    for (const period of PERIODS) {
      const board = await cacheGet<LeaderboardPayload>(dailyBoardKey(today, period));
      if (board) ranked[period] = rankByScoreV2(board);
      else missing.push(period);
    }
    if (missing.length > 0) {
      step = PERIODS.indexOf(missing[0]);
      buildCursor = null;
      continue;
    }
    const summary = await saveCapture(now, ranked);
    ran.push("save");
    return { capturedOn: today, ran, nextCursor: null, summary };
  }

  return { capturedOn: today, ran, nextCursor: `${today}:${step}` };
}

/**
 * Records the season that just ended, once.
 *
 * The job runs just after midnight UTC, so on the 1st the rolling month board
 * covers that month. A run on the 1st can be dropped or fail, so a later one
 * closes the season from the month standings stored for its end.
 */
async function closeEndedSeason(
  now: Date,
  monthBoard: RankedEntry[]
): Promise<{ seasonClosed: string | null; seasonResults: number }> {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const season = seasonFor(new Date(Date.UTC(year, month, 0)));
  const nothing = { seasonClosed: null, seasonResults: 0 };

  const standings =
    now.getUTCDate() === 1
      ? monthBoard.map((e) => ({
          user_id: e.id,
          rank: e.rankV2,
          score_v2: e.scoreV2,
          tier: e.tier,
        }))
      : await storedStandings(season, year, month);
  if (standings.length === 0) return nothing;

  const { error } = await supabaseAdmin.from("season_results").upsert(
    standings.map(({ user_id, rank, score_v2, tier }) => ({
      season,
      user_id,
      rank,
      score_v2,
      tier,
    })),
    { onConflict: "season,user_id", ignoreDuplicates: true }
  );
  if (error)
    throw new Error(`Closing season ${season} failed: ${error.message}`);
  return { seasonClosed: season, seasonResults: standings.length };
}

/**
 * The newest month standings captured in the last days of `season`, or on the
 * 1st after it. Empty when the season is already closed or nothing that late
 * was captured: an earlier board is not how the season finished.
 */
async function storedStandings(season: string, year: number, month: number) {
  const { data: closed, error: closedError } = await supabaseAdmin
    .from("season_results")
    .select("user_id")
    .eq("season", season)
    .limit(1);
  if (closedError)
    throw new Error(`Reading season ${season} failed: ${closedError.message}`);
  if (closed?.length) return [];

  const { data: latest, error: latestError } = await supabaseAdmin
    .from("leaderboard_snapshots")
    .select("captured_on")
    .eq("period", "month")
    .gte("captured_on", utcDay(new Date(Date.UTC(year, month, -2))))
    .lte("captured_on", utcDay(new Date(Date.UTC(year, month, 1))))
    .order("captured_on", { ascending: false })
    .limit(1);
  if (latestError)
    throw new Error(`Reading season ${season} failed: ${latestError.message}`);
  const day = latest?.[0]?.captured_on;
  if (!day) return [];

  const { data, error } = await supabaseAdmin
    .from("leaderboard_snapshots")
    .select("user_id, rank, score_v2, tier")
    .eq("period", "month")
    .eq("captured_on", day)
    .order("rank", { ascending: true })
    .limit(MAX_LEADERBOARD_PLAYERS);
  if (error)
    throw new Error(`Reading season ${season} failed: ${error.message}`);
  return data ?? [];
}

async function saveCapture(
  now: Date,
  ranked: Record<LeaderboardPeriod, RankedEntry[]>
): Promise<CaptureSummary> {
  const capturedOn = utcDay(now);
  const snapshots = {} as Record<LeaderboardPeriod, number>;
  for (const period of PERIODS) {
    const rows = ranked[period].map((e) => ({
      user_id: e.id,
      period,
      captured_on: capturedOn,
      rank: e.rankV2,
      score_v2: e.scoreV2,
      tier: e.tier,
      streak: e.streak,
      commits: e.commits,
      prs: e.prs,
      reviews: e.reviews ?? 0,
      active_days: e.activeDays ?? 0,
      repos: e.repos ?? 0,
    }));
    if (rows.length > 0) {
      const { error } = await supabaseAdmin
        .from("leaderboard_snapshots")
        .upsert(rows, { onConflict: "user_id,period,captured_on" });
      if (error)
        throw new Error(`Saving ${period} snapshots failed: ${error.message}`);
    }
    snapshots[period] = rows.length;
  }

  // XP and level come from lifetime totals (all-time board); tier and rank
  // from the month board, which is what a season is judged on.
  const allTime = new Map(ranked.all.map((e) => [e.id, e]));
  const progress = ranked.month.map((e) => {
    const lifetime = allTime.get(e.id);
    return {
      user_id: e.id,
      xp: lifetime?.xp ?? 0,
      level: lifetime?.level ?? 1,
      tier: e.tier,
      best_tier: e.tier,
      best_rank: e.rankV2,
    };
  });
  if (progress.length > 0) {
    const { error } = await supabaseAdmin
      .from("user_progress")
      .upsert(progress, { onConflict: "user_id" });
    if (error) throw new Error(`Saving progress failed: ${error.message}`);
  }

  const { seasonClosed, seasonResults } = await closeEndedSeason(
    now,
    ranked.month
  );

  // Rank movement and progress shown on pages read through this tag.
  revalidateTag(GAMIFICATION_CACHE_TAG, { expire: 0 });

  // Open-source contributions are synced by their own batched job
  // (/api/cron/open-source), which runs on the same schedule.

  return {
    capturedOn,
    snapshots,
    progressUpdated: progress.length,
    seasonClosed,
    seasonResults,
  };
}
