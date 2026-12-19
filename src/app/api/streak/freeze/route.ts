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

// Minimum number of days between two freezes. A freeze counts as an active
// day, so with a gap of at least a week two freezes can never be consecutive
// days and a freeze can only bridge a single missed day.
const FREEZE_COOLDOWN_DAYS = 7;

// Adds whole days to a "YYYY-MM-DD" calendar date, ignoring any timezone.
function shiftDay(day: string, delta: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + delta))
    .toISOString()
    .slice(0, 10);
}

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

  const requestedTimeZone =
    req.nextUrl?.searchParams.get("timezone") ??
    new URL(req.url).searchParams.get("timezone");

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

  let status: Awaited<ReturnType<typeof getFreezeStatus>>;
  try {
    status = await withMetricsCache(
      {
        bypass,
        key: cacheKey,
        ttlSeconds: METRICS_CACHE_TTL_SECONDS.streak,
      },
      async () => getFreezeStatus(ctx.userId, ctx.timeZone)
    );
  } catch {
    return Response.json(
      { error: "Failed to fetch freeze status" },
      { status: 500 }
    );
  }

  return Response.json(status);
}

async function getFreezeStatus(userId: string, timeZone: string) {
  const today = getLocalDateString(timeZone);

  const { data: pending, error: pendingError } = await supabaseAdmin
    .from("streak_freezes")
    .select("id, freeze_date")
    .eq("user_id", userId)
    .gte("freeze_date", today)
    .limit(1);

  if (pendingError) {
    throw pendingError;
  }

  const hasFreeze = Array.isArray(pending) && pending.length > 0;

  // The most recent freeze still inside the cooldown window (today counts,
  // since a freeze is dated today). While one exists no new freeze can be
  // created, so tell the client when the next one becomes available.
  const { data: recent, error: recentError } = await supabaseAdmin
    .from("streak_freezes")
    .select("freeze_date")
    .eq("user_id", userId)
    .gte("freeze_date", shiftDay(today, -(FREEZE_COOLDOWN_DAYS - 1)))
    .order("freeze_date", { ascending: false })
    .limit(1);

  if (recentError) {
    throw recentError;
  }

  const nextAvailable =
    Array.isArray(recent) && recent.length > 0
      ? shiftDay(recent[0].freeze_date, FREEZE_COOLDOWN_DAYS)
      : null;

  return {
    hasFreeze,
    freezeDate: hasFreeze ? pending![0].freeze_date : null,
    nextAvailable,
  };
}

// POST /api/streak/freeze
// Inserts a freeze for today (in the user's local timezone). Fails if the
// user already holds an unused freeze.
export async function POST(req: NextRequest) {
  const ctx = await resolveFreezeContext(req);
  if ("error" in ctx) return ctx.error;

  const today = getLocalDateString(ctx.timeZone);

  // Look up today's freeze first so a repeat request for the same day stays
  // idempotent (200 already_existed) instead of tripping the stockpile limit.
  const { data: existing, error: existingError } = await supabaseAdmin
    .from("streak_freezes")
    .select("id")
    .eq("user_id", ctx.userId)
    .eq("freeze_date", today)
    .maybeSingle();

  if (existingError) {
    return Response.json({ error: "Failed to apply freeze." }, { status: 500 });
  }

  // Prevent users from stockpiling unused freezes
  const { count, error: countError } = await supabaseAdmin
    .from("streak_freezes")
    .select("*", { count: "exact", head: true })
    .eq("user_id", ctx.userId)
    .gte("freeze_date", today);

  if (countError) {
    return Response.json({ error: "Failed to apply freeze." }, { status: 500 });
  }

  const MAX_PENDING_FREEZES = 1;

  if (!existing && count !== null && count >= MAX_PENDING_FREEZES) {
    return Response.json(
      { error: "You already have a pending freeze." },
      { status: 409 }
    );
  }

  // A freeze is always dated today, so it stops being "pending" at midnight
  // and the check above resets every day. Without a gap between freezes a
  // user could press the button daily and hold a streak with no commits.
  const { data: recent, error: recentError } = await supabaseAdmin
    .from("streak_freezes")
    .select("freeze_date")
    .eq("user_id", ctx.userId)
    .gte("freeze_date", shiftDay(today, -(FREEZE_COOLDOWN_DAYS - 1)))
    .lt("freeze_date", today)
    .order("freeze_date", { ascending: false })
    .limit(1);

  if (recentError) {
    return Response.json({ error: "Failed to apply freeze." }, { status: 500 });
  }

  if (recent && recent.length > 0) {
    return Response.json(
      {
        error: `Streak freezes are limited to one every ${FREEZE_COOLDOWN_DAYS} days.`,
        code: "freeze_cooldown",
        next_available: shiftDay(recent[0].freeze_date, FREEZE_COOLDOWN_DAYS),
      },
      { status: 409 }
    );
  }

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

  // GET /api/streak/freeze is cached for a couple of minutes; drop the entry so
  // the client sees the new freeze and cooldown straight away.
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
