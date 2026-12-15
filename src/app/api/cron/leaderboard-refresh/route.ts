/**
 * Rebuilds saved leaderboards that are no longer fresh, one per call.
 *
 * Visitors are served the board saved in Redis even when it's old (see
 * getCachedLeaderboard), because a full build calls GitHub for every player
 * and takes longer than Netlify lets a page request run. This job keeps
 * those saved boards current. Called by GitHub Actions (hourly-jobs.yml)
 * every 6 hours; it repeats while the response says `hasMore: true`.
 */

import { validateCronRequest } from "@/lib/cron-auth";
import { claimCronBatch } from "@/lib/cron-batch";
import { keepAliveResponse } from "@/lib/cron-keepalive";
import {
  LEADERBOARD_PERIODS,
  isFresh,
  refreshLeaderboardCache,
  savedLeaderboard,
  type LeaderboardPeriod,
} from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Periods whose saved board is missing or past its refresh time. */
async function stalePeriods(): Promise<LeaderboardPeriod[]> {
  const stale: LeaderboardPeriod[] = [];
  for (const period of LEADERBOARD_PERIODS) {
    const saved = await savedLeaderboard(period, { allowStale: true });
    if (!saved || !isFresh(saved)) stale.push(period);
  }
  return stale;
}

export async function GET(req: Request) {
  const denied = validateCronRequest(req);
  if (denied) return denied;

  let batch: Awaited<ReturnType<typeof claimCronBatch>>;
  try {
    batch = await claimCronBatch("leaderboard-refresh");
  } catch {
    return Response.json({ error: "Cron state unavailable" }, { status: 503 });
  }
  if (!batch)
    return Response.json({ skipped: true, reason: "Job already running" });
  const lease = batch;

  return keepAliveResponse(async () => {
    try {
      const [period, ...rest] = await stalePeriods();
      if (period) await refreshLeaderboardCache({ period });
      await lease.finish(null);
      return {
        status: 200,
        body: { refreshed: period ?? null, hasMore: rest.length > 0 },
      };
    } catch (error) {
      console.error("[cron/leaderboard-refresh] failed:", error);
      return { status: 500, body: { error: "Leaderboard refresh failed" } };
    }
  });
}
