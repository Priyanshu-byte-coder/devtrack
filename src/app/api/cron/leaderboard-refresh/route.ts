/**
 * Rebuilds saved leaderboards that are no longer fresh, a slice at a time.
 *
 * Visitors are served the board saved in Redis even when it's old (see
 * getCachedLeaderboard), because a full build calls GitHub for every player
 * and takes longer than Netlify lets a request run. This job keeps those
 * saved boards current. Called by GitHub Actions (hourly-jobs.yml) a few
 * times a day; it repeats while the response says `hasMore: true`.
 *
 * One board took over 60 seconds to build, and Netlify stopped the call
 * (#5047). Each call now stops starting players after CRON_TIME_BUDGET_MS
 * and saves where it got to in the lease's cursor; a board is only replaced
 * once all of its players are done (src/lib/leaderboard-chunked-build.ts).
 */

import { validateCronRequest } from "@/lib/cron-auth";
import { claimCronBatch } from "@/lib/cron-batch";
import { keepAliveResponse } from "@/lib/cron-keepalive";
import { CRON_TIME_BUDGET_MS } from "@/lib/cron-time-budget";
import { refreshStaleLeaderboards } from "@/lib/leaderboard-chunked-build";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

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
  const deadline = Date.now() + CRON_TIME_BUDGET_MS;

  // Players already waiting on GitHub at the deadline are finished first,
  // which can pass Netlify's 30-second idle timeout, so the response is
  // kept alive.
  return keepAliveResponse(async () => {
    try {
      const result = await refreshStaleLeaderboards(lease.cursor, deadline);
      await lease.finish(result.nextCursor);
      return {
        status: 200,
        body: {
          refreshed: result.refreshed,
          building: result.building,
          hasMore: result.hasMore,
        },
      };
    } catch (error) {
      // Leave the lease to expire rather than finishing it: the cursor still
      // points at the last saved part, and the next run continues from it.
      console.error("[cron/leaderboard-refresh] failed:", error);
      return { status: 500, body: { error: "Leaderboard refresh failed" } };
    }
  });
}
