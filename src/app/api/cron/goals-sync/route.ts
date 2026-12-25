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
    // A retry cursor names the failed user. Retry once on the next call,
    // then advance even if that user remains unavailable.
    let cursor = batch.cursor;
    const retryId = cursor?.startsWith("retry:") ? cursor.slice(6) : null;
    let processed = 0, failed = 0, retrying = 0;
    const started = Date.now();
    const syncUser = async (row: {
      user_id: string;
      encrypted_token: string;
      token_iv: string;
      users: { github_login: string | null } | null;
    }) => {
      const token = decryptToken(row.encrypted_token, row.token_iv);
      if (!token || !row.users?.github_login) throw new Error("Missing GitHub credentials");
      const { error } = await supabaseAdmin.rpc("rollover_goals", {
        p_user_id: row.user_id, p_now: new Date().toISOString(),
      });
      if (error) throw new Error("Goal rollover unavailable");
      await syncGoalsForUser(row.user_id, row.users.github_login, token);
    };
    try {
      const recipients = () => supabaseAdmin
        .from("user_tokens")
        .select("user_id,encrypted_token,token_iv,users(github_login)")
        .order("user_id");
      if (retryId) {
        const { data, error } = await recipients().eq("user_id", retryId).limit(1);
        if (error) throw new Error("Retry recipient unavailable");
        if (data?.[0]) {
          try { await syncUser(data[0]); processed++; }
          catch { failed++; }
        }
        cursor = retryId;
      }
      let query = recipients().limit(100);
      if (cursor) query = query.gt("user_id", cursor);
      const { data, error } = await query;
      if (error) throw new Error("Sync recipients unavailable");
      let remaining = (data?.length ?? 0) === 100;
      for (const row of data ?? []) {
        if (Date.now() - started > CRON_TIME_BUDGET_MS) {
          remaining = true;
          break;
        }
        try {
          await syncUser(row);
          processed++;
          cursor = row.user_id;
        } catch {
          cursor = `retry:${row.user_id}`;
          retrying++;
          remaining = true;
          break;
        }
      }
      if (!remaining) cursor = null;
      return Response.json({ processed, failed, retrying, hasMore: remaining });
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
