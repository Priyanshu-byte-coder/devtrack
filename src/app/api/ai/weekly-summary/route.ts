/**
 * POST /api/ai/weekly-summary
 *
 * Generates a personalised 2–3 sentence weekly coding summary using the
 * Anthropic API.  The caller supplies aggregated weekly metrics in the
 * request body; this route enforces an 8 KiB body limit before parsing,
 * validates the metrics, atomically claims a short-lived generation lease
 * via PostgreSQL RPC, calls the AI service, and atomically records the
 * 24-hour quota timestamp upon completion.
 *
 * Security & Concurrency
 * ----------------------
 * - Session required — unauthenticated requests are rejected with 401.
 * - Request body is bounded to 8 KiB while streaming via readBoundedText().
 * - ANTHROPIC_API_KEY is read only on the server; it never appears in any
 *   response or client-accessible bundle.
 * - Metrics are validated server-side before claiming quota or building the prompt.
 * - String fields (topRepo) are truncated to prevent over-long inputs.
 * - Concurrency & 24-hour rate limit are enforced atomically in PostgreSQL
 *   via claim_weekly_ai_summary / complete_weekly_ai_summary /
 *   release_weekly_ai_summary using a fenced UUID lease token.
 */

import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { generateWeeklySummary, type WeeklyMetrics } from "@/lib/anthropic";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";

export const dynamic = "force-dynamic";

// ── Constants ────────────────────────────────────────────────────────────────

const RATE_LIMIT_MS = 24 * 60 * 60 * 1000; // 24 hours in milliseconds
const MAX_BODY_BYTES = 8192; // 8 KiB ceiling before JSON.parse
const LEASE_DURATION_SECONDS = 120; // covers worst-case Anthropic timeout/retries
const MAX_REPO_NAME_LENGTH = 200; // guard against oversized string inputs

// ── Input validation ─────────────────────────────────────────────────────────

function isNonNegativeInt(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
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
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { valid: false, message: "Request body must be a JSON object" };
  }

  const b = body as Record<string, unknown>;

  // commits
  const commits = b.commits as Record<string, unknown> | undefined;
  if (!commits || typeof commits !== "object" || Array.isArray(commits)) {
    return { valid: false, message: "Missing or invalid field: commits" };
  }
  if (
    !isNonNegativeInt(commits.current) ||
    !isNonNegativeInt(commits.previous) ||
    typeof commits.delta !== "number" ||
    !Number.isSafeInteger(commits.delta) ||
    !["up", "down", "same"].includes(commits.trend as string)
  ) {
    return { valid: false, message: "Invalid commits fields" };
  }

  // prs
  const prs = b.prs as Record<string, unknown> | undefined;
  if (!prs || typeof prs !== "object" || Array.isArray(prs)) {
    return { valid: false, message: "Missing or invalid field: prs" };
  }
  const thisWeek = prs.thisWeek as Record<string, unknown> | undefined;
  const lastWeek = prs.lastWeek as Record<string, unknown> | undefined;
  if (
    !thisWeek ||
    typeof thisWeek !== "object" ||
    !lastWeek ||
    typeof lastWeek !== "object" ||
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
    typeof activeDays !== "object" ||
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

// ── Reservation helpers ──────────────────────────────────────────────────────

interface ClaimResult {
  status?: string;
  reset_at?: string;
  lease_until?: string;
}

interface CompleteResult {
  completed?: boolean;
  generated_at?: string;
  rate_limit_reset?: string;
}

function secondsUntil(isoTimestamp: unknown, fallbackSeconds: number): number {
  if (typeof isoTimestamp !== "string") return fallbackSeconds;
  const targetMs = Date.parse(isoTimestamp);
  if (!Number.isFinite(targetMs)) return fallbackSeconds;
  return Math.max(1, Math.ceil((targetMs - Date.now()) / 1000));
}

function normalizeIso(isoTimestamp: unknown, fallbackMs: number): string {
  if (typeof isoTimestamp === "string") {
    const parsed = Date.parse(isoTimestamp);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date(fallbackMs).toISOString();
}

async function releaseLease(userId: string, token: string): Promise<void> {
  try {
    const { error } = await supabaseAdmin.rpc("release_weekly_ai_summary", {
      p_user_id: userId,
      p_token: token,
    });
    if (error) {
      console.error("[ai/weekly-summary] Failed to release lease:", error);
    }
  } catch (err) {
    console.error("[ai/weekly-summary] Failed to release lease:", err);
  }
}

// ── Route handler ────────────────────────────────────────────────────────────

export async function POST(req: Request): Promise<NextResponse> {
  // 1. Authentication
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 2. Read request body with a streaming 8 KiB limit before parsing JSON
  let rawBodyText: string;
  try {
    rawBodyText = await readBoundedText(req, MAX_BODY_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json(
        { error: "Request body too large" },
        { status: 413 }
      );
    }
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 }
    );
  }

  // 3. Parse JSON
  let rawBody: unknown;
  try {
    rawBody = JSON.parse(rawBodyText);
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON" },
      { status: 400 }
    );
  }

  // 4. Validate payload before touching the database or claiming quota
  const validation = validateBody(rawBody);
  if (!validation.valid) {
    return NextResponse.json({ error: validation.message }, { status: 400 });
  }

  // 5. Resolve application user (stable UUID/text key required for DB operations)
  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  // 6. Atomically claim a short-lived generation lease (and enforce 24h quota)
  const leaseToken = crypto.randomUUID();
  const { data: claimData, error: claimError } = await supabaseAdmin.rpc(
    "claim_weekly_ai_summary",
    {
      p_user_id: user.id,
      p_token: leaseToken,
      p_lease_seconds: LEASE_DURATION_SECONDS,
    }
  );

  if (claimError || !claimData || typeof claimData !== "object") {
    console.error(
      "[ai/weekly-summary] Failed to claim quota lease:",
      claimError
    );
    return NextResponse.json(
      { error: "AI summary reservation is temporarily unavailable" },
      { status: 503 }
    );
  }

  const claim = claimData as ClaimResult;

  if (claim.status === "not_found") {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  if (claim.status === "rate_limited") {
    const resetAt = normalizeIso(claim.reset_at, Date.now() + RATE_LIMIT_MS);
    const retryAfterSeconds = secondsUntil(
      claim.reset_at,
      Math.ceil(RATE_LIMIT_MS / 1000)
    );
    return NextResponse.json(
      {
        error: "Rate limit exceeded: one AI summary per 24 hours",
        rateLimitReset: resetAt,
      },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfterSeconds) },
      }
    );
  }

  if (claim.status === "in_progress") {
    const retryAfterSeconds = secondsUntil(
      claim.lease_until,
      LEASE_DURATION_SECONDS
    );
    return NextResponse.json(
      { error: "Weekly summary generation is already in progress" },
      {
        status: 409,
        headers: { "Retry-After": String(retryAfterSeconds) },
      }
    );
  }

  if (claim.status !== "claimed") {
    console.error("[ai/weekly-summary] Unexpected claim status:", claimData);
    return NextResponse.json(
      { error: "AI summary reservation is temporarily unavailable" },
      { status: 503 }
    );
  }

  // 7. Generate AI summary (release lease on any failure or exception)
  let summary: string | null = null;
  try {
    summary = await generateWeeklySummary(validation.metrics);
  } catch (err) {
    console.error("[ai/weekly-summary] AI generation failed:", err);
    await releaseLease(user.id, leaseToken);
    return NextResponse.json(
      { error: "AI summary service is temporarily unavailable" },
      { status: 503 }
    );
  }

  if (!summary) {
    // Anthropic unavailable — release the reservation so the user can retry
    // without losing their 24-hour quota window.
    await releaseLease(user.id, leaseToken);
    return NextResponse.json(
      { error: "AI summary service is temporarily unavailable" },
      { status: 503 }
    );
  }

  // 8. Atomically finalize completion with token fencing (fail closed on error)
  const { data: completeData, error: completeError } = await supabaseAdmin.rpc(
    "complete_weekly_ai_summary",
    {
      p_user_id: user.id,
      p_token: leaseToken,
    }
  );

  const completion =
    completeData && typeof completeData === "object"
      ? (completeData as CompleteResult)
      : null;

  if (completeError || !completion?.completed) {
    console.error(
      "[ai/weekly-summary] Failed to finalize weekly summary lease:",
      completeError ?? completeData
    );
    await releaseLease(user.id, leaseToken);
    return NextResponse.json(
      { error: "Failed to persist summary quota state" },
      { status: 503 }
    );
  }

  const nowMs = Date.now();
  const generatedAt = normalizeIso(completion.generated_at, nowMs);
  const rateLimitReset = normalizeIso(
    completion.rate_limit_reset,
    nowMs + RATE_LIMIT_MS
  );

  return NextResponse.json({
    summary,
    generatedAt,
    rateLimitReset,
  });
}
