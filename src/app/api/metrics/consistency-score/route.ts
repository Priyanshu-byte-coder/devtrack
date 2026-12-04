import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { collectAuthorCommits, requireUnthrottled } from "@/lib/github-search";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { getAccountToken, getAllAccounts } from "@/lib/github-accounts";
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
  timeZone = "UTC"
): Promise<Set<string>> {
  const key = metricsCacheKey(cacheContext.userId, "streak", {
    githubLogin,
    // Timezone affects active-date bucketing, so it must be part
    // of the cache key to prevent stale results across timezones.
    timeZone,
  });

  const dates = await withMetricsCache(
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
        await collectAuthorCommits(githubLogin, sinceStr, token, {
          fresh: cacheContext.bypass,
        })
      );

      for (const item of items) {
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

      return Array.from(activeDates);
    }
  );

  return new Set(dates);
}

async function getConsistencyScoreForDates(
  activeDates: Set<string>,
  timeZone: string,
  cacheContext: { bypass: boolean; userId: string; accountKey: string }
) {
  const key = `metrics:${cacheContext.userId}:consistency-score:${cacheContext.accountKey}:${timeZone}`;
  return withMetricsCache(
    {
      bypass: cacheContext.bypass,
      key,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS.streak,
    },
    async () => calculateConsistencyScore(activeDates, timeZone)
  );
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin || !session.githubId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const accountId = req.nextUrl.searchParams.get("accountId");
  const bypass = isMetricsCacheBypassed(req);

  const userRow = await resolveAppUser(session.githubId, session.githubLogin);
  const appUserId = userRow?.id ?? null;

  if (accountId && !appUserId) {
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

  if (!accountId) {
    try {
      const activeDates = await fetchActiveDates(
        session.githubLogin,
        session.accessToken,
        { bypass, userId: session.githubId },
        timeZone
      );
      const result = await getConsistencyScoreForDates(activeDates, timeZone, {
        bypass,
        userId: session.githubId,
        accountKey: "default",
      });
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

  if (accountId === "combined") {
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
    let fulfilledCount = 0;
    let firstRejectedReason: unknown = null;
    for (const result of dateResults) {
      if (result.status === "fulfilled") {
        fulfilledCount += 1;
        result.value.forEach((date) => unifiedDates.add(date));
      } else {
        const rateLimited = githubRateLimitResponse(result.reason);
        if (rateLimited) return rateLimited;
        if (firstRejectedReason === null) {
          firstRejectedReason = result.reason;
        }
      }
    }

    if (fulfilledCount === 0 && accounts.length > 0) {
      const rateLimited = githubRateLimitResponse(firstRejectedReason);
      if (rateLimited) return rateLimited;
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }

    if (fulfilledCount < accounts.length) {
      return Response.json(calculateConsistencyScore(unifiedDates, timeZone));
    }

    const scoreData = await getConsistencyScoreForDates(
      unifiedDates,
      timeZone,
      {
        bypass,
        userId: session.githubId,
        accountKey: "combined",
      }
    );

    return Response.json(scoreData);
  }

  let resolvedToken = session.accessToken;
  let resolvedLogin = session.githubLogin;

  if (accountId !== session.githubId) {
    const accountToken = await getAccountToken(appUserId, accountId);

    if (!accountToken) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }

    const { data: accountRow } = await supabaseAdmin
      .from("user_github_accounts")
      .select("github_login")
      .eq("user_id", appUserId)
      .eq("github_id", accountId)
      .single();

    if (!accountRow?.github_login) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }

    resolvedToken = accountToken;
    resolvedLogin = accountRow.github_login;
  }

  try {
    const activeDates = await fetchActiveDates(
      resolvedLogin,
      resolvedToken,
      { bypass, userId: accountId },
      timeZone
    );
    const result = await getConsistencyScoreForDates(activeDates, timeZone, {
      bypass,
      userId: accountId,
      accountKey: accountId,
    });
    return Response.json(result);
  } catch (error) {
    const githubLimit = githubRateLimitResponse(error);
    if (githubLimit) return githubLimit;
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
