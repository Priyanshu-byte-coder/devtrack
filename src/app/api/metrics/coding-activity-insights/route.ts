import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import {
  collectAuthorCommits,
  requireUnthrottled,
  scopeCommits,
} from "@/lib/github-search";
import { getSessionWithToken } from "@/lib/get-session-token";
import { NextRequest } from "next/server";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { getAllAccounts } from "@/lib/github-accounts";
import { githubAuthErrorResponse } from "@/lib/github-fetch";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { resolveGitHubAccountCredentials } from "@/lib/resolve-metrics-account";
import { resolveAppUser } from "@/lib/resolve-user";
import {
  CODING_ACTIVITY_WINDOW_DAYS,
  summarizeCodingActivity,
  type CodingActivityInsight,
} from "@/lib/coding-activity-insights";

export const dynamic = "force-dynamic";

interface CommitSearchItem {
  commit: {
    author: {
      date: string;
    };
  };
  repository?: {
    full_name: string;
  };
}

const SEARCH_WINDOW_DAYS = CODING_ACTIVITY_WINDOW_DAYS;

function getRequestedTimeZone(req: NextRequest): string {
  const raw = req.nextUrl.searchParams.get("timeZone")?.trim();
  if (!raw) {
    return "UTC";
  }

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: raw }).format(new Date());
    return raw;
  } catch (e) {
    return "UTC";
  }
}

async function fetchCommitTimestampsForAccount(
  token: string,
  githubLogin: string,
  cacheContext: { bypass: boolean; userId: string },
  orgName?: string | null
): Promise<string[]> {
  const key = metricsCacheKey(cacheContext.userId, "coding-activity-insights", {
    githubLogin,
    days: SEARCH_WINDOW_DAYS,
    ...(orgName ? { orgName } : {}),
  });

  return withMetricsCache(
    {
      bypass: cacheContext.bypass,
      key,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS["coding-activity-insights"],
    },
    async () => {
      const since = new Date();
      since.setDate(since.getDate() - SEARCH_WINDOW_DAYS);
      const sinceStr = since.toISOString().slice(0, 10);

      const { items } = requireUnthrottled(
        await collectAuthorCommits<CommitSearchItem>(
          githubLogin,
          sinceStr,
          token,
          {
            fresh: cacheContext.bypass,
          }
        )
      );
      const scopedItems = orgName
        ? scopeCommits(items, { org: orgName })
        : items;
      return scopedItems
        .map((item) => item.commit?.author?.date)
        .filter((date): date is string => Boolean(date));
    }
  );
}

async function buildInsightsForAccount(
  token: string,
  githubLogin: string,
  timeZone: string,
  cacheContext: { bypass: boolean; userId: string },
  orgName?: string | null
): Promise<CodingActivityInsight> {
  const timestamps = await fetchCommitTimestampsForAccount(
    token,
    githubLogin,
    cacheContext,
    orgName
  );

  return summarizeCodingActivity(timestamps, timeZone, {
    windowDays: SEARCH_WINDOW_DAYS,
  });
}

export async function GET(req: NextRequest) {
  const sessionData = await getSessionWithToken();

  if (
    !sessionData ||
    !sessionData.session.githubLogin ||
    !sessionData.session.githubId
  ) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const session = sessionData.session;
  const accessToken = sessionData.accessToken;
  const githubLogin = session.githubLogin as string;
  const githubId = session.githubId as string;

  if (session.error === "TokenRevoked") {
    return githubAuthErrorResponse();
  }

  const parsed = parseAccountParam(req.nextUrl.searchParams.get("accountId"));
  if (!parsed) {
    return invalidAccountParamResponse();
  }
  const timeZone = getRequestedTimeZone(req);
  const bypass = isMetricsCacheBypassed(req);

  if (!parsed.isCombined && !parsed.accountId) {
    try {
      const data = await buildInsightsForAccount(
        accessToken,
        githubLogin,
        timeZone,
        { bypass, userId: githubId }
      );

      return Response.json(data);
    } catch (e) {
      const githubLimit = githubRateLimitResponse(e);
      if (githubLimit) return githubLimit;
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }
  }

  try {
    if (parsed.isCombined) {
      const userRow = await resolveAppUser(githubId, githubLogin);
      if (!userRow) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      const accounts = await getAllAccounts(
        {
          token: accessToken,
          githubId,
          githubLogin,
        },
        userRow.id
      );

      const results = await Promise.allSettled(
        accounts.map((account) =>
          fetchCommitTimestampsForAccount(account.token, account.githubLogin, {
            bypass,
            userId: account.githubId,
          })
        )
      );

      const fulfilled = results
        .filter(
          (result): result is PromiseFulfilledResult<string[]> =>
            result.status === "fulfilled"
        )
        .map((result) => result.value);

      if (fulfilled.length === 0) {
        return Response.json({ error: "GitHub API error" }, { status: 502 });
      }

      const timestamps = fulfilled.flat();
      const data = summarizeCodingActivity(timestamps, timeZone, {
        windowDays: SEARCH_WINDOW_DAYS,
      });
      return Response.json(data);
    }

    const targetAccountId = parsed.accountId!;
    if (targetAccountId === githubId) {
      const data = await buildInsightsForAccount(
        accessToken,
        githubLogin,
        timeZone,
        { bypass, userId: githubId },
        parsed.orgName
      );

      return Response.json(data);
    }

    const userRow = await resolveAppUser(githubId, githubLogin);
    if (!userRow) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const resolved = await resolveGitHubAccountCredentials(
      userRow.id,
      targetAccountId,
      { token: accessToken, githubLogin, githubId }
    );
    if (!resolved) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }

    const data = await buildInsightsForAccount(
      resolved.token,
      resolved.githubLogin,
      timeZone,
      {
        bypass,
        userId: resolved.githubId,
      },
      parsed.orgName
    );

    return Response.json(data);
  } catch (e) {
    const githubLimit = githubRateLimitResponse(e);
    if (githubLimit) return githubLimit;

    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
