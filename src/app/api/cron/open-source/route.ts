/**
 * Daily open-source contributions sync: collects merged PRs into 1,000+ star
 * public repositories for a bounded batch of public members.
 *
 * Triggered once a day by .github/workflows/hourly-jobs.yml, which calls
 * again while the response says `hasMore: true`. Each call picks up where the
 * last one stopped, so every member is refreshed within a few days.
 *
 * GitHub allows 30 searches a minute, about 15 members. When that runs out,
 * `retryAfterSeconds` tells the workflow how long to wait before its next call.
 */

import { validateCronRequest } from "@/lib/cron-auth";
import { CRON_TIME_BUDGET_MS } from "@/lib/cron-time-budget";
import { claimCronBatch } from "@/lib/cron-batch";
import { syncAllMembersOpenSourceContributions } from "@/lib/open-source-contributions";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Search limits reset within a minute. Anything longer is left for tomorrow. */
const MAX_WAIT_SECONDS = 90;

/** Seconds until GitHub accepts requests again, or null if not worth waiting. */
function secondsToWait(resetAt: string | undefined): number | null {
  if (!resetAt) return null;
  // Two more, in case GitHub's clock is slightly behind ours.
  const seconds = Math.ceil((Date.parse(resetAt) - Date.now()) / 1000) + 2;
  return seconds <= MAX_WAIT_SECONDS ? Math.max(1, seconds) : null;
}

export async function GET(req: Request) {
  const denied = validateCronRequest(req);
  if (denied) return denied;

  let batch: Awaited<ReturnType<typeof claimCronBatch>>;
  try {
    batch = await claimCronBatch("open-source");
  } catch {
    return Response.json({ error: "Cron state unavailable" }, { status: 503 });
  }
  if (!batch) {
    return Response.json({ skipped: true, reason: "Job already running" });
  }

  let syncCompleted = false;
  try {
    const summary = await syncAllMembersOpenSourceContributions(
      new Date(),
      undefined,
      batch.cursor,
      Date.now() + CRON_TIME_BUDGET_MS
    );
    syncCompleted = true;
    // Released with no cursor means "done" to the admin Jobs page, so a run
    // that synced nobody keeps its lease until that expires.
    if (!summary.noToken || summary.nextCursor)
      await batch.finish(summary.nextCursor);
    if (summary.noToken) {
      // Not a success: nobody was synced. The cursor is kept, and the failed
      // status shows in the workflow instead of a green run. 500, not 503:
      // the workflow retries 502/503/504 as a cut-off function, which would
      // burn about five minutes before failing for a token that is not coming.
      return Response.json(
        { ...summary, error: "No GitHub token available", hasMore: false },
        { status: 500 }
      );
    }
    if (summary.rateLimited) {
      // Calling again before the limit resets syncs no one (2026-12-14: ten
      // calls in a row). Wait out a short one. Otherwise stop; the next daily
      // run continues from the saved cursor.
      const wait = secondsToWait(summary.rateLimitResetAt);
      return Response.json({
        ...summary,
        hasMore: wait !== null,
        ...(wait !== null ? { retryAfterSeconds: wait } : {}),
      });
    }
    return Response.json({ ...summary, hasMore: summary.nextCursor !== null });
  } catch (error) {
    console.error("[cron/open-source] failed:", error);
    if (!syncCompleted && batch.cursor) {
      try {
        await batch.finish(batch.cursor);
      } catch (finishError) {
        console.error(
          "[cron/open-source] failed to release lease:",
          finishError
        );
      }
    }
    return Response.json({ error: "Open-source sync failed" }, { status: 500 });
  }
}
