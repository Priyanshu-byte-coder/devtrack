/**
 * Daily open-source contributions sync: collects merged PRs into 1,000+ star
 * public repositories for a bounded batch of public members.
 *
 * Triggered once a day by .github/workflows/hourly-jobs.yml, which calls
 * again while the response says `hasMore: true`. Each call picks up where the
 * last one stopped, so every member is refreshed within a few days.
 */

import { validateCronRequest } from "@/lib/cron-auth";
import { CRON_TIME_BUDGET_MS } from "@/lib/cron-time-budget";
import { claimCronBatch } from "@/lib/cron-batch";
import { syncAllMembersOpenSourceContributions } from "@/lib/open-source-contributions";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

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
    const retryAfterSeconds = summary.rateLimited
      ? summary.retryAfterSeconds
      : undefined;
    return Response.json({
      ...summary,
      // Once GitHub rate-limits the server token, every further call this
      // run is refused at once (2026-12-14: ten calls in a row synced no
      // one). End the run, unless the limit resets within the wait budget:
      // then the workflow sleeps that long and calls again, which is what
      // gets the whole member list refreshed instead of 15 a night (#5585).
      hasMore:
        summary.nextCursor !== null &&
        (!summary.rateLimited || retryAfterSeconds !== undefined),
    });
  } catch (error) {
    console.error("[cron/open-source] failed:", error);
    if (!syncCompleted) {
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
