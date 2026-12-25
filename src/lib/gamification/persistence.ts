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
 * the day's ranks, update everyone's progress, and when needed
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
  const end = await pendingSeasonEnd(now);
  let archive: RankedEntry[] = [];
  if (end) {
    const users = await loadLeaderboardPlayers();
    const rows = await leaderboardPlayerRows(users, "month", { seasonEnd: end });
    archive = rankByScoreV2(assembleLeaderboard(rows, "month", new Date(end)));
  }
  return saveCapture(now, ranked, archive);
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
    const end = await pendingSeasonEnd(now);
    let archive: RankedEntry[] = [];
    if (end) {
      // Resume the archive in the save step without replacing the public month board.
      if (Date.now() >= deadline) {
        const nextCursor = [today, step, buildCursor].filter(Boolean).join(":");
        return { capturedOn: today, ran, nextCursor };
      }
      const result = await rebuildLeaderboardStep(
        "month", buildCursor, deadline, end
      );
      if (result.nextCursor) {
        return {
          capturedOn: today,
          ran,
          nextCursor: `${today}:${step}:${result.nextCursor}`,
        };
      }
      if (!result.archive) throw new Error("Missing completed season board");
      archive = rankByScoreV2(result.archive);
    }
    const summary = await saveCapture(now, ranked, archive);
    ran.push("save");
    return { capturedOn: today, ran, nextCursor: null, summary };
  }

  return { capturedOn: today, ran, nextCursor: `${today}:${step}` };
}

function previousMonthEnd(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
}

/** A delayed capture uses exactly the same UTC window as a run on the first. */
async function pendingSeasonEnd(now: Date): Promise<string | null> {
  const end = utcDay(previousMonthEnd(now));
  const season = end.slice(0, 7);
  const { data, error } = await supabaseAdmin
    .from("season_results")
    .select("user_id")
    .eq("season", season)
    .limit(1);
  if (error) throw new Error(`Reading season ${season} failed: ${error.message}`);
  return data?.length ? null : end;
}

async function closeEndedSeason(now: Date, archive: RankedEntry[]) {
  if (!archive.length) return { seasonClosed: null, seasonResults: 0 };
  const season = seasonFor(previousMonthEnd(now));
  const { error } = await supabaseAdmin.from("season_results").upsert(
    archive.map((entry) => ({
      season,
      user_id: entry.id,
      rank: entry.rankV2,
      score_v2: entry.scoreV2,
      tier: entry.tier,
    })),
    { onConflict: "season,user_id", ignoreDuplicates: true }
  );
  if (error) throw new Error(`Closing season ${season} failed: ${error.message}`);
  return { seasonClosed: season, seasonResults: archive.length };
}

async function saveCapture(
  now: Date,
  ranked: Record<LeaderboardPeriod, RankedEntry[]>,
  archive: RankedEntry[]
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
  // from the live rolling month board.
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
    archive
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
