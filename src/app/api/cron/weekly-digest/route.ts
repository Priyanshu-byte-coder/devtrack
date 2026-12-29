/**
 * Weekly coding digest cron endpoint.
 *
 * Called by .github/workflows/hourly-jobs.yml at 09:00 UTC, with catch-up
 * runs later in the day because GitHub sometimes delays or drops a scheduled
 * run. The cooldown below still limits each user to one digest a week, and
 * DAILY_SEND_LIMIT counts every send in the last 24 hours, so extra runs never
 * send more than the mail plan allows. Users not reached get theirs the next
 * day.
 * Self-hosted deployments can call this route from any external scheduler
 * by supplying:  Authorization: Bearer <CRON_SECRET>
 *
 * Execution model
 * ───────────────
 * 1. Authenticate via CRON_SECRET (fail-closed when env var is absent).
 * 2. Fetch opted-in users in paginated batches of PAGE_SIZE (50) to avoid
 *    loading the entire user table into memory and hitting Vercel timeout
 *    limits on large deployments.
 * 3. Skip users whose last digest was sent within the past 6 days
 *    (idempotency guard prevents duplicate sends on re-runs) and users the
 *    weekly board shows did nothing this week, then claim the
 *    user by moving last_digest_sent_at in one conditional update, so two
 *    overlapping runs never both send. A send that does not go out gives the
 *    claim back.
 * 4. Fetch weekly metrics via GITHUB_TOKEN when configured; fall back
 *    to sending the email without metrics when the token is absent.
 * 5. Render HTML + plain-text email and POST to Resend.
 * 6. The claim from step 3 is the send record; there is no later write.
 * 7. Within each page, process users in bounded parallel sub-batches
 *    (BATCH_SIZE = 5) via Promise.allSettled so one failure never blocks
 *    the rest.
 * 8. Return { totalUsersProcessed, emailsSent, emailsFailed, skippedCount,
 *    skippedInactive, errors }.
 *
 * Backward-compatible contract:
 *   • `message: "No users opted in"` when zero opted-in rows exist.
 *   • Auth errors return the same 401 / 500 shapes as before.
 */

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  buildDigestMetrics,
  buildDigestMetricsFromBoard,
  buildUnsubscribeUrl,
} from "@/lib/weekly-digest";
import type { DigestBoardEntry } from "@/lib/weekly-digest";
import { savedLeaderboard } from "@/lib/leaderboard";
import { leaderboardWeekLabel } from "@/lib/leaderboard-period";
import { rankEntriesByScoreV2 } from "@/lib/gamification/ranking";
import { buildDigestHtml, buildDigestText } from "@/lib/digest-email";
import { validateCronRequest } from "@/lib/cron-auth";
import { CRON_TIME_BUDGET_MS } from "@/lib/cron-time-budget";
import type { DigestMetrics } from "@/lib/weekly-digest";

export const dynamic = "force-dynamic";

// Users who received a digest within the past 6 days are skipped so a
// duplicate cron trigger does not send two emails in the same week.
const DIGEST_COOLDOWN_MS = 6 * 24 * 60 * 60 * 1000;

// Rows fetched per Supabase query — keeps each DB round-trip bounded and
// prevents loading the entire users table into serverless memory.
const PAGE_SIZE = 50;

// Maximum users processed in parallel within a fetched page.
const BATCH_SIZE = 5;

// Resend's free plan sends 100 emails a day. Sends recorded in the last 24
// hours count against this, so several calls or runs in one day share it (a
// batch can add up to BATCH_SIZE - 1 more). Users not reached are still
// outside the cooldown and get theirs on a later run.
const DAILY_SEND_LIMIT = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

// Resend allows a few requests per second; a 429 is retried after this pause.
const RATE_LIMIT_RETRY_MS = 1100;
// Leave room within the cron budget for the rest of the batch and its response.
const RESEND_TIMEOUT_MS = 8000;

// ─── Types ────────────────────────────────────────────────────────────────────

interface UserRow {
  id?: string;
  github_login: string;
  email: string;
  timezone?: string | null;
  last_digest_sent_at?: string | null;
}

interface SendError {
  user: string;
  error: string;
}

type SendResult = {
  ok: boolean;
  skipped?: boolean;
  uncertain?: boolean;
  error?: string;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * True when the weekly board shows no commits, no pull requests and no active
 * days for this member. An email that would only say "0 commits" is skipped:
 * it reads like spam and uses up the daily send limit that active members
 * need. Nothing is claimed, so a member who becomes active later in the week
 * gets their digest on a later run. Members missing from the board are never
 * treated as inactive; their week is unknown.
 */
function isInactiveWeek(entry: DigestBoardEntry | undefined): boolean {
  if (!entry) return false;
  return (
    entry.commits === 0 && entry.prs === 0 && (entry.activeDays ?? 0) === 0
  );
}

/**
 * Send one digest email via Resend.
 * Returns { ok: true } on success, { ok: false, error } on failure.
 * When RESEND_API_KEY is absent the call is skipped rather than failed, so a
 * self-hosted deployment using an external mailer is not reported as broken.
 * Those users are counted under skippedUnconfigured in the response.
 */
async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl?: string;
}): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return { ok: true, skipped: true };
  }

  const from =
    process.env.RESEND_FROM_EMAIL ?? "DevTrack <digest@devtrack.live>";

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RESEND_TIMEOUT_MS);
  try {
    const send = () =>
      fetch("https://api.resend.com/emails", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          from,
          to: params.to,
          subject: params.subject,
          html: params.html,
          text: params.text,
          // Gmail and Yahoo show their own "Unsubscribe" button for these and
          // treat mail without them as more likely spam.
          ...(params.unsubscribeUrl && {
            headers: {
              "List-Unsubscribe": `<${params.unsubscribeUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          }),
        }),
      });

    let res = await send();
    if (res.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, RATE_LIMIT_RETRY_MS));
      res = await send();
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "(no body)");
      return { ok: false, error: `Resend HTTP ${res.status}: ${body}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      // A network error can occur after Resend accepted the message.
      uncertain: true,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timeout);
  }
}

type Claim =
  | { status: "claimed"; claimedAt: string }
  | { status: "taken" }
  | { status: "error" };

/**
 * Claim a user's digest before sending it. The row changes only while
 * last_digest_sent_at still holds the value this run read, so when two runs
 * overlap (a cut-off call retried while the first is still working) one wins
 * and the other skips the user. Claiming first also means a failed write stops
 * the email, instead of being ignored and sent again by the next run.
 */
async function claimDigest(
  userId: string,
  previous: string | null
): Promise<Claim> {
  const claimedAt = new Date().toISOString();
  const update = supabaseAdmin
    .from("users")
    .update({ last_digest_sent_at: claimedAt })
    .eq("id", userId);
  const { data, error } = await (
    previous === null
      ? update.is("last_digest_sent_at", null)
      : update.eq("last_digest_sent_at", previous)
  ).select("id");
  if (error) {
    console.error(`[weekly-digest] Could not claim ${userId}:`, error);
    return { status: "error" };
  }
  return data?.length ? { status: "claimed", claimedAt } : { status: "taken" };
}

/**
 * Give a claim back after a digest that did not go out, so the next run tries
 * the user again. If this write fails the user waits for the next cooldown.
 */
async function releaseDigest(
  userId: string,
  claimedAt: string,
  previous: string | null
): Promise<void> {
  const { error } = await supabaseAdmin
    .from("users")
    .update({ last_digest_sent_at: previous })
    .eq("id", userId)
    .eq("last_digest_sent_at", claimedAt);
  if (error) {
    console.error(`[weekly-digest] Could not release ${userId}:`, error);
  }
}

/**
 * How many digests went out in the last 24 hours. Returns null when the count
 * can't be read, so the caller sends nothing rather than risk the mail limit.
 */
async function sentInLastDay(): Promise<number | null> {
  const since = new Date(Date.now() - DAY_MS).toISOString();
  const { count, error } = await supabaseAdmin
    .from("users")
    .select("id", { count: "exact", head: true })
    .gte("last_digest_sent_at", since);
  if (error) {
    console.error("[weekly-digest] Could not count today's sends:", error);
    return null;
  }
  return count ?? 0;
}

/**
 * Fetch a user's metrics, then render and send their email.
 */
async function sendDigest(
  user: UserRow,
  weekLabel: string,
  githubToken: string | undefined,
  boardEntry: DigestBoardEntry | undefined,
  place?: { rank: number; players: number }
): Promise<{
  status: "sent" | "failed" | "skipped_unconfigured";
  error?: string;
  retainClaim?: boolean;
}> {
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
      metrics = await buildDigestMetrics(
        user.github_login,
        githubToken,
        user.id ? { id: user.id, timezone: user.timezone } : undefined
      );
    } catch (err) {
      // Log and continue — the email is still delivered without live metrics.
      console.warn(
        `[weekly-digest] Metrics fetch failed for ${user.github_login}:`,
        err
      );
    }
  }

  // ── Build unsubscribe URL ─────────────────────────────────────────────────
  const unsubscribeUrl = user.id
    ? buildUnsubscribeUrl(user.id)
    : `${(process.env.NEXTAUTH_URL ?? "").replace(/\/$/, "")}/settings`;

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
  const result = await sendEmail({
    to: user.email,
    subject: `Your weekly coding digest — ${weekLabel}`,
    html,
    text,
    // One-click unsubscribe (RFC 8058) only works with the signed link; the
    // settings-page fallback can't take a POST.
    unsubscribeUrl: user.id ? unsubscribeUrl : undefined,
  });

  if (!result.ok) {
    return {
      status: "failed",
      error: result.error,
      retainClaim: result.uncertain,
    };
  }

  if (result.skipped) {
    return {
      status: "skipped_unconfigured",
    };
  }

  return {
    status: "sent",
  };
}

/**
 * Process a single user: check the cooldown, claim the user, then fetch
 * metrics and send. A digest that does not go out gives the claim back.
 */
async function processUser(
  user: UserRow,
  weekLabel: string,
  githubToken: string | undefined,
  boardEntry: DigestBoardEntry | undefined,
  place?: { rank: number; players: number }
): Promise<{
  status:
    | "sent"
    | "failed"
    | "skipped_cooldown"
    | "skipped_inactive"
    | "skipped_unconfigured";
  error?: string;
}> {
  // ── Cooldown guard ────────────────────────────────────────────────────────
  if (user.last_digest_sent_at) {
    const lastSent = new Date(user.last_digest_sent_at).getTime();
    if (Date.now() - lastSent < DIGEST_COOLDOWN_MS) {
      return { status: "skipped_cooldown" };
    }
  }

  // ── Inactive week ─────────────────────────────────────────────────────────
  if (isInactiveWeek(boardEntry)) return { status: "skipped_inactive" };

  // ── Claim ─────────────────────────────────────────────────────────────────
  // A user without an id can't be claimed (or recorded), as before.
  let claim: Claim | null = null;
  if (user.id) {
    const previous = user.last_digest_sent_at ?? null;
    claim = await claimDigest(user.id, previous);
    if (claim.status === "taken") return { status: "skipped_cooldown" };
    if (claim.status === "error") {
      return { status: "failed", error: "Could not claim the digest" };
    }
  }

  const release = async () => {
    if (user.id && claim?.status === "claimed") {
      await releaseDigest(
        user.id,
        claim.claimedAt,
        user.last_digest_sent_at ?? null
      );
    }
  };

  try {
    const result = await sendDigest(
      user,
      weekLabel,
      githubToken,
      boardEntry,
      place
    );
    // Do not immediately retry an email whose delivery is unknown.
    if (result.status !== "sent" && !result.retainClaim) await release();
    return result;
  } catch (err) {
    await release();
    throw err;
  }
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
    const sentBefore = await sentInLastDay();
    if (sentBefore === null) {
      return NextResponse.json(
        { error: "Could not count recent sends" },
        { status: 500 }
      );
    }
    if (sentBefore >= DAILY_SEND_LIMIT) {
      return NextResponse.json({
        success: true,
        emailsSent: 0,
        sentInLastDay: sentBefore,
        limitReached: true,
        hasMore: false,
      });
    }

    const referenceTime = new Date();
    const weekLabel = leaderboardWeekLabel(referenceTime.getTime());
    const githubToken = process.env.GITHUB_TOKEN || undefined;

    // One read of the saved weekly board covers every user's numbers. Never
    // build it here: a build takes longer than Netlify lets this request
    // run, and every call timed out with a 504 while the week board was
    // missing (2026-12-12). Without a board, each user's week comes from
    // GitHub search instead.
    const savedBoard = await savedLeaderboard("week", {
      allowStale: true,
      }).catch(() => null);
    const generatedAt = savedBoard ?
      new Date(savedBoard.generatedAt)
      : null;
    const weekBoard =
      generatedAt &&
      !Number.isNaN(generatedAt.getTime()) &&
      generatedAt.toISOString().slice(0, 10) ===
      referenceTime.toISOString().slice(0, 10)
      ? savedBoard
      : null;
        
    const boardById = new Map<string, DigestBoardEntry>(
      (weekBoard?.leaders.commits ?? []).map((e) => [e.id, e])
    );
    // Rank the way the site does (ties broken by legacy score, then username),
    // so the email shows the same place as the leaderboard.
    const ranked = rankEntriesByScoreV2(weekBoard?.leaders.commits ?? []);
    const placeById = new Map(
      ranked.map((e) => [e.id, { rank: e.rankV2, players: ranked.length }])
    );

    let totalUsersProcessed = 0;
    let emailsSent = 0;
    let emailsFailed = 0;
    let skippedCount = 0;
    let skippedInactive = 0;
    let skippedUnconfigured = 0;
    let limitReached = false;
    let timeBudgetReached = false;
    const started = Date.now();
    const errors: SendError[] = [];

    // 2. Page through opted-in users so no single query loads the full table.
    let page = 0;
    let hasMore = true;

    while (hasMore && !limitReached && !timeBudgetReached) {
      const { data: users, error } = await supabaseAdmin
        .from("users")
        .select("id, github_login, email, timezone, last_digest_sent_at")
        .eq("weekly_digest_opt_in", true)
        .not("email", "is", null)
        // Without an order Postgres may return rows in a different order on
        // each page, and the claim rewrites rows mid-run (#4172).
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
        if (sentBefore + emailsSent + emailsFailed >= DAILY_SEND_LIMIT) {
          limitReached = true;
          break;
        }
        // Stop before the host's function timeout. Users not reached yet
        // have no recent last_digest_sent_at, so the next call picks them up.
        if (Date.now() - started > CRON_TIME_BUDGET_MS) {
          timeBudgetReached = true;
          break;
        }
        const batch = (users as UserRow[]).slice(i, i + BATCH_SIZE);

        const results = await Promise.allSettled(
          batch.map((user) =>
            processUser(
              user,
              weekLabel,
              githubToken,
              user.id ? boardById.get(user.id) : undefined,
              user.id ? placeById.get(user.id) : undefined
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
            } else if (status === "skipped_inactive") {
              skippedInactive++;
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
      `[weekly-digest] done — processed:${totalUsersProcessed} sent:${emailsSent} failed:${emailsFailed} skipped:${skippedCount} inactive:${skippedInactive} unconfigured:${skippedUnconfigured} limitReached:${limitReached}`
    );

    return NextResponse.json({
      success: true,
      totalUsersProcessed,
      emailsSent,
      emailsFailed,
      skippedCount,
      skippedInactive,
      skippedUnconfigured,
      sentInLastDay: sentBefore + emailsSent,
      limitReached,
      timeBudgetReached,
      hasMore: timeBudgetReached,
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
