/**
 * POST /api/ai/weekly-summary
 *
 * Generates a personalised 2–3 sentence weekly coding summary using the
 * Anthropic API. Metrics come from the authenticated weekly-summary
 * computation, not from the request body. The body may only name which
 * linked account to summarise. The route enforces one generation per user
 * per 24 hours, drops model text that cites numbers the metrics do not
 * contain, and returns the summary.
 *
 * Security
 * --------
 * - Session required — unauthenticated requests are rejected with 401.
 * - ANTHROPIC_API_KEY is read only on the server; it never appears in any
 *   response or client-accessible bundle.
 * - Client-supplied counts and repository names are ignored.
 * - The request body is capped before it is parsed.
 * - Rate limit is enforced server-side via users.last_ai_summary_at.
 *
 * Rate limit
 * ----------
 * Maximum one generated summary per user per 24-hour rolling window.
 * The timestamp is written only after a grounded summary is produced.
 * A failed model call or an ungrounded reply does not consume the window.
 * A 429 response includes a Retry-After header (seconds until the window
 * resets) and a rateLimitReset field in the body.
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { generateWeeklySummary } from "@/lib/anthropic";
import { GET as getWeeklyMetrics } from "@/app/api/metrics/weekly-summary/route";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";
import {
  parseWeeklyAccountId,
  weeklyMetricsFromSummary,
} from "@/lib/weekly-ai-metrics";
import { unsupportedQuantities } from "@/lib/weekly-ai-grounding";

export const dynamic = "force-dynamic";

// ── Constants ────────────────────────────────────────────────────────────────

const RATE_LIMIT_MS = 24 * 60 * 60 * 1000; // 24 hours in milliseconds
const MAX_BODY_BYTES = 2_048;

function metricsRequest(
  request: Request,
  accountId: string | null
): NextRequest {
  const url = new URL("/api/metrics/weekly-summary", request.url);
  if (accountId) url.searchParams.set("accountId", accountId);
  return new NextRequest(url, { headers: request.headers });
}

async function readAccountSelection(
  req: Request
): Promise<
  { ok: true; accountId: string | null } | { ok: false; response: NextResponse }
> {
  let raw: string;
  try {
    raw = await readBoundedText(req, MAX_BODY_BYTES);
  } catch (error) {
    const tooLarge = error instanceof RequestBodyTooLargeError;
    return {
      ok: false,
      response: NextResponse.json(
        { error: tooLarge ? "Request too large" : "Invalid body" },
        { status: tooLarge ? 413 : 400 }
      ),
    };
  }

  if (raw.trim() === "") return { ok: true, accountId: null };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Request body must be valid JSON" },
        { status: 400 }
      ),
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Request body must be a JSON object" },
        { status: 400 }
      ),
    };
  }

  const accountId = parseWeeklyAccountId(
    (parsed as Record<string, unknown>).accountId
  );
  if (accountId === "invalid") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Invalid accountId" },
        { status: 400 }
      ),
    };
  }
  return { ok: true, accountId };
}

// ── Route handler ────────────────────────────────────────────────────────────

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

  // 3. Rate limit check — read last_ai_summary_at from users table
  const { data: userRow, error: userError } = await supabaseAdmin
    .from("users")
    .select("last_ai_summary_at")
    .eq("id", user.id)
    .single();

  if (userError) {
    console.error("[ai/weekly-summary] Failed to fetch user row:", userError);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }

  if (userRow?.last_ai_summary_at) {
    const lastAt = new Date(userRow.last_ai_summary_at).getTime();
    const elapsed = Date.now() - lastAt;
    if (elapsed < RATE_LIMIT_MS) {
      const resetAt = new Date(lastAt + RATE_LIMIT_MS);
      const retryAfterSeconds = Math.ceil((RATE_LIMIT_MS - elapsed) / 1000);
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

  // 4. Optional account selection. Counts in the body are not trusted.
  const selection = await readAccountSelection(req);
  if (!selection.ok) return selection.response;

  // 5. Load the same weekly metrics the dashboard charts use.
  const metricsResponse = await getWeeklyMetrics(
    metricsRequest(req, selection.accountId)
  );
  if (!metricsResponse.ok) {
    const status = metricsResponse.status === 404 ? 404 : 503;
    return NextResponse.json(
      {
        error:
          status === 404
            ? "Account not found"
            : "Weekly metrics are temporarily unavailable",
      },
      { status }
    );
  }

  let metricsPayload: unknown;
  try {
    metricsPayload = await metricsResponse.json();
  } catch {
    return NextResponse.json(
      { error: "Weekly metrics are temporarily unavailable" },
      { status: 503 }
    );
  }
  const metrics = weeklyMetricsFromSummary(metricsPayload);
  if (!metrics) {
    return NextResponse.json(
      { error: "Weekly metrics are temporarily unavailable" },
      { status: 503 }
    );
  }

  // 6. Generate AI summary from the server metrics only.
  const summary = await generateWeeklySummary(metrics);
  const ungrounded = summary ? unsupportedQuantities(summary, metrics) : [];

  if (!summary || ungrounded.length > 0) {
    if (ungrounded.length > 0) {
      console.warn(
        "[ai/weekly-summary] Dropped summary with unsupported quantities:",
        ungrounded.join(", ")
      );
    }
    // Anthropic unavailable — return a clear, non-blocking error so the UI
    // can show a helpful message without crashing.
    return NextResponse.json(
      { error: "AI summary service is temporarily unavailable" },
      { status: 503 }
    );
  }

  // 6. Persist rate-limit timestamp (fire-and-forget; non-fatal on failure)
  const now = new Date().toISOString();
  const { error: updateError } = await supabaseAdmin
    .from("users")
    .update({ last_ai_summary_at: now })
    .eq("id", user.id);

  if (updateError) {
    // Not fatal — the summary is returned regardless.
    console.error(
      "[ai/weekly-summary] Failed to update last_ai_summary_at:",
      updateError
    );
  }

  const resetAt = new Date(Date.now() + RATE_LIMIT_MS);

  return NextResponse.json({
    summary,
    generatedAt: now,
    rateLimitReset: resetAt.toISOString(),
  });
}
