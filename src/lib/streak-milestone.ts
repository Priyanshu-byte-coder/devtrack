import { supabaseAdmin } from "@/lib/supabase";
import { dispatchToAllWebhooks } from "@/lib/webhooks";

/**
 * Record a weekly streak milestone (7, 14, 21, ... days) and fire its webhooks
 * once: `streak.milestone_reached`, and the legacy `streak.milestone`.
 *
 * The streak route runs on every dashboard load, which may first happen days
 * after a milestone, so the last one the streak has passed is recorded. That
 * also means it is called many times for the same milestone. `ignoreDuplicates` with `.select()` returns a row
 * only when this call inserted it. A row that already exists returns nothing,
 * so the webhook does not fire again.
 */
export async function checkAndRecordMilestone(
  userId: string,
  currentStreak: number
): Promise<void> {
  const milestone = currentStreak - (currentStreak % 7);
  if (milestone < 7) return;

  const { data, error } = await supabaseAdmin
    .from("streak_milestones")
    .upsert(
      { user_id: userId, streak_count: milestone },
      { onConflict: "user_id,streak_count", ignoreDuplicates: true }
    )
    .select("id");

  if (error || !data || data.length === 0) return;

  const payload = {
    streakCount: milestone,
    achievedAt: new Date().toISOString(),
  };
  await Promise.allSettled(
    ["streak.milestone", "streak.milestone_reached"].map((event) =>
      dispatchToAllWebhooks(userId, event, payload)
    )
  );
}
