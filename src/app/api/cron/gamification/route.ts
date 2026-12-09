/**
 * Daily gamification cron: rank snapshots, progress, and season close.
 *
 * Called by GitHub Actions (hourly-jobs.yml) just after midnight UTC. The
 * work is split into steps (one leaderboard rebuild per call) so each call
 * stays short; while `hasMore` is true
 * the workflow calls again. Self-hosted deployments can call it from any
 * scheduler with `Authorization: Bearer <CRON_SECRET>`, repeating while the
 * response says `hasMore: true`.
 */

import { validateCronRequest } from "@/lib/cron-auth";
import { claimCronBatch } from "@/lib/cron-batch";
import { keepAliveResponse } from "@/lib/cron-keepalive";
import { CRON_TIME_BUDGET_MS } from "@/lib/cron-time-budget";
import { runGamificationSteps } from "@/lib/gamification/persistence";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const denied = validateCronRequest(req);
  if (denied) return denied;

  let batch: Awaited<ReturnType<typeof claimCronBatch>>;
  try {
    batch = await claimCronBatch("gamification");
  } catch {
    return Response.json({ error: "Cron state unavailable" }, { status: 503 });
  }
  if (!batch)
    return Response.json({ skipped: true, reason: "Job already running" });

  const lease = batch;
  // A cold leaderboard rebuild can take longer than Netlify's 30-second
  // idle timeout, so the response is kept alive while it runs.
  return keepAliveResponse(async () => {
    try {
      const result = await runGamificationSteps(
        lease.cursor,
        Date.now() + CRON_TIME_BUDGET_MS
      );
      await lease.finish(result.nextCursor);
      return {
        status: 200,
        body: {
          capturedOn: result.capturedOn,
          ran: result.ran,
          hasMore: result.nextCursor !== null,
          ...result.summary,
        },
      };
    } catch (error) {
      // Leave the lease to expire rather than finishing it, so a crashed run
      // can't be mistaken for a completed one; the next trigger retries.
      console.error("[cron/gamification] failed:", error);
      return { status: 500, body: { error: "Gamification capture failed" } };
    }
  });
}
