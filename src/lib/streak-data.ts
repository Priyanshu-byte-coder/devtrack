import "server-only";
import { STREAK_LOOKBACK_DAYS } from "@/lib/streak-config";
import { fetchContributionDays } from "@/lib/contribution-days";
import {
  type AuthorCommitItem,
  collectAuthorCommits,
  scopeCommits,
} from "@/lib/github-search";
import {
  metricsCacheKey,
  withMetricsCache,
  METRICS_CACHE_TTL_SECONDS,
} from "@/lib/metrics-cache";
import { resolveStreakTimeZone } from "@/lib/streak-timezone";
import { supabaseAdmin } from "@/lib/supabase";

export type ActiveDates = Set<string> & {
  complete: boolean;
  partialReason?: string;
};

/**
 * Days with a commit to one organization's repositories, from commit search,
 * in the user's timezone. Only for the dashboard's organization filter: the
 * contribution calendar every other streak uses can't be scoped to an
 * organization.
 */
async function fetchOrgCommitStreakDates(
  login: string,
  token: string,
  context: { bypass: boolean; userId: string },
  timeZone: string,
  orgName: string
): Promise<ActiveDates> {
  const key = metricsCacheKey(context.userId, "streak", {
    githubLogin: login,
    timeZone,
    visibility: "all",
    orgName,
  });
  const result = await withMetricsCache(
    {
      bypass: context.bypass,
      key,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS.streak,
    },
    async () => {
      const since = new Date();
      since.setUTCDate(since.getUTCDate() - STREAK_LOOKBACK_DAYS);
      const sinceStr = since.toISOString().slice(0, 10);
      const search = await collectAuthorCommits<
        AuthorCommitItem & { repository?: { full_name: string } }
      >(login, sinceStr, token, {
        fresh: context.bypass,
      });
      const items = scopeCommits(search.items, { org: orgName });
      const dates = new Set<string>();
      const formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
      for (const item of items)
        dates.add(formatter.format(new Date(item.commit.author.date)));
      return {
        dates: [...dates],
        complete: search.complete,
        partialReason: search.partialReason,
      };
    }
  );
  return Object.assign(new Set(result.dates), {
    complete: result.complete,
    partialReason: result.partialReason,
  });
}

/**
 * The days a signed-in member's own streak is counted from on the
 * dashboard: contribution days like the leaderboard, read with their token
 * (so GitHub's calendar includes the private contributions it can see).
 * An organization filter can't be applied to the calendar, so that case
 * alone counts commit days in the organization's repositories instead.
 */
export function fetchStreakDays(
  login: string,
  token: string,
  context: { bypass: boolean; userId: string },
  timeZone: string,
  orgName?: string | null
): Promise<ActiveDates> {
  return orgName
    ? fetchOrgCommitStreakDates(login, token, context, timeZone, orgName)
    : fetchContributionDays(login, token, context);
}

export type StreakSettings = { freezeDates: Set<string>; timeZone: string };

/**
 * The freezes and calendar timezone a user's streak is counted with: the saved
 * timezone preference, else the browser's, else UTC. Null when the browser
 * timezone is invalid.
 */
export async function loadStreakSettings(
  appUserId: string | null,
  browserTimeZone: string | null
): Promise<StreakSettings | null> {
  const freezeDates = new Set<string>();
  let savedTimeZone: string | null = null;
  if (appUserId) {
    const since = new Date();
    since.setDate(since.getDate() - STREAK_LOOKBACK_DAYS);
    const { data: freezes } = await supabaseAdmin
      .from("streak_freezes")
      .select("freeze_date")
      .eq("user_id", appUserId)
      .gte("freeze_date", since.toISOString().slice(0, 10));
    if (Array.isArray(freezes))
      for (const row of freezes) freezeDates.add(row.freeze_date);

    const { data: user } = await supabaseAdmin
      .from("users")
      .select("timezone")
      .eq("id", appUserId)
      .single();
    savedTimeZone = user?.timezone ?? null;
  }
  try {
    return {
      freezeDates,
      timeZone: resolveStreakTimeZone(savedTimeZone, browserTimeZone),
    };
  } catch {
    return null;
  }
}
