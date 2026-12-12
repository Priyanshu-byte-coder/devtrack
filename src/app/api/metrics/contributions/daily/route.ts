import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { getSessionWithToken } from "@/lib/get-session-token";
import { NextRequest } from "next/server";
import { GITHUB_API } from "@/lib/github";
import {
  getAccountToken,
  getAllAccounts,
  type LinkedAccount,
} from "@/lib/github-accounts";
import { resolveAppUser } from "@/lib/resolve-user";
import { supabaseAdmin } from "@/lib/supabase";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";

export const dynamic = "force-dynamic";

interface RepoCommit {
  repo: string;
  count: number;
  url: string;
}

interface SearchCommitsResponse {
  items: Array<{
    repository?: { full_name?: string; html_url?: string };
  }>;
}

function authorDateRange(date: string, timezone: string): string | null {
  const midnight = new Date(`${date}T00:00:00Z`);
  const timestamp = midnight.getTime();
  if (
    !Number.isFinite(timestamp) ||
    midnight.toISOString().slice(0, 10) !== date
  ) {
    throw new RangeError("Invalid date");
  }
  if (timezone === "UTC") return date;

  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  // Find when each local date starts instead of assuming two midnights are
  // 24 hours apart. On a skipped midnight, this finds the first valid instant.
  const second = 1_000;
  const daySeconds = 86_400;
  const firstSecondOf = (utcMidnight: number, localDate: string) => {
    let low = utcMidnight / second - daySeconds;
    let high = utcMidnight / second + daySeconds;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (formatter.format(mid * second) < localDate) low = mid + 1;
      else high = mid;
    }
    return low;
  };

  const nextMidnight = timestamp + daySeconds * second;
  const nextDate = new Date(nextMidnight).toISOString().slice(0, 10);
  const start = firstSecondOf(timestamp, date);
  const end = firstSecondOf(nextMidnight, nextDate) - 1;
  if (start > end) return null; // The entire civil day was skipped.
  const isoSecond = (epochSecond: number) =>
    new Date(epochSecond * second).toISOString().replace(".000Z", "Z");
  return `${isoSecond(start)}..${isoSecond(end)}`;
}

async function fetchDailyRepoCommits(
  account: Pick<LinkedAccount, "githubId" | "githubLogin" | "token">,
  date: string,
  timezone: string,
  range: string | null,
  orgName: string | null,
  bypass: boolean,
  cacheUserId: string
): Promise<RepoCommit[]> {
  if (range === null) return [];
  const key = metricsCacheKey(cacheUserId, "contributions", {
    date,
    timezone,
    accountId: account.githubId,
    orgName: orgName ?? undefined,
  });

  return withMetricsCache(
    { bypass, key, ttlSeconds: METRICS_CACHE_TTL_SECONDS.contributions },
    async () => {
      const query = new URLSearchParams({
        q: `author:${account.githubLogin} author-date:${range}`,
        per_page: "100",
      });
      const searchRes = await githubRequest(
        `${GITHUB_API}/search/commits?${query.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${account.token}`,
            Accept: "application/vnd.github+json",
          },
          cache: "no-store",
        }
      );

      if (!searchRes.ok) throw new Error("GitHub API error");

      const data = (await searchRes.json()) as SearchCommitsResponse;
      const repoMap = new Map<string, { count: number; url: string }>();
      for (const item of data.items ?? []) {
        const fullName = item.repository?.full_name;
        const url = item.repository?.html_url;
        if (!fullName || !url) continue;
        if (
          orgName &&
          fullName.split("/")[0].toLowerCase() !== orgName.toLowerCase()
        ) {
          continue;
        }

        const existing = repoMap.get(fullName);
        repoMap.set(fullName, {
          count: (existing?.count ?? 0) + 1,
          url,
        });
      }

      return Array.from(repoMap, ([repo, { count, url }]) => ({
        repo,
        count,
        url,
      }));
    }
  );
}

function mergeDailyRepoCommits(groups: RepoCommit[][]): RepoCommit[] {
  const merged = new Map<string, RepoCommit>();
  for (const group of groups) {
    for (const item of group) {
      const current = merged.get(item.repo);
      merged.set(item.repo, {
        ...item,
        count: (current?.count ?? 0) + item.count,
      });
    }
  }
  return Array.from(merged.values());
}

export async function GET(req: NextRequest) {
  const sessionData = await getSessionWithToken();
  const githubLogin = sessionData?.session.githubLogin;
  if (!sessionData || !githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const session = sessionData.session;
  const accessToken = sessionData.accessToken;

  const date = req.nextUrl.searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return Response.json({ error: "Missing or invalid date" }, { status: 400 });
  }

  const timezone = req.nextUrl.searchParams.get("timezone") ?? "UTC";
  let range: string | null;
  try {
    range = authorDateRange(date, timezone);
  } catch {
    return Response.json({ error: "Invalid date or timezone" }, { status: 400 });
  }

  const bypass = isMetricsCacheBypassed(req);
  const requestedAccountId = req.nextUrl.searchParams.get("accountId");
  let targetAccountId = requestedAccountId;
  let orgName: string | null = null;
  if (requestedAccountId?.startsWith("org:")) {
    const parts = requestedAccountId.split(":");
    if (parts.length !== 3 || !parts[1] || !parts[2]) {
      return Response.json(
        { error: "Invalid organization account ID" },
        { status: 400 }
      );
    }
    targetAccountId = parts[1];
    orgName = parts[2];
  }

  const cacheUserId = session.githubId ?? githubLogin;
  let selectedAccount: LinkedAccount;

  if (!targetAccountId || targetAccountId === session.githubId) {
    selectedAccount = {
      githubId: session.githubId ?? githubLogin,
      githubLogin,
      token: accessToken,
    };
  } else {
    if (!session.githubId) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await resolveAppUser(session.githubId, githubLogin);
    if (!user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (targetAccountId === "combined") {
      if (orgName) {
        return Response.json(
          { error: "Invalid organization account ID" },
          { status: 400 }
        );
      }
      const accounts = await getAllAccounts(
        {
          token: accessToken,
          githubId: session.githubId,
          githubLogin,
        },
        user.id
      );
      try {
        const groups = await Promise.all(
          accounts.map((account) =>
            fetchDailyRepoCommits(
              account,
              date,
              timezone,
              range,
              null,
              bypass,
              cacheUserId
            )
          )
        );
        return Response.json({ date, repos: mergeDailyRepoCommits(groups) });
      } catch (error) {
        const githubLimit = githubRateLimitResponse(error);
        if (githubLimit) return githubLimit;
        return Response.json({ error: "GitHub API error" }, { status: 502 });
      }
    }

    if (targetAccountId !== session.githubId) {
      const accountToken = await getAccountToken(user.id, targetAccountId);
      if (!accountToken) {
        return Response.json({ error: "Account not found" }, { status: 404 });
      }

      const { data: accountRow } = await supabaseAdmin
        .from("user_github_accounts")
        .select("github_login")
        .eq("user_id", user.id)
        .eq("github_id", targetAccountId)
        .single();

      if (!accountRow?.github_login) {
        return Response.json({ error: "Account not found" }, { status: 404 });
      }

      selectedAccount = {
        githubId: targetAccountId,
        githubLogin: accountRow.github_login,
        token: accountToken,
      };
    } else {
      selectedAccount = {
        githubId: session.githubId,
        githubLogin,
        token: accessToken,
      };
    }
  }

  try {
    const repos = await fetchDailyRepoCommits(
      selectedAccount,
      date,
      timezone,
      range,
      orgName,
      bypass,
      cacheUserId
    );

    return Response.json({ date, repos });
  } catch (e) {
    const githubLimit = githubRateLimitResponse(e);
    if (githubLimit) return githubLimit;

    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
