import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { revalidateTag } from "next/cache";
import {
  assembleLeaderboard,
  leaderboardPlayerRows,
  loadLeaderboardPlayers,
  refreshLeaderboardCache,
  savedLeaderboard,
  type LeaderboardPeriod,
} from "@/lib/leaderboard";
import {
  previousSeasonWindow,
  type SeasonWindow,
} from "@/lib/gamification/season-window";
import { rankByScoreV2, type RankedEntry } from "@/lib/gamification/ranking";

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
 * the day's ranks, update everyone's progress, and record the season that
 * just ended if it has not been recorded yet.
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
  const summary = await saveCapture(now, ranked);

  const pending = await pendingSeason(now);
  if (!pending) return summary;
  const rows = await leaderboardPlayerRows(
    await loadLeaderboardPlayers(),
    "month",
    { window: pending }
  );
  const archive = rankByScoreV2(
    assembleLeaderboard(
      rows,
      "month",
      new Date(`${pending.endExclusive}T00:00:00Z`)
    )
  );
  return { ...summary, ...(await writeSeasonResults(pending, archive)) };
}

/** Rebuild one board, then save. Kept in order: the save reads all three. */
const STEPS = [...PERIODS, "save"] as const;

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
      buildCursor = null;
      completed = true;
      ran.push(name);
      step++;
      continue;
    }

    const ranked = {} as Record<LeaderboardPeriod, RankedEntry[]>;
    const missing = [] as LeaderboardPeriod[];
    for (const period of PERIODS) {
      const board = await savedLeaderboard(period);
      if (board) ranked[period] = rankByScoreV2(board);
      else missing.push(period);
    }
    if (missing.length > 0) {
      step = PERIODS.indexOf(missing[0]);
      buildCursor = null;
      continue;
    }
    const summary = await saveCapture(now, ranked);
    // A build cursor on this step means an earlier call already saved the
    // day and left the season archive part-built ("season" alone when the
    // budget ran out before it started), so "save" is reported once.
    const archiveCursor =
      buildCursor && buildCursor !== "season" ? buildCursor : null;
    if (!buildCursor) ran.push("save");

    // The season archive is built after the day's capture is saved, in the
    // same resumable chunks as a board rebuild, so a slow archive never
    // holds up snapshots or progress. Resuming re-runs this step: the
    // capture writes are idempotent for the day, and the archive picks up
    // from its build cursor.
    const pending = await pendingSeason(now);
    if (!pending)
      return { capturedOn: today, ran, nextCursor: null, summary };
    if (!archiveCursor && Date.now() >= deadline)
      return { capturedOn: today, ran, nextCursor: `${today}:${step}:season` };
    const result = await rebuildLeaderboardStep(
      "month",
      archiveCursor,
      deadline,
      pending
    );
    if (result.nextCursor)
      return {
        capturedOn: today,
        ran,
        nextCursor: `${today}:${step}:${result.nextCursor}`,
      };
    if (!result.archive)
      throw new Error(`Season ${pending.season} build returned no board`);
    const closed = await writeSeasonResults(
      pending,
      rankByScoreV2(result.archive)
    );
    return {
      capturedOn: today,
      ran,
      nextCursor: null,
      summary: { ...summary, ...closed },
    };
  }

  return { capturedOn: today, ran, nextCursor: `${today}:${step}` };
}

/**
 * The previous calendar month's season, if it has not been recorded yet.
 *
 * A season with any recorded results counts as closed and is left exactly
 * as it is, even if it was archived by the old rolling-window close:
 * rewriting finalized seasons is a maintainer decision, not this job's.
 * Null once closed, so the daily job's only season cost after the close
 * is this one lookup.
 */
async function pendingSeason(now: Date): Promise<SeasonWindow | null> {
  const window = previousSeasonWindow(now);
  const { data: closed, error } = await supabaseAdmin
    .from("season_results")
    .select("user_id")
    .eq("season", window.season)
    .limit(1);
  if (error)
    throw new Error(`Reading season ${window.season} failed: ${error.message}`);
  return closed?.length ? null : window;
}

/**
 * Records a finished season's standings, once. The archive board is scored
 * over the season's calendar month (see season-window.ts), never the live
 * rolling month board, so a close on the 1st and a delayed close days
 * later archive the same interval (#4987). Duplicate writes are ignored,
 * which keeps retries and overlapping runs from rewriting the season.
 */
async function writeSeasonResults(
  window: SeasonWindow,
  archive: RankedEntry[]
): Promise<{ seasonClosed: string | null; seasonResults: number }> {
  if (archive.length === 0) return { seasonClosed: null, seasonResults: 0 };
  const { error } = await supabaseAdmin.from("season_results").upsert(
    archive.map((e) => ({
      season: window.season,
      user_id: e.id,
      rank: e.rankV2,
      score_v2: e.scoreV2,
      tier: e.tier,
    })),
    { onConflict: "season,user_id", ignoreDuplicates: true }
  );
  if (error)
    throw new Error(`Closing season ${window.season} failed: ${error.message}`);
  return { seasonClosed: window.season, seasonResults: archive.length };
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

  // The season close runs after this save, in the caller, so its archive
  // build cannot delay or lose the day's snapshots and progress.
  const seasonClosed = null;
  const seasonResults = 0;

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
