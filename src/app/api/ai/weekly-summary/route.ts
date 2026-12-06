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
 */

import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { generateWeeklySummary, type WeeklyMetrics } from "@/lib/anthropic";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";
import { getAiLocaleFromRequest } from "@/lib/ai-language";

export const dynamic = "force-dynamic";

// ── Constants ────────────────────────────────────────────────────────────────

const RATE_LIMIT_MS = 24 * 60 * 60 * 1000; // 24 hours in milliseconds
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
    },
  };
}

// ── Route handler ────────────────────────────────────────────────────────────

function getCooldown(timestamp: string | null, now = Date.now()) {
  if (timestamp === null) return { eligible: true, rateLimitReset: null };
  if (typeof timestamp !== "string") return null;
  const reset = new Date(Date.parse(timestamp) + RATE_LIMIT_MS);
  if (!Number.isFinite(reset.getTime())) return null;
  return reset.getTime() <= now
    ? { eligible: true, rateLimitReset: null }
    : { eligible: false, rateLimitReset: reset.toISOString() };
}

export async function GET(): Promise<NextResponse> {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const session = await getServerSession(authOptions);
    if (!session?.githubId) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers }
      );
    }

    // The POST user resolver can provision missing users. A status check only
    // reads the same user row via the GitHub ID from the authenticated session.
    const { data, error } = await supabaseAdmin
      .from("users")
      .select("last_ai_summary_at")
      .eq("github_id", session.githubId)
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      return NextResponse.json(
        { error: "User not found" },
        { status: 404, headers }
      );
    }
    const cooldown = getCooldown(data.last_ai_summary_at);
    if (!cooldown) throw new Error("Invalid quota timestamp");
    return NextResponse.json(cooldown, { headers });
  } catch (error) {
    console.error("[ai/weekly-summary] Failed to check availability:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers }
    );
  }
}

export async function POST(req: Request): Promise<NextResponse> {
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
  // call. Concurrent updates are serialized by the database and only one can
  // match the old timestamp.
  const generatedAt = new Date();
  const generatedAtIso = generatedAt.toISOString();
  const windowStart = new Date(
    generatedAt.getTime() - RATE_LIMIT_MS
  ).toISOString();
  const { data: claim, error: claimError } = await supabaseAdmin
    .from("users")
    .update({ last_ai_summary_at: generatedAtIso })
    .eq("id", user.id)
    .or(`last_ai_summary_at.is.null,last_ai_summary_at.lte.${windowStart}`)
    .select("id")
    .maybeSingle();

  if (claimError) {
    console.error(
      "[ai/weekly-summary] Failed to claim generation window:",
      claimError
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }

  if (!claim) {
    const { data: userRow, error: userError } = await supabaseAdmin
      .from("users")
      .select("last_ai_summary_at")
      .eq("id", user.id)
      .single();

    const cooldown = userRow && getCooldown(userRow.last_ai_summary_at);
    if (userError || !cooldown) {
      console.error(
        "[ai/weekly-summary] Failed to fetch rate-limit timestamp:",
        userError
      );
      return NextResponse.json(
        { error: "Internal server error" },
        { status: 500 }
      );
    }

    if (cooldown.rateLimitReset === null) {
      return NextResponse.json(
        {
          error: "Generation availability changed. Please try again.",
          code: "WEEKLY_SUMMARY_CLAIM_CHANGED",
        },
        { status: 409 }
      );
    }

    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((Date.parse(cooldown.rateLimitReset) - Date.now()) / 1000)
    );
    return NextResponse.json(
      {
        error: "Rate limit exceeded: one AI summary per 24 hours",
        rateLimitReset: cooldown.rateLimitReset,
      },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfterSeconds) },
      }
    );
  }

  // 5. Generate AI summary in the language the user picked for the UI.
  // Release the claim if generation fails so a temporary provider outage
  // does not consume the user's daily allowance.
  let summary: string | null;
  try {
    summary = await generateWeeklySummary(validation.metrics, {
      locale: getAiLocaleFromRequest(req),
    });
  } catch (error) {
    console.error("[ai/weekly-summary] AI generation failed:", error);
    summary = null;
  }

  if (!summary) {
    const { error: releaseError } = await supabaseAdmin
      .from("users")
      .update({ last_ai_summary_at: null })
      .eq("id", user.id)
      .eq("last_ai_summary_at", generatedAtIso);

    if (releaseError) {
      console.error(
        "[ai/weekly-summary] Failed to release generation window:",
        releaseError
      );
    }

    // Anthropic unavailable — return a clear, non-blocking error so the UI
    // can show a helpful message without crashing.
    return NextResponse.json(
      { error: "AI summary service is temporarily unavailable" },
      { status: 503 }
    );
  }

  return NextResponse.json({
    summary,
    generatedAt: generatedAtIso,
    rateLimitReset: new Date(
      generatedAt.getTime() + RATE_LIMIT_MS
    ).toISOString(),
  });
}
