import { supabaseAdmin } from "@/lib/supabase";
import { dispatchToAllWebhooks } from "@/lib/webhooks";

/**
 * Record a weekly streak milestone (7, 14, 21, ... days) and fire its webhooks
 * once: `streak.milestone_reached`, and the legacy `streak.milestone`.
 *
 * The streak route runs on every dashboard load, so this is called many times
 * on the same milestone day. `ignoreDuplicates` with `.select()` returns a row
 * only when this call inserted it. A row that already exists returns nothing,
 * so the webhook does not fire again.
 */
export async function checkAndRecordMilestone(
  userId: string,
  currentStreak: number
): Promise<void> {
  if (currentStreak < 7 || currentStreak % 7 !== 0) return;

  const { data, error } = await supabaseAdmin
    .from("streak_milestones")
    .upsert(
      { user_id: userId, streak_count: currentStreak },
      { onConflict: "user_id,streak_count", ignoreDuplicates: true }
    )
    .select("id");

  if (error || !data || data.length === 0) return;

  const payload = {
    streakCount: currentStreak,
    achievedAt: new Date().toISOString(),
  };
  await Promise.allSettled(
    ["streak.milestone", "streak.milestone_reached"].map((event) =>
      dispatchToAllWebhooks(userId, event, payload)
    )
  );
}
