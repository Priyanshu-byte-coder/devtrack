import "server-only";
import { supabaseAdmin } from "@/lib/supabase";

/**
 * Atomic quota claim for POST /api/ai/weekly-summary.
 *
 * Why this exists
 * ---------------
 * Reading `users.last_ai_summary_at` and writing it back in a later statement
 * is not a rate limit: two concurrent requests both read the old value, both
 * pass the check, and both call the AI service. The claim below is a single
 * conditional UPDATE, so Postgres decides the winner:
 *
 *   UPDATE users SET last_ai_summary_at = $now
 *    WHERE id = $user
 *      AND (last_ai_summary_at IS NULL OR last_ai_summary_at <= $cutoff)
 *   RETURNING last_ai_summary_at;
 *
 * Concurrent statements on the same row serialize on the row lock. The loser
 * re-evaluates the predicate against the winner's committed row under READ
 * COMMITTED (EvalPlanQual) and therefore updates zero rows. A 200 response
 * with an empty array means "not claimed"; an error means the quota could not
 * be checked at all, which callers must treat as fail-closed.
 *
 * The cutoff is inclusive (`<=`, not `<`) so "exactly 24 hours ago" is
 * allowed, matching the route's `elapsed < RATE_LIMIT_MS` pre-check.
 */

export const WEEKLY_SUMMARY_RATE_LIMIT_MS = 24 * 60 * 60 * 1000;

export interface WeeklySummaryClaim {
  /** Timestamp written by this request; also the rollback CAS key. */
  claimedAt: string;
  /** Value the claim replaced, restored by a rollback. `null` for a first use. */
  previous: string | null;
}

export type ClaimWeeklySummaryQuotaResult =
  | ({ status: "claimed" } & WeeklySummaryClaim)
  | { status: "rate_limited" }
  | { status: "error"; error: unknown };

export type ReleaseWeeklySummaryQuotaResult =
  { ok: true; released: boolean } | { ok: false; error: unknown };

/**
 * Attempts to take the 24-hour quota window for `userId`.
 *
 * `previousLast` is the value observed by the caller's pre-check. It is only
 * used as the rollback target, and it is safe to use: the column can only move
 * forward through a claim or backward through a compare-and-swap rollback to
 * exactly the value that claim replaced, so an observed value stays a valid
 * restore target. If the column moved forward to a *new* claim, this claim is
 * refused and no rollback is attempted.
 */
export async function claimWeeklySummaryQuota(
  userId: string,
  previousLast: string | null,
  now: Date = new Date()
): Promise<ClaimWeeklySummaryQuotaResult> {
  const claimedAt = now.toISOString();
  const cutoff = new Date(
    now.getTime() - WEEKLY_SUMMARY_RATE_LIMIT_MS
  ).toISOString();

  const { data, error } = await supabaseAdmin
    .from("users")
    .update({ last_ai_summary_at: claimedAt })
    .eq("id", userId)
    .or(`last_ai_summary_at.is.null,last_ai_summary_at.lte.${cutoff}`)
    .select("last_ai_summary_at");

  if (error) {
    return { status: "error", error };
  }

  if (!Array.isArray(data)) {
    return {
      status: "error",
      error: new Error(
        "Unexpected weekly summary quota claim response: expected an array"
      ),
    };
  }

  // `data.length === 0` is the normal "lost the race / window still open"
  // outcome. `id` is the primary key, so a successful claim matches one row.
  if (data.length === 0) {
    return { status: "rate_limited" };
  }

  if (data.length > 1) {
    return {
      status: "error",
      error: new Error(
        `Unexpected weekly summary quota claim response: updated ${data.length} rows`
      ),
    };
  }

  return { status: "claimed", claimedAt, previous: previousLast };
}

/**
 * Releases a claim this request made, restoring the timestamp it replaced.
 *
 * The second `eq` is the compare-and-swap: the update only applies while
 * `last_ai_summary_at` still holds this request's claim. A newer claim (which
 * can only appear once the window has elapsed) is never overwritten, and a
 * repeated release updates nothing. Never throws: callers must be able to
 * report their original failure unchanged.
 */
export async function releaseWeeklySummaryQuota(
  userId: string,
  claim: WeeklySummaryClaim
): Promise<ReleaseWeeklySummaryQuotaResult> {
  try {
    const { data, error } = await supabaseAdmin
      .from("users")
      .update({ last_ai_summary_at: claim.previous })
      .eq("id", userId)
      .eq("last_ai_summary_at", claim.claimedAt)
      .select("last_ai_summary_at");

    if (error) {
      return { ok: false, error };
    }

    return { ok: true, released: (data?.length ?? 0) === 1 };
  } catch (error) {
    return { ok: false, error };
  }
}
