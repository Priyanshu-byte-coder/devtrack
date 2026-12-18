/**
 * POST /api/ai/weekly-summary
 *
 * Generates a personalised 2–3 sentence weekly coding summary using the
 * Anthropic API.  The caller supplies aggregated weekly metrics in the
 * request body; this route validates them, enforces a per-user rate limit
 * of one generation per 24-hour window, calls the AI service, and returns
 * the summary text.
 *
 * Security
 * --------
 * - Session required — unauthenticated requests are rejected with 401.
 * - ANTHROPIC_API_KEY is read only on the server; it never appears in any
 *   response or client-accessible bundle.
 * - Metrics are validated server-side before the prompt is built.
 * - String fields (topRepo) are truncated to prevent over-long inputs.
 * - Rate limit is claimed atomically via users.last_ai_summary_at before
 *   calling the model, preventing concurrent requests from bypassing it.
 *
 * Rate limit
 * ----------
 * Maximum one generated summary per user per 24-hour rolling window.
 * The timestamp of the last generation is stored in users.last_ai_summary_at.
 * A conditional database update claims the window before generation. A 429 response
 * includes a Retry-After header (seconds until the window resets) and a
 * human-readable rateLimitReset field in the body.
 * While another request's claim is young enough that it may still be
 * generating (and may fail and give the window back), a refused request gets
 * a 409 with a short Retry-After instead of the 24h cooldown.
 */

import { after, NextResponse } from "next/server";
import { dispatchActivityAlert } from "@/lib/webhooks";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { generateWeeklySummary, type WeeklyMetrics } from "@/lib/anthropic";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";
import { getAiLocaleFromRequest } from "@/lib/ai-language";
import { checkAiQuota, refundAiQuota } from "@/lib/ai-quota";

export const dynamic = "force-dynamic";

// ── Constants ────────────────────────────────────────────────────────────────

const RATE_LIMIT_MS = 24 * 60 * 60 * 1000; // 24 hours in milliseconds
// A claim younger than this may belong to a request that is still generating:
// the model call has a 45 s budget (TOTAL_BUDGET_MS in lib/anthropic.ts), plus
// the quota check and the release. Until then a refused request can't tell
// whether that generation will succeed, so it must not report a 24h cooldown.
const GENERATION_IN_PROGRESS_MS = 60_000;
const MAX_REPO_NAME_LENGTH = 200; // guard against oversized string inputs
const MAX_REQUEST_BODY_BYTES = 8192;

// ── Input validation ─────────────────────────────────────────────────────────

function isNonNegativeInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0;
}

interface ValidationResult {
  valid: true;
  metrics: WeeklyMetrics;
}
interface ValidationError {
  valid: false;
  message: string;
}

function validateBody(body: unknown): ValidationResult | ValidationError {
  if (!body || typeof body !== "object") {
    return { valid: false, message: "Request body must be a JSON object" };
  }

  const b = body as Record<string, unknown>;

  // commits
  const commits = b.commits as Record<string, unknown> | undefined;
  if (!commits || typeof commits !== "object") {
    return { valid: false, message: "Missing or invalid field: commits" };
  }
  if (
    !isNonNegativeInt(commits.current) ||
    !isNonNegativeInt(commits.previous) ||
    typeof commits.delta !== "number" ||
    !Number.isInteger(commits.delta) ||
    !["up", "down", "same"].includes(commits.trend as string)
  ) {
    return { valid: false, message: "Invalid commits fields" };
  }

  // prs
  const prs = b.prs as Record<string, unknown> | undefined;
  if (!prs || typeof prs !== "object") {
    return { valid: false, message: "Missing or invalid field: prs" };
  }
  const thisWeek = prs.thisWeek as Record<string, unknown> | undefined;
  const lastWeek = prs.lastWeek as Record<string, unknown> | undefined;
  if (
    !thisWeek ||
    !lastWeek ||
    !isNonNegativeInt(thisWeek.opened) ||
    !isNonNegativeInt(thisWeek.merged) ||
    !isNonNegativeInt(lastWeek.opened) ||
    !isNonNegativeInt(lastWeek.merged)
  ) {
    return { valid: false, message: "Invalid prs fields" };
  }

  // streak
  if (!isNonNegativeInt(b.streak)) {
    return { valid: false, message: "Missing or invalid field: streak" };
  }

  // activeDays
  const activeDays = b.activeDays as Record<string, unknown> | undefined;
  if (
    !activeDays ||
    !isNonNegativeInt(activeDays.thisWeek) ||
    !isNonNegativeInt(activeDays.lastWeek)
  ) {
    return { valid: false, message: "Invalid activeDays fields" };
  }

  // daysIntoWeek (optional; older clients don't send it)
  const daysIntoWeek = b.daysIntoWeek;
  if (
    daysIntoWeek !== undefined &&
    (!isNonNegativeInt(daysIntoWeek) || daysIntoWeek < 1 || daysIntoWeek > 7)
  ) {
    return {
      valid: false,
      message: "Invalid daysIntoWeek: must be an integer from 1 to 7",
    };
  }

  // topRepo (nullable string)
  const topRepo = b.topRepo;
  if (topRepo !== null && typeof topRepo !== "string") {
    return {
      valid: false,
      message: "Invalid topRepo: must be a string or null",
    };
  }

  return {
    valid: true,
    metrics: {
      commits: {
        current: commits.current as number,
        previous: commits.previous as number,
        delta: commits.delta as number,
        trend: commits.trend as "up" | "down" | "same",
      },
      prs: {
        thisWeek: {
          opened: thisWeek.opened as number,
          merged: thisWeek.merged as number,
        },
        lastWeek: {
          opened: lastWeek.opened as number,
          merged: lastWeek.merged as number,
        },
      },
      streak: b.streak as number,
      topRepo:
        typeof topRepo === "string"
          ? topRepo.slice(0, MAX_REPO_NAME_LENGTH)
          : null,
      activeDays: {
        thisWeek: activeDays.thisWeek as number,
        lastWeek: activeDays.lastWeek as number,
      },
      ...(daysIntoWeek !== undefined
        ? { daysIntoWeek: daysIntoWeek as number }
        : {}),
    },
  };
}

// Clears our own claim on the 24h window. Matching on the claim timestamp
// means it never clears a newer claim made by a later request.
async function releaseClaim(userId: string, generatedAtIso: string) {
  const { error } = await supabaseAdmin
    .from("users")
    .update({ last_ai_summary_at: null })
    .eq("id", userId)
    .eq("last_ai_summary_at", generatedAtIso);

  if (error) {
    console.error(
      "[ai/weekly-summary] Failed to release generation window:",
      error
    );
  }
}

// Claims the 24h window when it is free (never used, or last used before
// windowStart). Concurrent updates are serialized by the database and only one
// can match the old timestamp.
async function claimWindow(
  userId: string,
  generatedAtIso: string,
  windowStart: string
): Promise<{ claimed: boolean; error: unknown }> {
  const { data, error } = await supabaseAdmin
    .from("users")
    .update({ last_ai_summary_at: generatedAtIso })
    .eq("id", userId)
    .or(`last_ai_summary_at.is.null,last_ai_summary_at.lte.${windowStart}`)
    .select("id")
    .maybeSingle();
  return { claimed: !error && Boolean(data), error };
}

function generationInProgress(retryAfterMs: number): Response {
  return NextResponse.json(
    {
      error:
        "A weekly summary is already being generated. Try again in a minute.",
    },
    {
      status: 409,
      headers: {
        "Retry-After": String(Math.max(1, Math.ceil(retryAfterMs / 1000))),
      },
    }
  );
}

// ── Route handler ────────────────────────────────────────────────────────────

export async function POST(req: Request): Promise<Response> {
  // 1. Authentication
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 2. Resolve application user (stable UUID required for DB operations)
  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  // 3. Parse and validate request body before claiming the generation window.
  let bodyText: string;
  try {
    bodyText = await readBoundedText(req, MAX_REQUEST_BODY_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json({ error: "Request too large" }, { status: 413 });
    }
    return NextResponse.json(
      { error: "Request body must be valid JSON" },
      { status: 400 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = JSON.parse(bodyText);
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON" },
      { status: 400 }
    );
  }

  const validation = validateBody(rawBody);
  if (!validation.valid) {
    return NextResponse.json({ error: validation.message }, { status: 400 });
  }

  // 4. Atomically claim the generation window before making a paid provider
  // call, so concurrent requests make at most one.
  const generatedAt = new Date();
  const generatedAtIso = generatedAt.toISOString();
  const windowStart = new Date(
    generatedAt.getTime() - RATE_LIMIT_MS
  ).toISOString();
  let claim = await claimWindow(user.id, generatedAtIso, windowStart);

  if (claim.error) {
    console.error(
      "[ai/weekly-summary] Failed to claim generation window:",
      claim.error
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }

  if (!claim.claimed) {
    const { data: userRow, error: userError } = await supabaseAdmin
      .from("users")
      .select("last_ai_summary_at")
      .eq("id", user.id)
      .single();

    if (userError) {
      console.error(
        "[ai/weekly-summary] Failed to fetch rate-limit timestamp:",
        userError
      );
      return NextResponse.json(
        { error: "Internal server error" },
        { status: 500 }
      );
    }

    const lastSummaryAt: string | null = userRow?.last_ai_summary_at ?? null;
    if (lastSummaryAt === null) {
      // The request that held the window failed and gave it back between our
      // claim and this read, so the window is free again: try once more.
      claim = await claimWindow(user.id, generatedAtIso, windowStart);
      if (claim.error) {
        console.error(
          "[ai/weekly-summary] Failed to claim generation window:",
          claim.error
        );
        return NextResponse.json(
          { error: "Internal server error" },
          { status: 500 }
        );
      }
      // Another request claimed it first and is generating now.
      if (!claim.claimed)
        return generationInProgress(GENERATION_IN_PROGRESS_MS);
    } else {
      const lastAt = new Date(lastSummaryAt).getTime();
      const claimAgeMs = Date.now() - lastAt;
      // That claim may still fail and be given back, so this is not the 24h
      // cooldown yet: ask the client to try again once it must have finished.
      if (claimAgeMs < GENERATION_IN_PROGRESS_MS) {
        return generationInProgress(GENERATION_IN_PROGRESS_MS - claimAgeMs);
      }

      const resetAt = new Date(lastAt + RATE_LIMIT_MS);
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((resetAt.getTime() - Date.now()) / 1000)
      );
      return NextResponse.json(
        {
          error: "Rate limit exceeded: one AI summary per 24 hours",
          rateLimitReset: resetAt.toISOString(),
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfterSeconds) },
        }
      );
    }
  }

  // Charge the shared hourly AI quota only after the 24h window is claimed, so
  // a request the window already refuses never spends the user's hourly budget.
  // A refused request gives the claim back so it does not use up the 24h window.
  const quota = await checkAiQuota(session.githubId);
  if (quota) {
    await releaseClaim(user.id, generatedAtIso);
    return quota;
  }

  // 5. Generate AI summary in the language the user picked for the UI.
  // Release the claim if generation fails so a temporary provider outage
  // does not consume the user's daily allowance.
  let summary: string | null;
  // Set when Anthropic sent a reply, even one that cannot be used. That call
  // was billed, so its quota unit stays spent.
  let answered = false;
  try {
    summary = await generateWeeklySummary(validation.metrics, {
      locale: getAiLocaleFromRequest(req),
      onAnswer: () => {
        answered = true;
      },
    });
  } catch (error) {
    console.error("[ai/weekly-summary] AI generation failed:", error);
    summary = null;
  }

  if (!summary) {
    await releaseClaim(user.id, generatedAtIso);
    // Give back the hourly AI quota charged above only when no reply came
    // back at all (no key, error, timeout). A reply that was dropped (cut off
    // at max_tokens, refused or empty) was a paid call, and refunding it would
    // let a user retry paid calls without limit. Best effort: it never throws,
    // so the 503 below is still returned.
    if (!answered) await refundAiQuota(session.githubId);

    // Anthropic unavailable — return a clear, non-blocking error so the UI
    // can show a helpful message without crashing.
    return NextResponse.json(
      { error: "AI summary service is temporarily unavailable" },
      { status: 503 }
    );
  }

  // Delivered after the response, so a slow receiver can't hold up the summary.
  after(() =>
    dispatchActivityAlert(user.id, "weekly_summary.ready", {
      summary,
      generatedAt: generatedAtIso,
    })
  );

  return NextResponse.json({
    summary,
    generatedAt: generatedAtIso,
    rateLimitReset: new Date(
      generatedAt.getTime() + RATE_LIMIT_MS
    ).toISOString(),
  });
}
