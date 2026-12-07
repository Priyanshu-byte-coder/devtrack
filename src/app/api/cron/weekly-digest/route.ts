/**
 * Weekly coding digest cron endpoint.
 *
 * Triggered by Vercel Cron every day at 09:00 UTC (see vercel.json). The
 * cooldown below still limits each user to one digest a week; running daily
 * lets a run that hit DAILY_SEND_LIMIT finish the rest the next day.
 * Self-hosted deployments can call this route from any external scheduler
 * by supplying:  Authorization: Bearer <CRON_SECRET>
 *
 * Execution model
 * ───────────────
 * 1. Authenticate via CRON_SECRET (fail-closed when env var is absent).
 * 2. Fetch opted-in users in paginated batches of PAGE_SIZE (50) to avoid
 *    loading the entire user table into memory and hitting Vercel timeout
 *    limits on large deployments.
 * 3. Skip users with a recent send or unresolved claim.
 * 4. Fetch weekly metrics via GITHUB_TOKEN when configured; fall back
 *    to sending the email without metrics when the token is absent.
 * 5. Render the email and claim the delivery in the database before sending.
 * 6. Record a successful send or release the claim after a definite rejection.
 * 7. Within each page, process users in bounded parallel sub-batches
 *    (BATCH_SIZE = 5) via Promise.allSettled so one failure never blocks
 *    the rest.
 * 8. Return { totalUsersProcessed, emailsSent, emailsFailed, skippedCount, errors }.
 *
 * Backward-compatible contract:
 *   • `message: "No users opted in"` when zero opted-in rows exist.
 *   • Auth errors return the same 401 / 500 shapes as before.
 */

import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  buildDigestMetrics,
  buildDigestMetricsFromBoard,
  buildUnsubscribeUrl,
} from "@/lib/weekly-digest";
import type { DigestBoardEntry } from "@/lib/weekly-digest";
import { getLeaderboardData } from "@/lib/leaderboard";
import { buildDigestHtml, buildDigestText } from "@/lib/digest-email";
import { validateCronRequest } from "@/lib/cron-auth";
import type { DigestMetrics } from "@/lib/weekly-digest";

export const dynamic = "force-dynamic";

// Recent sends and unresolved claims both count toward the six-day cooldown.
const DIGEST_COOLDOWN_MS = 6 * 24 * 60 * 60 * 1000;

// Rows fetched per Supabase query — keeps each DB round-trip bounded and
// prevents loading the entire users table into serverless memory.
const PAGE_SIZE = 50;

// Maximum users processed in parallel within a fetched page.
const BATCH_SIZE = 5;

// Resend's free plan sends 100 emails a day. Stop after this many attempts so
// a run never goes over (a batch can add up to BATCH_SIZE - 1 more); users not
// reached are still outside the cooldown and get theirs on the next day's run.
const DAILY_SEND_LIMIT = 90;

// Resend allows a few requests per second; a 429 is retried after this pause.
const RATE_LIMIT_RETRY_MS = 1100;

// ─── Types ────────────────────────────────────────────────────────────────────

interface UserRow {
  id: string;
  github_login: string;
  email: string;
  timezone?: string | null;
  last_digest_sent_at?: string | null;
  weekly_digest_claimed_at?: string | null;
}

interface SendError {
  user: string;
  error: string;
}

type SendResult =
  { ok: true } | { ok: false; rejected: boolean; error: string };

// ─── Helpers ──────────────────────────────────────────────────────────────────

function currentWeekLabel(): string {
  const now = new Date();
  const dayOfWeek = now.getDay();
  const daysToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(now);
  monday.setDate(now.getDate() + daysToMonday);
  return monday.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/**
 * Send one digest email via Resend.
 * A definite rejection can be retried in the next run. A lost response or a
 * server error leaves delivery uncertain and keeps the cooldown in effect.
 */
async function sendEmail(
  params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    unsubscribeUrl: string;
  },
  apiKey: string
): Promise<SendResult> {
  const from =
    process.env.RESEND_FROM_EMAIL ?? "DevTrack <digest@devtrack.live>";
  const idempotencyKey = `weekly-digest/${randomUUID()}`;

  try {
    const send = () =>
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          from,
          to: params.to,
          subject: params.subject,
          html: params.html,
          text: params.text,
          // Gmail and Yahoo show their own "Unsubscribe" button for these and
          // treat mail without them as more likely spam.
          headers: {
            "List-Unsubscribe": `<${params.unsubscribeUrl}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        }),
      });

    let res = await send();
    if (res.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, RATE_LIMIT_RETRY_MS));
      res = await send();
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "(no body)");
      return {
        ok: false,
        rejected:
          res.status >= 400 &&
          res.status < 500 &&
          res.status !== 408 &&
          res.status !== 409,
        error: `Resend HTTP ${res.status}: ${body}`,
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      rejected: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function claimDigest(user: UserRow): Promise<string | null> {
  const now = Date.now();
  const claimedAt = new Date(now).toISOString();
  const cutoff = new Date(now - DIGEST_COOLDOWN_MS).toISOString();
  const { data, error } = await supabaseAdmin
    .from("users")
    .update({ weekly_digest_claimed_at: claimedAt })
    .eq("id", user.id)
    .eq("weekly_digest_opt_in", true)
    .eq("email", user.email)
    .or(`last_digest_sent_at.is.null,last_digest_sent_at.lte.${cutoff}`)
    .or(
      `weekly_digest_claimed_at.is.null,weekly_digest_claimed_at.lte.${cutoff}`
    )
    .select("id");

  if (error)
    throw new Error("Failed to claim weekly digest delivery", { cause: error });
  return data?.length ? claimedAt : null;
}

async function finishDigestClaim(
  userId: string,
  claimedAt: string,
  sent: boolean
): Promise<void> {
  try {
    const { error } = await supabaseAdmin
      .from("users")
      .update({
        weekly_digest_claimed_at: null,
        ...(sent && { last_digest_sent_at: new Date().toISOString() }),
      })
      .eq("id", userId)
      .eq("weekly_digest_claimed_at", claimedAt);
    if (error) throw error;
  } catch (err) {
    // The unresolved claim still prevents a duplicate if Resend accepted it.
    console.error(`[weekly-digest] Failed to finish claim for ${userId}:`, err);
  }
}

/**
 * Process a single user: check cooldown, fetch metrics, render and send email,
 * then record the send timestamp.
 */
async function processUser(
  user: UserRow,
  weekLabel: string,
  githubToken: string | undefined,
  boardEntry: DigestBoardEntry | undefined,
  place?: { rank: number; players: number }
): Promise<{
  status: "sent" | "failed" | "skipped_cooldown" | "skipped_unconfigured";
  error?: string;
}> {
  // ── Cooldown guard ────────────────────────────────────────────────────────
  const cooldownCutoff = Date.now() - DIGEST_COOLDOWN_MS;
  if (
    [user.last_digest_sent_at, user.weekly_digest_claimed_at].some(
      (timestamp) => timestamp && Date.parse(timestamp) > cooldownCutoff
    )
  ) {
    return { status: "skipped_cooldown" };
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return { status: "skipped_unconfigured" };
  }

  // ── Metric aggregation ────────────────────────────────────────────────────
  // Prefer the week the leaderboard already computed; search GitHub only for
  // someone missing from it.
  let metrics: DigestMetrics | null = null;
  if (boardEntry) {
    metrics = await buildDigestMetricsFromBoard(
      boardEntry,
      user.github_login,
      githubToken,
      place
    );
  } else if (githubToken) {
    try {
      metrics = await buildDigestMetrics(user.github_login, githubToken);
    } catch (err) {
      // Log and continue — the email is still delivered without live metrics.
      console.warn(
        `[weekly-digest] Metrics fetch failed for ${user.github_login}:`,
        err
      );
    }
  }

  // ── Build unsubscribe URL ─────────────────────────────────────────────────
  const unsubscribeUrl = buildUnsubscribeUrl(user.id);

  // ── Render email ──────────────────────────────────────────────────────────
  const emailData = {
    githubLogin: user.github_login,
    metrics,
    unsubscribeUrl,
    weekLabel,
  };

  const html = buildDigestHtml(emailData);
  const text = buildDigestText(emailData);

  // ── Send ──────────────────────────────────────────────────────────────────
  const claimedAt = await claimDigest(user);
  if (!claimedAt) return { status: "skipped_cooldown" };

  const result = await sendEmail(
    {
      to: user.email,
      subject: `Your weekly coding digest — ${weekLabel}`,
      html,
      text,
      unsubscribeUrl,
    },
    apiKey
  );

  if (!result.ok) {
    if (result.rejected) await finishDigestClaim(user.id, claimedAt, false);
    return {
      status: "failed",
      error: result.error,
    };
  }

  await finishDigestClaim(user.id, claimedAt, true);

  return {
    status: "sent",
  };
}

// ─── Route handler ────────────────────────────────────────────────────────────

export async function GET(request: Request) {
  // 1. Authenticate via the centralized hardening utility
  const authValidationError = validateCronRequest(request);
  if (authValidationError) {
    // Returns the exact pre-baked 401 or 500 NextResponse generated by the helper
    return authValidationError;
  }

  try {
    const weekLabel = currentWeekLabel();
    const githubToken = process.env.GITHUB_TOKEN || undefined;

    // One read of the cached weekly board covers every user's numbers.
    const weekBoard = await getLeaderboardData(false, { period: "week" }).catch(
      () => null
    );
    const boardById = new Map<string, DigestBoardEntry>(
      (weekBoard?.leaders.commits ?? []).map((e) => [e.id, e])
    );
    // The site ranks the board by score; the email shows the same place.
    const byScore = [...(weekBoard?.leaders.commits ?? [])].sort(
      (a, b) => (b.scoreV2 ?? 0) - (a.scoreV2 ?? 0)
    );
    const placeById = new Map(
      byScore.map((e, i) => [e.id, { rank: i + 1, players: byScore.length }])
    );

    let totalUsersProcessed = 0;
    let emailsSent = 0;
    let emailsFailed = 0;
    let skippedCount = 0;
    let skippedUnconfigured = 0;
    let limitReached = false;
    const errors: SendError[] = [];

    // 2. Page through opted-in users so no single query loads the full table.
    let page = 0;
    let hasMore = true;

    while (hasMore && !limitReached) {
      const { data: users, error } = await supabaseAdmin
        .from("users")
        .select(
          "id, github_login, email, timezone, last_digest_sent_at, weekly_digest_claimed_at"
        )
        .eq("weekly_digest_opt_in", true)
        .not("email", "is", null)
        // Without an order Postgres may return rows in a different order on
        // each page, and sending digests rewrites rows mid-run (#4172).
        .order("id")
        .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

      if (error) {
        console.error("[weekly-digest] Error fetching users:", error);
        return NextResponse.json(
          { error: "Internal Server Error" },
          { status: 500 }
        );
      }

      if (!users?.length) break;

      totalUsersProcessed += users.length;

      // 3. Within each page, send in parallel sub-batches to cap concurrency.
      for (let i = 0; i < users.length; i += BATCH_SIZE) {
        if (emailsSent + emailsFailed >= DAILY_SEND_LIMIT) {
          limitReached = true;
          break;
        }
        const batch = (users as UserRow[]).slice(i, i + BATCH_SIZE);

        const results = await Promise.allSettled(
          batch.map((user) =>
            processUser(
              user,
              weekLabel,
              githubToken,
              boardById.get(user.id),
              placeById.get(user.id)
            )
          )
        );

        for (let j = 0; j < results.length; j++) {
          const user = batch[j];
          const result = results[j];

          if (result.status === "rejected") {
            emailsFailed++;
            errors.push({
              user: user.github_login,
              error:
                result.reason instanceof Error
                  ? result.reason.message
                  : String(result.reason),
            });
          } else {
            const { status, error: sendError } = result.value;
            if (status === "sent") {
              emailsSent++;
            } else if (status === "failed") {
              emailsFailed++;
              errors.push({
                user: user.github_login,
                error: sendError ?? "Unknown error",
              });
            } else if (status === "skipped_cooldown") {
              skippedCount++;
            } else if (status === "skipped_unconfigured") {
              // No mailer configured. Not a success and not a failure, but it
              // must be counted or the outcome vanishes from the response.
              skippedUnconfigured++;
            }
          }
        }
      }

      // A partial page means we've reached the last page.
      hasMore = users.length === PAGE_SIZE;
      page++;
    }

    if (totalUsersProcessed === 0) {
      return NextResponse.json({ message: "No users opted in" });
    }

    console.log(
      `[weekly-digest] done — processed:${totalUsersProcessed} sent:${emailsSent} failed:${emailsFailed} skipped:${skippedCount} unconfigured:${skippedUnconfigured} limitReached:${limitReached}`
    );

    return NextResponse.json({
      success: true,
      totalUsersProcessed,
      emailsSent,
      emailsFailed,
      skippedCount,
      skippedUnconfigured,
      limitReached,
      errors,
    });
  } catch (err) {
    console.error("[weekly-digest] Cron failed:", err);
    return NextResponse.json(
      { error: "Failed to process digests" },
      { status: 500 }
    );
  }
}
