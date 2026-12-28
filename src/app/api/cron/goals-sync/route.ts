import { validateCronRequest } from "@/lib/cron-auth";
import { claimCronBatch } from "@/lib/cron-batch";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { decryptToken } from "@/lib/crypto";
import { syncGoalsForUser } from "@/lib/goals-sync";
import { CRON_TIME_BUDGET_MS } from "@/lib/cron-time-budget";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function GET(req: Request) {
  const denied = validateCronRequest(req);
  if (denied) return denied;
  try {
    const batch = await claimCronBatch("goals-sync");
    if (!batch)
      return Response.json({ skipped: true, reason: "Job already running" });
    let cursor = batch.cursor;
    // Plain cursors are completed users. A retry cursor still owes one attempt.
    const retryId = cursor?.startsWith("retry:") ? cursor.slice(6) : null;
    let processed = 0,
      retried = 0,
      failed = 0;
    const started = Date.now();
    try {
      let query = supabaseAdmin
        .from("user_tokens")
        .select("user_id,encrypted_token,token_iv,users(github_login)")
        .order("user_id")
        .limit(100);
      if (retryId) query = query.gte("user_id", retryId);
      else if (cursor) query = query.gt("user_id", cursor);
      const { data, error } = await query;
      if (error) throw new Error("Sync recipients unavailable");
      users: for (const row of data ?? []) {
        if (Date.now() - started > CRON_TIME_BUDGET_MS) break;
        const token = decryptToken(row.encrypted_token, row.token_iv);
        const login = row.users?.github_login;
        if (!token || !login) {
          failed++;
        } else {
          const firstAttempt = row.user_id === retryId ? 2 : 1;
          let rolledOver = false;
          for (let attempt = firstAttempt; attempt <= 2; attempt++) {
            if (attempt === 2) retried++;
            try {
              if (!rolledOver) {
                const { error: rolloverError } = await supabaseAdmin.rpc(
                  "rollover_goals",
                  { p_user_id: row.user_id, p_now: new Date().toISOString() }
                );
                if (rolloverError) throw new Error("Goal rollover unavailable");
                rolledOver = true;
              }
              await syncGoalsForUser(row.user_id, login, token);
              processed++;
              break;
            } catch {
              if (attempt === 2) {
                failed++;
                break;
              }
              if (Date.now() - started > CRON_TIME_BUDGET_MS) {
                cursor = `retry:${row.user_id}`;
                break users;
              }
            }
          }
        }
        cursor = row.user_id;
      }
      const remaining =
        (data?.length ?? 0) === 100 || processed + failed < (data?.length ?? 0);
      if (!remaining) cursor = null;
      return Response.json({ processed, failed, retried, hasMore: remaining });
    } finally {
      await batch.finish(cursor);
    }
  } catch {
    return Response.json(
      { error: "Scheduled goal sync unavailable" },
      { status: 503 }
    );
  }
}
