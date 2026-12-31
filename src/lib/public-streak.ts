/**
 * The streak everyone sees: on the profile, the README badge and in duels.
 *
 * Someone on the leaderboard already shows a streak there that is read with
 * their own token, so days of private work count. Their profile and badge
 * count the same days; reading only the public ones made a 45-day streak on
 * the board a 5-day one on the profile. Everybody else's streak is counted
 * from what GitHub shows the public.
 */
import {
  fetchContributionDays,
  fetchPublicContributionDays,
} from "@/lib/contribution-days";
import { decryptToken } from "@/lib/crypto";
import { getSavedPlayerStats } from "@/lib/leaderboard";
import { calculateStreakFromDates } from "@/lib/streak";
import type { ActiveDates } from "@/lib/streak-data";
import { resolveStreakTimeZone } from "@/lib/streak-timezone";
import { supabaseAdmin } from "@/lib/supabase";

/** The token of a member who joined the leaderboard, null for anyone else. */
async function leaderboardToken(userId: string): Promise<string | null> {
  const { data: users, error } = await supabaseAdmin
    .from("users")
    .select("id")
    .eq("id", userId)
    .eq("is_public", true)
    .eq("leaderboard_opt_in", true)
    .limit(1);
  // Not "no token": a public-only count would be cached for hours.
  if (error) throw new Error("Public streak membership unavailable");
  if (!users?.length) return null;

  const { data: tokens, error: tokenError } = await supabaseAdmin
    .from("user_tokens")
    .select("encrypted_token, token_iv")
    .eq("user_id", userId)
    .limit(1);
  if (tokenError) throw new Error("Public streak token unavailable");
  const row = tokens?.[0];
  if (!row) return null;
  try {
    return decryptToken(row.encrypted_token, row.token_iv);
  } catch {
    return null;
  }
}

/** The days to count, and the least the current streak can be. */
async function streakDays(
  login: string,
  userId: string | undefined
): Promise<{ dates: ActiveDates; atLeast: number }> {
  const token = userId ? await leaderboardToken(userId) : null;
  if (userId && token) {
    try {
      const dates = await fetchContributionDays(login, token, {
        bypass: false,
        userId,
      });
      return { dates, atLeast: 0 };
    } catch {
      // Token expired or out of requests: like the leaderboard, keep the last
      // streak it counted rather than drop to the public days alone.
      const saved = await getSavedPlayerStats(login, "all");
      const dates = await fetchPublicContributionDays(login).catch((error) => {
        // Very active members' calendars can time out at GitHub every time.
        // The board's number then stands alone rather than cost them the page.
        if (!saved) throw error;
        return Object.assign(new Set<string>(), { complete: false });
      });
      return { dates, atLeast: saved?.streak ?? 0 };
    }
  }
  return { dates: await fetchPublicContributionDays(login), atLeast: 0 };
}

async function streakFreezes(userId: string): Promise<Set<string>> {
  const { data, error } = await supabaseAdmin
    .from("streak_freezes")
    .select("freeze_date")
    .eq("user_id", userId);
  if (error) throw new Error("Public streak freezes unavailable");
  return new Set((data ?? []).map((row) => row.freeze_date));
}

/** Current and longest streak, freezes included, in the member's timezone. */
export async function countPublicStreak(
  login: string,
  member: { id: string; timezone?: string | null } | null
) {
  const timeZone = resolveStreakTimeZone(member?.timezone, null);
  const [{ dates, atLeast }, freezes] = await Promise.all([
    streakDays(login, member?.id),
    member ? streakFreezes(member.id) : new Set<string>(),
  ]);
  const counted = calculateStreakFromDates(dates, freezes, timeZone);
  const current = Math.max(counted.current, atLeast);
  return {
    streak: {
      ...counted,
      current,
      longest: Math.max(counted.longest, current),
    },
    dates,
    freezes,
    timeZone,
  };
}
