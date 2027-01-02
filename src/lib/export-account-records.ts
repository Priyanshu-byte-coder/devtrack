import "server-only";
import { checkedExportQuery } from "@/lib/export-query";
import { supabaseAdmin } from "@/lib/supabase";

/** Before the tables exist nothing is stored, so there is nothing to export. */
function unlessNoTable<T extends { error: { code?: string } | null }>(
  result: T
): T | null {
  return ["42P01", "PGRST205"].includes(result.error?.code ?? "")
    ? null
    : checkedExportQuery(result);
}

/**
 * What both exports say about how an account came to DevTrack, when it was
 * used, and what an admin decided about its leaderboard numbers. Other people
 * stay out of it: not who referred them, nor which admin.
 */
export async function readAccountRecords(userId: string, githubId: string) {
  const [source, days, block, review] = await Promise.all([
    supabaseAdmin
      .from("signup_sources")
      .select(
        "source, medium, campaign, link_code, referrer_host, landing, via_user_id, created_at"
      )
      .eq("user_id", userId)
      .maybeSingle(),
    // Kept for 400 days, so they fit in one response.
    supabaseAdmin
      .from("user_activity_days")
      .select("day")
      .eq("user_id", userId)
      .order("day", { ascending: false }),
    supabaseAdmin
      .from("leaderboard_blocks")
      .select("reason, created_at")
      .eq("github_id", githubId)
      .maybeSingle(),
    supabaseAdmin
      .from("admin_reviews")
      .select("note, created_at")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  const found = unlessNoTable(source)?.data;
  const { via_user_id, ...signupSource } = found ?? { via_user_id: null };
  return {
    signupSource: found
      ? { ...signupSource, through_a_member: via_user_id !== null }
      : null,
    activeDays: (unlessNoTable(days)?.data ?? []).map(({ day }) => day),
    leaderboardBlock: unlessNoTable(block)?.data ?? null,
    leaderboardReview: unlessNoTable(review)?.data ?? null,
  };
}
