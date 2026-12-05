import type { NextRequest } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { getLocalDateString } from "@/lib/date-utils";
import { resolveStreakTimeZone } from "@/lib/streak-timezone";
import {
  cacheDelete,
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";

export const dynamic = "force-dynamic";

type FreezeContext = { userId: string; timeZone: string } | { error: Response };

/**
 * Authenticates the user and resolves the calendar timezone using the same
 * precedence as `/api/metrics/streak`: saved non-UTC account preference first,
 * then the requested browser timezone, falling back to UTC.
 */
async function resolveFreezeContext(req: NextRequest): Promise<FreezeContext> {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return { error: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) {
    return {
      error: Response.json({ error: "User not found" }, { status: 404 }),
    };
  }

  const { data: userRow, error: tzError } = await supabaseAdmin
    .from("users")
    .select("timezone")
    .eq("id", user.id)
    .single();

  if (tzError) {
    return {
      error: Response.json(
        { error: "Failed to resolve timezone" },
        { status: 500 }
      ),
    };
  }

  const requestedTimeZone = req.nextUrl.searchParams.get("timezone");

  try {
    const timeZone = resolveStreakTimeZone(
      userRow?.timezone ?? null,
      requestedTimeZone
    );
    return { userId: user.id, timeZone };
  } catch {
    return {
      error: Response.json({ error: "Invalid timezone" }, { status: 400 }),
    };
  }
}

async function invalidateFreezeCache(
  userId: string,
  timeZone: string
): Promise<void> {
  const keys = [metricsCacheKey(userId, "streak_freeze", { timeZone })];
  if (timeZone !== "UTC") {
    keys.push(metricsCacheKey(userId, "streak_freeze", { timeZone: "UTC" }));
  }
  await Promise.all(keys.map((key) => cacheDelete(key)));
}

// GET /api/streak/freeze
// Returns whether the user currently has an unused freeze available.
export async function GET(req: NextRequest) {
  const ctx = await resolveFreezeContext(req);
  if ("error" in ctx) return ctx.error;

  // timeZone is included in the cache key so users in different timezones
  // (or a user whose timezone setting changes) don't read a stale
  // "hasFreeze" computed against the wrong calendar day.
  const cacheKey = metricsCacheKey(ctx.userId, "streak_freeze", {
    timeZone: ctx.timeZone,
  });
  const bypass = isMetricsCacheBypassed(req);

  const status = await withMetricsCache(
    {
      bypass,
      key: cacheKey,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS.streak_freeze,
    },
    async () => getFreezeStatus(ctx.userId, ctx.timeZone)
  );

  return Response.json(status);
}

async function getFreezeStatus(userId: string, timeZone: string) {
  const today = getLocalDateString(timeZone);

  const { data: pending } = await supabaseAdmin
    .from("streak_freezes")
    .select("id, freeze_date")
    .eq("user_id", userId)
    .gte("freeze_date", today)
    .limit(1);

  const hasFreeze = Array.isArray(pending) && pending.length > 0;

  return { hasFreeze, freezeDate: hasFreeze ? pending![0].freeze_date : null };
}

// POST /api/streak/freeze
// Inserts a freeze for today (in the user's local timezone). Fails if the
// user already holds an unused freeze.
export async function POST(req: NextRequest) {
  const ctx = await resolveFreezeContext(req);
  if ("error" in ctx) return ctx.error;

  const today = getLocalDateString(ctx.timeZone);

  // Prevent users from stockpiling unused freezes
  const { count } = await supabaseAdmin
    .from("streak_freezes")
    .select("*", { count: "exact", head: true })
    .eq("user_id", ctx.userId)
    .gte("freeze_date", today);

  const MAX_PENDING_FREEZES = 1;

  if (count !== null && count >= MAX_PENDING_FREEZES) {
    return Response.json(
      { error: "You already have a pending freeze." },
      { status: 409 }
    );
  }

  const { data: existing } = await supabaseAdmin
    .from("streak_freezes")
    .select("id")
    .eq("user_id", ctx.userId)
    .eq("freeze_date", today)
    .maybeSingle();

  const { data: freeze, error } = await supabaseAdmin
    .from("streak_freezes")
    .upsert(
      { user_id: ctx.userId, freeze_date: today },
      { onConflict: "user_id,freeze_date" }
    )
    .select()
    .single();

  if (error) {
    return Response.json({ error: "Failed to apply freeze." }, { status: 500 });
  }

  await invalidateFreezeCache(ctx.userId, ctx.timeZone);

  const alreadyExisted = existing !== null;
  const statusCode = alreadyExisted ? 200 : 201;

  return Response.json(
    { freeze, already_existed: alreadyExisted },
    { status: statusCode }
  );
}

// DELETE /api/streak/freeze
// Removes today's (local-timezone) active freeze for the authenticated user.
export async function DELETE(req: NextRequest) {
  const ctx = await resolveFreezeContext(req);
  if ("error" in ctx) return ctx.error;

  const { error } = await supabaseAdmin
    .from("streak_freezes")
    .delete()
    .eq("user_id", ctx.userId)
    .eq("freeze_date", getLocalDateString(ctx.timeZone));

  if (error)
    return Response.json({ error: "Failed to cancel freeze" }, { status: 500 });

  await invalidateFreezeCache(ctx.userId, ctx.timeZone);

  return Response.json({ success: true });
}
