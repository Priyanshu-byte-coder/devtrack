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
import { getAllAccounts, mergeMetrics } from "@/lib/github-accounts";
import { GitHubCommitSearchItem, GitHubAuthError } from "@/lib/github";
import { githubAuthErrorResponse } from "@/lib/github-fetch";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { resolveGitHubAccountCredentials } from "@/lib/resolve-metrics-account";
import { resolveAppUser } from "@/lib/resolve-user";

export const dynamic = "force-dynamic";

export interface HourlyCell {
  day: number;
  hour: number;
  count: number;
  avg: number;
}

export interface ProductiveHoursResponse {
  grid: HourlyCell[];
  peak: HourlyCell | null;
  total: number;
  days: number;
  timezone: string;
}

async function fetchProductiveHoursForAccount(
  token: string,
  githubLogin: string,
  days: number,
  timezone: string,
  cacheContext: { bypass: boolean; userId: string },
  fromDate?: string,
  repo?: string | null,
  orgName?: string | null
): Promise<ProductiveHoursResponse> {
  const key = metricsCacheKey(cacheContext.userId, "productive-hours", {
    days,
    githubLogin,
    timezone,
    from: fromDate ?? undefined,
    repo,
    ...(orgName ? { orgName } : {}),
  });

  return withMetricsCache(
    {
      bypass: cacheContext.bypass,
      key,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS["productive-hours"], // reuse the same TTL
    },
    async () => {
      const since = new Date();
      since.setDate(since.getDate() - days);
      const sinceStr = fromDate ?? toLocalDateStr(since);

      const result = requireUnthrottled(
        await collectAuthorCommits<GitHubCommitSearchItem>(
          githubLogin,
          sinceStr,
          token,
          {
            fresh: cacheContext.bypass,
          }
        )
      );
      const hasScope = Boolean(repo || orgName);
      const allItems = hasScope
        ? scopeCommits(result.items, { repo, org: orgName })
        : result.items;
      const totalCount = hasScope ? allItems.length : result.total;

      const counts: Record<string, number> = {};

      for (const item of allItems) {
        const utcDate = new Date(item.commit.author.date);

        const localDate = new Date(
          utcDate.toLocaleString("en-US", { timeZone: timezone })
        );

        const day = localDate.getDay(); // 0 Sun … 6 Sat
        const hour = localDate.getHours(); // 0–23
        const k = `${day}-${hour}`;
        counts[k] = (counts[k] ?? 0) + 1;
      }

      return buildResponse(counts, totalCount, days, timezone);
    }
  );
}

function mergeProductiveHours(
  a: ProductiveHoursResponse,
  b: ProductiveHoursResponse
): ProductiveHoursResponse {
  const counts: Record<string, number> = {};

  for (const cell of [...a.grid, ...b.grid]) {
    const k = `${cell.day}-${cell.hour}`;
    counts[k] = (counts[k] ?? 0) + cell.count;
  }

  return buildResponse(
    counts,
    a.total + b.total,
    Math.max(a.days, b.days),
    a.timezone
  );
}

function buildResponse(
  counts: Record<string, number>,
  total: number,
  days: number,
  timezone: string
): ProductiveHoursResponse {
  const weeks = Math.max(Math.ceil(days / 7), 1);

  const grid: HourlyCell[] = [];
  let peak: HourlyCell | null = null;

  for (let day = 0; day < 7; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const count = counts[`${day}-${hour}`] ?? 0;
      const avg = parseFloat((count / weeks).toFixed(2));
      const cell: HourlyCell = { day, hour, count, avg };
      grid.push(cell);

      if (count > 0 && (!peak || avg > peak.avg)) {
        peak = cell;
      }
    }
  }

  return { grid, peak, total, days, timezone };
}

function toLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.error === "TokenRevoked") {
    return githubAuthErrorResponse();
  }

  const searchParams = req.nextUrl.searchParams;

  const timezone = sanitizeTimezone(searchParams.get("tz") ?? "UTC");

  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  const repoParam = searchParams.get("repo");

  let days: number;
  let fromDate: string | undefined;

  if (fromParam && toParam) {
    fromDate = fromParam;
    const msPerDay = 1000 * 60 * 60 * 24;
    days =
      Math.ceil(
        (new Date(toParam).getTime() - new Date(fromParam).getTime()) / msPerDay
      ) + 1;
  } else {
    const daysParam = searchParams.get("days");
    const parsedDays = daysParam ? parseInt(daysParam, 10) : NaN;
    days = Number.isNaN(parsedDays)
      ? 90
      : Math.max(1, Math.min(365, parsedDays));
  }

  const parsed = parseAccountParam(searchParams.get("accountId"));
  if (!parsed) {
    return invalidAccountParamResponse();
  }
  const bypass = isMetricsCacheBypassed(req);

  if (!parsed.isCombined && !parsed.accountId) {
    try {
      const result = await fetchProductiveHoursForAccount(
        session.accessToken,
        session.githubLogin,
        days,
        timezone,
        { bypass, userId: session.githubId ?? session.githubLogin },
        fromDate,
        repoParam
      );
      return Response.json(result);
    } catch (e) {
      const githubLimit = githubRateLimitResponse(e);
      if (githubLimit) return githubLimit;
      if (e instanceof GitHubAuthError) return githubAuthErrorResponse();
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }
  }

  if (!session.githubId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (parsed.isCombined) {
    const userRow = await resolveAppUser(session.githubId, session.githubLogin);
    if (!userRow) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const accounts = await getAllAccounts(
      {
        token: session.accessToken,
        githubId: session.githubId,
        githubLogin: session.githubLogin,
      },
      userRow.id
    );

    const results = await Promise.allSettled(
      accounts.map((account) =>
        fetchProductiveHoursForAccount(
          account.token,
          account.githubLogin,
          days,
          timezone,
          { bypass, userId: account.githubId },
          fromDate,
          repoParam
        )
      )
    );

    const merged = mergeMetrics(results, mergeProductiveHours);

    if (!merged) {
      return Response.json({ error: "All accounts failed" }, { status: 502 });
    }

    return Response.json(merged);
  }

  const targetAccountId = parsed.accountId!;
  if (targetAccountId === session.githubId) {
    try {
      const result = await fetchProductiveHoursForAccount(
        session.accessToken,
        session.githubLogin,
        days,
        timezone,
        { bypass, userId: session.githubId },
        fromDate,
        repoParam,
        parsed.orgName
      );
      return Response.json(result);
    } catch (e) {
      const githubLimit = githubRateLimitResponse(e);
      if (githubLimit) return githubLimit;
      if (e instanceof GitHubAuthError) return githubAuthErrorResponse();
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }
  }

  const userRow = await resolveAppUser(session.githubId, session.githubLogin);
  if (!userRow) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const resolved = await resolveGitHubAccountCredentials(
    userRow.id,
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

  try {
    const result = await fetchProductiveHoursForAccount(
      resolved.token,
      resolved.githubLogin,
      days,
      timezone,
      { bypass, userId: resolved.githubId },
      fromDate,
      repoParam,
      parsed.orgName
    );
    return Response.json(result);
  } catch (e) {
    const githubLimit = githubRateLimitResponse(e);
    if (githubLimit) return githubLimit;

    if (e instanceof GitHubAuthError) return githubAuthErrorResponse();
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}

function sanitizeTimezone(tz: string): string {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}
