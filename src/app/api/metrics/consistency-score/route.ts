import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import {
  collectAuthorCommits,
  requireUnthrottled,
  scopeCommits,
} from "@/lib/github-search";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { getAllAccounts } from "@/lib/github-accounts";
import { resolveGitHubAccountCredentials } from "@/lib/resolve-metrics-account";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { calculateConsistencyScore } from "@/lib/consistency-score";

export const dynamic = "force-dynamic";

const LOOKBACK_DAYS = 365;

async function fetchActiveDates(
  githubLogin: string,
  token: string,
  cacheContext: { bypass: boolean; userId: string },
  timeZone = "UTC",
  orgName?: string | null
): Promise<{ dates: Set<string>; totalCommits?: number }> {
  const key = metricsCacheKey(cacheContext.userId, "streak", {
    githubLogin,
    // Timezone affects active-date bucketing, so it must be part
    // of the cache key to prevent stale results across timezones.
    timeZone,
    ...(orgName ? { orgName } : {}),
  });

  const cached = await withMetricsCache(
    {
      bypass: cacheContext.bypass,
      key,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS.streak,
    },
    async () => {
      const since = new Date();
      since.setDate(since.getDate() - LOOKBACK_DAYS);
      const sinceStr = since.toISOString().slice(0, 10);

      const activeDates = new Set<string>();
      const { items } = requireUnthrottled(
        await collectAuthorCommits<{
          commit: { author: { date: string } };
          repository?: { full_name: string };
        }>(githubLogin, sinceStr, token, {
          fresh: cacheContext.bypass,
        })
      );
      const scopedItems = orgName
        ? scopeCommits(items, { org: orgName })
        : items;

      for (const item of scopedItems) {
        const commitDate = new Date(item.commit.author.date);
        const parts = new Intl.DateTimeFormat("en", {
          timeZone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(commitDate);
        const year = parts.find((p) => p.type === "year")?.value;
        const month = parts.find((p) => p.type === "month")?.value;
        const day = parts.find((p) => p.type === "day")?.value;
        if (year && month && day) {
          activeDates.add(`${year}-${month}-${day}`);
        }
      }

      return {
        dates: Array.from(activeDates),
        totalCommits: scopedItems.length,
      };
    }
  );

  // Entries cached before this change stored a plain date array; treat
  // those as having no commit count so the lib fallback applies.
  const cachedValue = cached as unknown;
  if (Array.isArray(cachedValue)) {
    return { dates: new Set(cachedValue as string[]) };
  }
  const { dates, totalCommits } = cachedValue as {
    dates: string[];
    totalCommits?: number;
  };
  return { dates: new Set(dates), totalCommits };
}

async function getConsistencyScoreForDates(
  activeDates: Set<string>,
  timeZone: string,
  cacheContext: { bypass: boolean; userId: string; accountKey: string },
  totalCommits?: number
) {
  const key = `metrics:${cacheContext.userId}:consistency-score:${cacheContext.accountKey}:${timeZone}`;
  return withMetricsCache(
    {
      bypass: cacheContext.bypass,
      key,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS.streak,
    },
    async () => calculateConsistencyScore(activeDates, timeZone, totalCommits)
  );
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin || !session.githubId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = parseAccountParam(req.nextUrl.searchParams.get("accountId"));
  if (!parsed) {
    return invalidAccountParamResponse();
  }
  const bypass = isMetricsCacheBypassed(req);

  const userRow = await resolveAppUser(session.githubId, session.githubLogin);
  const appUserId = userRow?.id ?? null;

  if ((parsed.isCombined || parsed.accountId) && !appUserId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let timeZone = "UTC";
  if (appUserId) {
    const { data: tzRow } = await supabaseAdmin
      .from("users")
      .select("timezone")
      .eq("id", appUserId)
      .single();
    if (tzRow?.timezone) timeZone = tzRow.timezone;
  }

  if (!parsed.isCombined && !parsed.accountId) {
    try {
      const { dates: activeDates, totalCommits } = await fetchActiveDates(
        session.githubLogin,
        session.accessToken,
        { bypass, userId: session.githubId },
        timeZone
      );
      const result = await getConsistencyScoreForDates(
        activeDates,
        timeZone,
        {
          bypass,
          userId: session.githubId,
          accountKey: "default",
        },
        totalCommits
      );
      return Response.json(result);
    } catch (error) {
      const githubLimit = githubRateLimitResponse(error);
      if (githubLimit) return githubLimit;
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }
  }

  if (!appUserId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (parsed.isCombined) {
    const accounts = await getAllAccounts(
      {
        token: session.accessToken,
        githubId: session.githubId,
        githubLogin: session.githubLogin,
      },
      appUserId
    );

    const dateResults = await Promise.allSettled(
      accounts.map((account) =>
        fetchActiveDates(
          account.githubLogin,
          account.token,
          { bypass, userId: account.githubId },
          timeZone
        )
      )
    );

    const unifiedDates = new Set<string>();
    let totalCommits: number | undefined;
    for (const result of dateResults) {
      if (result.status === "fulfilled") {
        result.value.dates.forEach((date) => unifiedDates.add(date));
        if (result.value.totalCommits !== undefined) {
          totalCommits = (totalCommits ?? 0) + result.value.totalCommits;
        }
      }
    }

    const scoreData = await getConsistencyScoreForDates(
      unifiedDates,
      timeZone,
      {
        bypass,
        userId: appUserId,
        accountKey: "combined",
      },
      totalCommits
    );

    return Response.json(scoreData);
  }

  const targetAccountId = parsed.accountId!;
  const resolved = await resolveGitHubAccountCredentials(
    appUserId,
    targetAccountId,
    {
      token: session.accessToken,
      githubLogin: session.githubLogin,
      githubId: session.githubId,
    }
  );

  if (!resolved) {
    return Response.json({ error: "Account not found" }, { status: 404 });
  }

  const accountCacheKey = parsed.orgName
    ? `${resolved.githubId}:org:${parsed.orgName}`
    : resolved.githubId;

  try {
    const { dates: activeDates, totalCommits } = await fetchActiveDates(
      resolved.githubLogin,
      resolved.token,
      { bypass, userId: resolved.githubId },
      timeZone,
      parsed.orgName
    );
    const result = await getConsistencyScoreForDates(
      activeDates,
      timeZone,
      {
        bypass,
        userId: resolved.githubId,
        accountKey: accountCacheKey,
      },
      totalCommits
    );
    return Response.json(result);
  } catch (error) {
    const githubLimit = githubRateLimitResponse(error);
    if (githubLimit) return githubLimit;
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
