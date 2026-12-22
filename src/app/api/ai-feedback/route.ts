/**
 * POST /api/ai-feedback
 *
 * Records a "Was this helpful?" rating for an AI output (#4378), starting
 * with the AI Mentor weekly summary. The output text itself is never sent
 * or stored: the caller identifies the output with an outputKey (e.g. the
 * summary's day identifier), and the row is unique on
 * (user_id, feature, output_key), so clicking again updates the existing
 * rating instead of creating a duplicate.
 *
 * Security
 * --------
 * - Session required — unauthenticated requests are rejected with 401.
 * - The user id always comes from the session, never from the body, so a
 *   caller can only ever rate as themselves. The table itself is
 *   service-role only (RLS on, no anon/authenticated grants), matching
 *   sibling tables.
 * - Body fields are validated against the shared enums in
 *   @/lib/ai-feedback; the database CHECK constraints enforce the same
 *   rules. A reason is only accepted for not-helpful ratings.
 * - Per-user rate limit (fixed window, in-memory like the local fallback
 *   in @/lib/ai-quota): feedback is cheap, but a script should not be able
 *   to churn rows. This does not consume AI quota — no model call is made.
 */

import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";
import {
  AI_FEEDBACK_FEATURES,
  AI_FEEDBACK_REASONS,
  AI_FEEDBACK_SOURCES,
  type AiFeedbackSubmission,
} from "@/lib/ai-feedback";

export const dynamic = "force-dynamic";

// ── Constants ────────────────────────────────────────────────────────────────

const MAX_REQUEST_BODY_BYTES = 4096;
const MAX_OUTPUT_KEY_LENGTH = 200;
const MAX_MODEL_LENGTH = 100;

// Generous for a human re-rating, tight enough to stop row churn.
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const RATE_LIMIT_PER_USER = 30;
const rateLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: RATE_LIMIT_WINDOW_MS,
});

// ── Input validation ─────────────────────────────────────────────────────────

type ValidationResult =
  | { valid: true; submission: AiFeedbackSubmission }
  | { valid: false; message: string };

function validateBody(body: unknown): ValidationResult {
  if (!body || typeof body !== "object") {
    return { valid: false, message: "Request body must be a JSON object" };
  }

  const b = body as Record<string, unknown>;

  if (
    typeof b.feature !== "string" ||
    !(AI_FEEDBACK_FEATURES as readonly string[]).includes(b.feature)
  ) {
    return { valid: false, message: "Missing or invalid field: feature" };
  }

  if (
    typeof b.outputKey !== "string" ||
    b.outputKey.trim().length === 0 ||
    b.outputKey.length > MAX_OUTPUT_KEY_LENGTH
  ) {
    return { valid: false, message: "Missing or invalid field: outputKey" };
  }

  if (typeof b.helpful !== "boolean") {
    return { valid: false, message: "Missing or invalid field: helpful" };
  }

  const reason = b.reason ?? null;
  if (
    reason !== null &&
    (typeof reason !== "string" ||
      !(AI_FEEDBACK_REASONS as readonly string[]).includes(reason))
  ) {
    return { valid: false, message: "Invalid field: reason" };
  }
  if (b.helpful && reason !== null) {
    return {
      valid: false,
      message: "reason is only accepted for not-helpful ratings",
    };
  }

  if (
    typeof b.source !== "string" ||
    !(AI_FEEDBACK_SOURCES as readonly string[]).includes(b.source)
  ) {
    return { valid: false, message: "Missing or invalid field: source" };
  }

  const model = b.model ?? null;
  if (
    model !== null &&
    (typeof model !== "string" || model.length > MAX_MODEL_LENGTH)
  ) {
    return { valid: false, message: "Invalid field: model" };
  }

  return {
    valid: true,
    submission: {
      feature: b.feature as AiFeedbackSubmission["feature"],
      outputKey: b.outputKey.trim(),
      helpful: b.helpful,
      reason: reason as AiFeedbackSubmission["reason"],
      source: b.source as AiFeedbackSubmission["source"],
      model: typeof model === "string" && model.trim() ? model.trim() : null,
    },
  };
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

  // 3. Parse and validate the request body.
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
  const { submission } = validation;

  // 4. Per-user rate limit, checked after validation so malformed requests
  // do not spend a legitimate user's budget.
  const limit = rateLimiter.check(
    `ai-feedback:user:${user.id}`,
    RATE_LIMIT_PER_USER
  );
  if (!limit.allowed) {
    const retryAfterSeconds = Math.max(
      1,
      limit.reset - Math.floor(Date.now() / 1000)
    );
    return NextResponse.json(
      { error: "Rate limit exceeded: too many feedback submissions" },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } }
    );
  }

  // 5. Upsert on the unique (user_id, feature, output_key) key so re-rating
  // the same output updates the row instead of creating a duplicate.
  const { data, error } = await supabaseAdmin
    .from("ai_feedback")
    .upsert(
      {
        user_id: user.id,
        feature: submission.feature,
        output_key: submission.outputKey,
        helpful: submission.helpful,
        reason: submission.reason,
        source: submission.source,
        model: submission.model,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,feature,output_key" }
    )
    .select("feature, output_key, helpful, reason, updated_at")
    .single();

  if (error) {
    console.error("[ai-feedback] Failed to save feedback:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    feature: data.feature,
    outputKey: data.output_key,
    helpful: data.helpful,
    reason: data.reason,
    updatedAt: data.updated_at,
  });
}
