/**
 * Daily gamification cron: rank snapshots, progress, and season close.
 *
 * Called by GitHub Actions (hourly-jobs.yml) just after midnight UTC. The
 * work is split into steps (one leaderboard rebuild per call) so each call
 * finishes inside Netlify's 30-second edge timeout; while `hasMore` is true
 * the workflow calls again. Self-hosted deployments can call it from any
 * scheduler with `Authorization: Bearer <CRON_SECRET>`, repeating while the
 * response says `hasMore: true`.
 */

import { validateCronRequest } from "@/lib/cron-auth";
import { claimCronBatch } from "@/lib/cron-batch";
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

  try {
    const result = await runGamificationSteps(
      batch.cursor,
      Date.now() + CRON_TIME_BUDGET_MS
    );
    await batch.finish(result.nextCursor);
    return Response.json({
      capturedOn: result.capturedOn,
      ran: result.ran,
      hasMore: result.nextCursor !== null,
      ...result.summary,
    });
  } catch (error) {
    // Leave the lease to expire rather than finishing it, so a crashed run
    // can't be mistaken for a completed one; the next trigger retries.
    console.error("[cron/gamification] failed:", error);
    return Response.json(
      { error: "Gamification capture failed" },
      { status: 500 }
    );
  }
}
