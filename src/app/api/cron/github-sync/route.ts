import { validateCronRequest } from "@/lib/cron-auth";
import { claimCronBatch } from "@/lib/cron-batch";
import { CRON_TIME_BUDGET_MS } from "@/lib/cron-time-budget";
import { decryptToken } from "@/lib/crypto";
import { logError } from "@/lib/error-handler";
import { syncUserGitHubIncremental } from "@/lib/github-incremental-sync";
import { defaultSyncCheckpointStore } from "@/lib/github-sync-store";
import { invalidateUserMetricsCache } from "@/lib/metrics-cache";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const denied = validateCronRequest(req);
  if (denied) return denied;

  try {
    const batch = await claimCronBatch("github-sync");
    if (!batch) {
      return Response.json({ skipped: true, reason: "Job already running" });
    }

    let cursor = batch.cursor;
    let processed = 0;
    let failed = 0;
    let skipped = 0;
    let commitsInserted = 0;
    const started = Date.now();

    try {
      let query = supabaseAdmin
        .from("user_tokens")
        .select(
          "user_id, encrypted_token, token_iv, users(github_id, github_login)"
        )
        .order("user_id")
        .limit(50);

      if (cursor) {
        query = query.gt("user_id", cursor);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error("Incremental sync recipients unavailable");
      }

      for (const row of data ?? []) {
        if (Date.now() - started > CRON_TIME_BUDGET_MS) {
          break;
        }

        const token = decryptToken(row.encrypted_token, row.token_iv);
        const userMeta = row.users as {
          github_id?: string;
          github_login?: string;
        } | null;

        if (!token || !userMeta?.github_id || !userMeta?.github_login) {
          failed++;
          cursor = row.user_id;
          continue;
        }

        try {
          const remainingBudget = Math.max(
            2_000,
            CRON_TIME_BUDGET_MS - (Date.now() - started)
          );
          const result = await syncUserGitHubIncremental({
            userId: row.user_id,
            githubAccountId: userMeta.github_id,
            githubLogin: userMeta.github_login,
            token,
            store: defaultSyncCheckpointStore,
            maxRepos: 5,
            maxPagesPerRepo: 2,
            timeBudgetMs: Math.min(5_000, remainingBudget),
            backoff: {
              maxRetries: 1,
              maxInlineWaitMs: 2_000,
            },
          });

          if (result.alreadySyncing) {
            skipped++;
          } else {
            processed++;
            commitsInserted += result.commitsInserted;
            if (result.commitsInserted > 0) {
              await Promise.all([
                invalidateUserMetricsCache(row.user_id),
                invalidateUserMetricsCache(userMeta.github_login),
                invalidateUserMetricsCache(userMeta.github_id),
              ]);
            }
          }
        } catch (err) {
          failed++;
          logError(err, {
            endpoint: "/api/cron/github-sync",
            operation: "syncUserIncremental",
            userId: row.user_id,
          });
        }

        cursor = row.user_id;
      }

      const remaining =
        (data?.length ?? 0) === 50 ||
        processed + failed + skipped < (data?.length ?? 0);
      if (!remaining) {
        cursor = null;
      }

      return Response.json({
        processed,
        failed,
        skipped,
        commitsInserted,
        hasMore: remaining,
      });
    } finally {
      await batch.finish(cursor);
    }
  } catch (error) {
    logError(error, {
      endpoint: "/api/cron/github-sync",
      operation: "cronGithubSyncFatal",
    });
    return Response.json(
      { error: "Scheduled GitHub sync unavailable" },
      { status: 503 }
    );
  }
}

export const POST = GET;
