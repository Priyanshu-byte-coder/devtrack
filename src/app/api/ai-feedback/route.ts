import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import {
  upstashRateLimitFixedWindow,
  getUpstashConfig,
} from "@/lib/upstash-rest";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const LIMIT = 30;
const WINDOW_SECONDS = 60 * 60;

// Used only when Upstash Redis is not configured.
const memoryLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: WINDOW_SECONDS * 1000,
  pruneIntervalMs: WINDOW_SECONDS * 1000,
  maxEntries: 10_000,
});

const FEATURES = ["ai_mentor_summary"];
const RATINGS = ["up", "down"];
const REASONS = ["inaccurate", "too_generic", "wrong_numbers", "other"];
const SOURCES = ["ai", "fallback"];

function isOneOf(value: unknown, allowed: string[]): value is string {
  return typeof value === "string" && allowed.includes(value);
}

function isShortString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

async function isAllowed(userId: string): Promise<boolean> {
  const key = `ai-feedback:${userId}`;
  if (getUpstashConfig()) {
    const result = await upstashRateLimitFixedWindow({
      key,
      limit: LIMIT,
      windowSeconds: WINDOW_SECONDS,
    });
    return result.allowed;
  }
  return memoryLimiter.check(key, LIMIT).allowed;
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 }
    );
  }

  const { feature, outputKey, rating, source } = body as Record<
    string,
    unknown
  >;
  const reason = (body as Record<string, unknown>).reason ?? null;
  const model = (body as Record<string, unknown>).model ?? null;

  if (
    !isOneOf(feature, FEATURES) ||
    !isShortString(outputKey, 64) ||
    !isOneOf(rating, RATINGS) ||
    !isOneOf(source, SOURCES) ||
    (reason !== null && (rating !== "down" || !isOneOf(reason, REASONS))) ||
    (model !== null && !isShortString(model, 100))
  ) {
    return NextResponse.json({ error: "Invalid feedback" }, { status: 400 });
  }

  if (!(await isAllowed(user.id))) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Try again later." },
      { status: 429, headers: { "Retry-After": String(WINDOW_SECONDS) } }
    );
  }

  const { error } = await supabaseAdmin.from("ai_feedback").upsert(
    {
      user_id: user.id,
      feature,
      output_key: outputKey,
      rating,
      reason,
      source,
      model,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,feature,output_key" }
  );

  if (error) {
    console.error("[ai-feedback] save failed", error);
    return NextResponse.json(
      { error: "Failed to save feedback" },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
