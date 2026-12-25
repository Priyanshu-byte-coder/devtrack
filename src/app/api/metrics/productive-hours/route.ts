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
import {
  customRangeSince,
  getDateInTimezone,
  shiftDateKey,
} from "@/lib/request-time-zone";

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

const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 1_000 * 60 * 60 * 24;
// Matches ProductiveHoursWidget's 2-year custom range cap (diff <= 365 * 2 => 731 inclusive days).
const MAX_CUSTOM_RANGE_DAYS = 731;

function isValidDateString(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [, year, month, day] = match;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() + 1 === Number(month) &&
    date.getUTCDate() === Number(day)
  );
}

function parseDateRange(
  searchParams: URLSearchParams
): { days: number; fromDate?: string; toDate?: string } | { error: string } {
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");

  if (Boolean(fromParam) !== Boolean(toParam)) {
    return { error: "Invalid date range" };
  }

  if (fromParam && toParam) {
    if (!isValidDateString(fromParam) || !isValidDateString(toParam)) {
      return { error: "Invalid date range" };
    }
    const days =
      Math.round(
        (Date.parse(`${toParam}T00:00:00Z`) -
          Date.parse(`${fromParam}T00:00:00Z`)) /
          MS_PER_DAY
      ) + 1;
    if (!Number.isFinite(days) || days < 1 || days > MAX_CUSTOM_RANGE_DAYS) {
      return { error: "Invalid date range" };
    }
    return { days, fromDate: fromParam, toDate: toParam };
  }

  const daysParam = searchParams.get("days");
  const parsedDays = daysParam ? parseInt(daysParam, 10) : NaN;
  const days = Number.isNaN(parsedDays)
    ? 90
    : Math.max(1, Math.min(365, parsedDays));
  return { days };
}

function getDayAndHourInTimeZone(
  date: Date,
  formatter: Intl.DateTimeFormat
): { day: number; hour: number } {
  const parts = formatter.formatToParts(date);
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "Sun";
  const hourStr = parts.find((part) => part.type === "hour")?.value ?? "0";
  const day = SHORT_WEEKDAYS.indexOf(weekday);
  const hour = Number(hourStr) % 24;
  return {
    day: day >= 0 ? day : 0,
    hour: Number.isFinite(hour) ? hour : 0,
  };
}

async function fetchProductiveHoursForAccount(
  token: string,
  githubLogin: string,
  days: number,
  timezone: string,
  cacheContext: { bypass: boolean; userId: string },
  fromDate?: string,
  repo?: string | null,
  toDate?: string,
  orgName?: string | null
): Promise<ProductiveHoursResponse> {
  const isCustomRange = Boolean(fromDate && toDate);
  const key = metricsCacheKey(cacheContext.userId, "productive-hours", {
    v: isCustomRange ? 3 : undefined,
    days,
    githubLogin,
    timezone,
    from: fromDate ?? undefined,
    to: toDate ?? undefined,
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
      // Custom ranges are expressed as local calendar dates. Pad the UTC
      // collection window so the first/last local day is fully represented,
      // then keep only commits whose local date falls inside the range.
      const needsLocalPadding = isCustomRange && timezone !== "UTC";
      const sinceStr = needsLocalPadding
        ? customRangeSince(fromDate!, timezone)
        : (fromDate ?? toLocalDateStr(since));
      const until = needsLocalPadding ? shiftDateKey(toDate!, 1) : toDate;

      const result = requireUnthrottled(
        await collectAuthorCommits<GitHubCommitSearchItem>(
          githubLogin,
          sinceStr,
          token,
          {
            fresh: cacheContext.bypass,
            ...(until ? { searchUntil: until } : {}),
          }
        )
      );
      const repoFilter = repo?.trim() || null;
      const hasScope = Boolean(repoFilter || orgName || until);
      const allItems = hasScope
        ? scopeCommits(result.items, {
            repo: repoFilter,
            org: orgName,
            until,
          })
        : result.items;

      const formatter = new Intl.DateTimeFormat("en-US", {
        timeZone: timezone,
        weekday: "short",
        hour: "numeric",
        hourCycle: "h23",
      });
      const counts: Record<string, number> = {};
      let acceptedCount = 0;

      for (const item of allItems) {
        const utcDate = new Date(item.commit.author.date);
        if (Number.isNaN(utcDate.getTime())) continue;

        if (isCustomRange) {
          const localDate = getDateInTimezone(
            item.commit.author.date,
            timezone
          );
          if (localDate < fromDate! || localDate > toDate!) continue;
        }

        acceptedCount += 1;
        const { day, hour } = getDayAndHourInTimeZone(utcDate, formatter); // 0 Sun … 6 Sat, 0–23
        const k = `${day}-${hour}`;
        counts[k] = (counts[k] ?? 0) + 1;
      }

      const totalCount = isCustomRange
        ? acceptedCount
        : hasScope
          ? allItems.length
          : result.total;

      return buildResponse(counts, totalCount, days, timezone, fromDate);
    }
  );
}

function mergeProductiveHours(
  a: ProductiveHoursResponse,
  b: ProductiveHoursResponse,
  fromDate?: string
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
    a.timezone,
    fromDate
  );
}

function buildResponse(
  counts: Record<string, number>,
  total: number,
  days: number,
  timezone: string,
  fromDate?: string
): ProductiveHoursResponse {
  // Date keys are local calendar dates. Use UTC only to get the weekday
  // represented by the key, without applying the timezone a second time.
  const firstWeekday = fromDate
    ? new Date(`${fromDate}T00:00:00Z`).getUTCDay()
    : null;
  const fullWeeks = Math.floor(days / 7);
  const remainingDays = days % 7;

  const grid: HourlyCell[] = [];
  let peak: HourlyCell | null = null;

  for (let day = 0; day < 7; day++) {
    // Explicit ranges (including dashboard presets) need actual weekday
    // occurrence counts. Preserve the legacy days-only API calculation.
    const occurrences =
      firstWeekday === null
        ? Math.max(Math.ceil(days / 7), 1)
        : fullWeeks + ((day - firstWeekday + 7) % 7 < remainingDays ? 1 : 0);
    for (let hour = 0; hour < 24; hour++) {
      const count = counts[`${day}-${hour}`] ?? 0;
      const avg =
        occurrences > 0 ? Number((count / occurrences).toFixed(2)) : 0;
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

  const repoParam = searchParams.get("repo");
  const range = parseDateRange(searchParams);
  if ("error" in range) {
    return Response.json({ error: range.error }, { status: 400 });
  }
  const { days, fromDate, toDate } = range;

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
        repoParam,
        toDate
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
          repoParam,
          toDate
        )
      )
    );

    const merged = mergeMetrics(results, (a, b) =>
      mergeProductiveHours(a, b, fromDate)
    );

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
        toDate,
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
      toDate,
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
