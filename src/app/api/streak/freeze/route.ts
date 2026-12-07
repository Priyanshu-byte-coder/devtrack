import type { NextRequest } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import {
  cacheDelete,
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";

export const dynamic = "force-dynamic";

// Returns "YYYY-MM-DD" for "now", computed in the given IANA timezone
// (not UTC). This must match the timezone-bucketing logic used in
// /api/metrics/streak, otherwise a freeze can land on a different
// calendar day than the streak calculator expects (issue #2952).
function todayStr(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;

  return `${year}-${month}-${day}`;
}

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

// Fetches the user's stored timezone (Supabase `users.timezone`), falling
// back to UTC if unset. Wrapped in try/catch because Intl.DateTimeFormat
// throws on an invalid/garbage IANA timezone string, and we'd rather
// degrade to UTC than 500 the request.
async function getUserTimeZone(userId: string): Promise<string> {
  const { data: userRow } = await supabaseAdmin
    .from("users")
    .select("timezone")
    .eq("id", userId)
    .single();

  const timeZone = userRow?.timezone || "UTC";

  try {
    // Cheap validity check: throws RangeError on bad IANA names.
    new Intl.DateTimeFormat("en", { timeZone });
    return timeZone;
  } catch {
    return "UTC";
  }
}

// GET /api/streak/freeze
// Returns whether the user currently has an unused freeze available.
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) return Response.json({ error: "User not found" }, { status: 404 });

  const timeZone = await getUserTimeZone(user.id);

  // timeZone is included in the cache key so users in different timezones
  // (or a user whose timezone setting changes) don't read a stale
  // "hasFreeze" computed against the wrong calendar day.
  const cacheKey = metricsCacheKey(user.id, "streak_freeze", { timeZone });
  const bypass = isMetricsCacheBypassed(req);

  const status = await withMetricsCache(
    {
      bypass,
      key: cacheKey,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS.streak,
    },
    async () => getFreezeStatus(user.id, timeZone)
  );

  return Response.json(status);
}

async function getFreezeStatus(userId: string, timeZone: string) {
  const today = todayStr(timeZone);

  const { data: pending } = await supabaseAdmin
    .from("streak_freezes")
    .select("id, freeze_date")
    .eq("user_id", userId)
    .gte("freeze_date", today)
    .limit(1);

  const hasFreeze = Array.isArray(pending) && pending.length > 0;

  // The most recent freeze still inside the cooldown window (today counts,
  // since a freeze is dated today). While one exists no new freeze can be
  // created, so tell the client when the next one becomes available.
  const { data: recent } = await supabaseAdmin
    .from("streak_freezes")
    .select("freeze_date")
    .eq("user_id", userId)
    .gte("freeze_date", shiftDay(today, -(FREEZE_COOLDOWN_DAYS - 1)))
    .order("freeze_date", { ascending: false })
    .limit(1);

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
export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) return Response.json({ error: "User not found" }, { status: 404 });

  const timeZone = await getUserTimeZone(user.id);
  const today = todayStr(timeZone);

  // Look up today's freeze first so a repeat request for the same day stays
  // idempotent (200 already_existed) instead of tripping the stockpile limit.
  const { data: existing } = await supabaseAdmin
    .from("streak_freezes")
    .select("id")
    .eq("user_id", user.id)
    .eq("freeze_date", today)
    .maybeSingle();

  // Prevent users from stockpiling unused freezes
  const { count } = await supabaseAdmin
    .from("streak_freezes")
    .select("*", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("freeze_date", today);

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
    .eq("user_id", user.id)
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
      { user_id: user.id, freeze_date: today },
      { onConflict: "user_id,freeze_date" }
    )
    .select()
    .single();

  if (error) {
    return Response.json({ error: "Failed to apply freeze." }, { status: 500 });
  }

  // GET /api/streak/freeze is cached for a couple of minutes; drop the entry so
  // the client sees the new freeze and cooldown straight away.
  await cacheDelete(metricsCacheKey(user.id, "streak_freeze", { timeZone }));

  const alreadyExisted = existing !== null;
  const statusCode = alreadyExisted ? 200 : 201;

  return Response.json(
    { freeze, already_existed: alreadyExisted },
    { status: statusCode }
  );
}

// DELETE /api/streak/freeze
// Removes today's (local-timezone) active freeze for the authenticated user.
export async function DELETE() {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) return Response.json({ error: "User not found" }, { status: 404 });

  const timeZone = await getUserTimeZone(user.id);

  const { error } = await supabaseAdmin
    .from("streak_freezes")
    .delete()
    .eq("user_id", user.id)
    .eq("freeze_date", todayStr(timeZone));

  if (error)
    return Response.json({ error: "Failed to cancel freeze" }, { status: 500 });

  await cacheDelete(metricsCacheKey(user.id, "streak_freeze", { timeZone }));

  return Response.json({ success: true });
}
