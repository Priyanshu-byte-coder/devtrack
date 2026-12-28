import { extractValidRepoFromGoal } from "@/lib/goals-sync-utils";
import {
  contributionRangeDays,
  MAX_CUSTOM_RANGE_DAYS,
} from "@/lib/contribution-range";
import { collectAuthorCommits, scopeCommits } from "@/lib/github-search";
import { githubRequest } from "@/lib/github-request";
import {
  githubRateLimitResponse,
  throwIfGitHubRateLimited,
} from "@/lib/github-rate-limit";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  getAccountToken,
  getAllAccounts,
  mergeMetrics,
} from "@/lib/github-accounts";
import { orgSearchSegment } from "@/lib/github-orgs";
import { GITHUB_API, GitHubCommitSearchItem, CommitItem } from "@/lib/github";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { supabaseAdmin } from "@/lib/supabase";
import { isSupabaseAdminAvailable } from "@/lib/supabase-admin";
import { resolveAppUser } from "@/lib/resolve-user";
import { normalizeGitHubUsername } from "@/lib/validate-github-username";
import { getStoredGitLabToken } from "@/lib/gitlab-credentials";
import { logError } from "@/lib/error-handler";
import {
  customRangeSince,
  getDateInTimezone,
  shiftDateKey,
} from "@/lib/request-time-zone";
// ─── GitHub API Rate Limiting ──────────────────────────────────────────────────
// Unauthenticated requests: 60 req/hr (shared per IP).
// Authenticated requests (OAuth token or PAT): 5,000 req/hr per user.
// GitHub Search API has an extra secondary limit: ~30 req/min when authenticated.
//
// This route always sends the user's GitHub OAuth token in the Authorization
// header (from NextAuth session), ensuring the 5,000 req/hr limit applies.
// Users can also add a PAT in settings for the same higher limit.
//
// Rate limit errors: GitHub returns HTTP 403 (primary limit) or HTTP 429
// (secondary/search limit). The X-RateLimit-Remaining: 0 response header
// confirms quota exhaustion. The user sees "GitHub API error" in the dashboard.
// ──────────────────────────────────────────────────────────────────────────────
export const dynamic = "force-dynamic";

interface TimeBlocks {
  morning: number;
  afternoon: number;
  evening: number;
  night: number;
}

interface ContributionResponse {
  days: number;
  complete?: boolean;
  sampledCommits?: number;
  partialReason?: string;
  total: number;
  data: Record<string, number>;
  commits: CommitItem[];
  repoLanguages?: Record<string, string[]>;
  timeBlocks: TimeBlocks;
  /** Commits at 05:00–08:59 and 21:00–04:59 (the Personality Report's "before 9am" / "after 9pm"). */
  edgeHours?: { before9am: number; after9pm: number };
  sources?: {
    github: Record<string, number>;
    gitlab?: Record<string, number>;
  };
}

interface GitLabEvent {
  created_at: string;
  push_data?: {
    commit_count?: number;
  };
}

function getHourInTimezone(dateString: string, timezone: string): number {
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "2-digit",
    hour12: false,
  }).format(new Date(dateString));

  return Number(hour);
}

function mergeContributionDays(
  a: Record<string, number>,
  b: Record<string, number>
): Record<string, number> {
  const result = { ...a };
  for (const [date, count] of Object.entries(b)) {
    result[date] = (result[date] ?? 0) + count;
  }
  return result;
}

function sumContributionDays(data: Record<string, number>): number {
  return Object.values(data).reduce((total, count) => total + count, 0);
}

function githubApiErrorResponse(error: unknown): Response {
  const rateLimitResponse = githubRateLimitResponse(error);

  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  if (error instanceof GitHubAuthError) {
    return githubAuthErrorResponse();
  }

  return Response.json({ error: "GitHub API error" }, { status: 502 });
}

async function fetchContributionsForAccount(
  token: string,
  githubLogin: string,
  days: number,
  cacheContext: {
    bypass: boolean;
    userId: string;
    includeRepoLanguages: boolean;
  },
  timezone: string,
  fromDate?: string,
  repo?: string | null,
  orgName?: string | null,
  excludedOrgs: string[] = [],
  toDate?: string
): Promise<ContributionResponse> {
  const today = getDateInTimezone(new Date().toISOString(), timezone);
  const rangeFrom = fromDate ?? shiftDateKey(today, 1 - days);
  const rangeTo = toDate ?? today;
  const key = metricsCacheKey(cacheContext.userId, "contributions", {
    v: fromDate && toDate ? 2 : 3,
    days,
    githubLogin,
    timezone,
    from: rangeFrom,
    to: rangeTo,
    repo,
    includeRepoLanguages: cacheContext.includeRepoLanguages || undefined,
    orgName: orgName || undefined,
    excludedOrgs: excludedOrgs.length > 0 ? excludedOrgs.join(",") : undefined,
  });

  return withMetricsCache(
    {
      bypass: cacheContext.bypass,
      key,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS.contributions,
    },
    async () => {
      // Local calendar days can overlap adjacent UTC dates. Collect
      // candidates for the whole range, then filter on the viewer's dates.
      const sinceStr =
        timezone !== "UTC" ? customRangeSince(rangeFrom, timezone) : rangeFrom;
      const until = timezone !== "UTC" ? shiftDateKey(rangeTo, 1) : rangeTo;

      const commitItems: CommitItem[] = [];

      // Recent windows share the commit timeline. Bound older Search
      // requests so unrelated commits cannot exhaust the result budget.
      const search = await collectAuthorCommits<GitHubCommitSearchItem>(
        githubLogin,
        sinceStr,
        token,
        {
          fresh: cacheContext.bypass,
          searchUntil: until,
        }
      );

      const allItems = scopeCommits(search.items, {
        repo,
        org: orgName,
        excludedOrgs: orgName ? [] : excludedOrgs,
        until,
      });

      const commitsByDay: Record<string, number> = {};
      const timeBlocks: TimeBlocks = {
        morning: 0,
        afternoon: 0,
        evening: 0,
        night: 0,
      };
      const edgeHours = { before9am: 0, after9pm: 0 };
      for (const item of allItems) {
        const date = getDateInTimezone(item.commit.author.date, timezone);
        if (date < rangeFrom || date > rangeTo) {
          continue;
        }
        commitsByDay[date] = (commitsByDay[date] ?? 0) + 1;
        commitItems.push({
          sha: item.sha,
          message: item.commit.message.split("\n")[0],
          date,
          repo: item.repository?.full_name ?? "unknown",
          url: item.html_url,
        });

        const hour = getHourInTimezone(item.commit.author.date, timezone);
        if (hour >= 6 && hour < 12) timeBlocks.morning++;
        else if (hour >= 12 && hour < 18) timeBlocks.afternoon++;
        else if (hour >= 18 && hour < 22) timeBlocks.evening++;
        else timeBlocks.night++;
        if (hour >= 5 && hour < 9) edgeHours.before9am++;
        else if (hour >= 21 || hour < 5) edgeHours.after9pm++;
      }

      return {
        days,
        total: commitItems.length,
        data: commitsByDay,
        commits: commitItems,
        ...(cacheContext.includeRepoLanguages && {
          repoLanguages: await loadRepoLanguages(
            commitItems,
            token,
            cacheContext.bypass
          ),
        }),
        timeBlocks,
        edgeHours,
        complete: search.complete,
        sampledCommits: commitItems.length,
        partialReason: search.partialReason,
      };
    }
  );
}

const REPO_LANGUAGE_BATCH_SIZE = 25;
const MAX_REPOS_WITH_LANGUAGES = 100;

/** Load language names for the most recent repositories in this response. */
async function loadRepoLanguages(
  commits: CommitItem[],
  token: string,
  fresh: boolean
): Promise<Record<string, string[]>> {
  type LanguageNodes = { languages: { nodes: Array<{ name: string } | null> } };
  const names = [...new Set(commits.map(({ repo }) => repo.toLowerCase()))]
    .filter((name) => /^[\w.-]+\/[\w.-]+$/.test(name))
    .slice(0, MAX_REPOS_WITH_LANGUAGES);
  const result: Record<string, string[]> = {};
  for (let start = 0; start < names.length; start += REPO_LANGUAGE_BATCH_SIZE) {
    const batch = names.slice(start, start + REPO_LANGUAGE_BATCH_SIZE);
    const fields = batch.map((fullName, index) => {
      const [owner, name] = fullName.split("/");
      return `r${index}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { languages(first: 100) { nodes { name } } }`;
    });
    try {
      const response = await githubRequest("https://api.github.com/graphql", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query: `query HeatmapLanguages { ${fields.join(" ")} }`,
        }),
        cache: fresh ? "no-cache" : "no-store",
      });
      if (!response.ok) break;
      const { data } = (await response.json()) as {
        data?: Record<string, LanguageNodes | null>;
      };
      for (const [index, name] of batch.entries()) {
        const nodes = data?.[`r${index}`]?.languages?.nodes ?? [];
        const languages = nodes.flatMap((node) => (node ? [node.name] : []));
        if (languages.length > 0) result[name] = languages;
      }
    } catch {
      // Language metadata is optional. Leave the unfiltered contribution data usable.
      break;
    }
  }
  return result;
}

async function fetchGitLabContributions(
  token: string,
  days: number,
  cacheContext: { bypass: boolean; userId: string },
  timezone: string
): Promise<ContributionResponse> {
  const key = metricsCacheKey(cacheContext.userId, "contributions", {
    days,
    source: "gitlab",
    timezone,
  });

  return withMetricsCache(
    {
      bypass: cacheContext.bypass,
      key,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS.contributions,
    },
    async () => {
      const since = new Date();
      since.setDate(since.getDate() - days);
      since.setHours(0, 0, 0, 0);

      const MAX_PAGES = 10;
      let page = 1;
      const commitsByDay: Record<string, number> = {};

      while (page > 0 && page <= MAX_PAGES) {
        const url = new URL("https://gitlab.com/api/v4/events");
        url.searchParams.set("action", "pushed");
        url.searchParams.set("per_page", "100");
        url.searchParams.set("page", String(page));

        // Plain fetch, not githubRequest: its rate-limit handling reads
        // GitHub headers and would misreport a GitLab 429 as GitHub quota.
        const response = await fetch(url.toString(), {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
          signal: AbortSignal.timeout(10_000),
        });

        if (!response.ok) {
          throw new Error("GitLab API error");
        }

        const events = (await response.json()) as GitLabEvent[];
        if (events.length === 0) break;

        let reachedCutoff = false;
        for (const event of events) {
          const eventDate = new Date(event.created_at);
          if (eventDate < since) {
            reachedCutoff = true;
            break;
          }

          const count = event.push_data?.commit_count ?? 0;
          if (!count) continue;

          const dateKey = getDateInTimezone(event.created_at, timezone);
          commitsByDay[dateKey] = (commitsByDay[dateKey] ?? 0) + count;
        }

        if (reachedCutoff) break;

        const nextPage = response.headers.get("x-next-page");
        if (!nextPage || nextPage === "0") break;
        const parsedNext = Number(nextPage);
        page = Number.isFinite(parsedNext) ? parsedNext : 0;
      }

      return {
        days,
        total: sumContributionDays(commitsByDay),
        data: commitsByDay,
        commits: [],
        timeBlocks: { morning: 0, afternoon: 0, evening: 0, night: 0 },
      };
    }
  );
}

async function mergeGitLabContributions(
  result: ContributionResponse,
  token: string,
  days: number,
  cacheContext: { bypass: boolean; userId: string },
  timezone: string
): Promise<ContributionResponse> {
  const gitlabResult = await fetchGitLabContributions(
    token,
    days,
    cacheContext,
    timezone
  ).catch(() => null);

  if (!gitlabResult) {
    return result;
  }

  const combinedData = mergeContributionDays(result.data, gitlabResult.data);
  const combinedTotal = result.total + sumContributionDays(gitlabResult.data);

  return {
    ...result,
    days: result.days,
    total: combinedTotal,
    data: combinedData,
    commits: result.commits,
    timeBlocks: result.timeBlocks,
    sources: {
      github: result.data,
      gitlab: gitlabResult.data,
    },
  };
}

export async function GET(req: NextRequest) {
  const timezone = req.nextUrl.searchParams.get("timezone") || "UTC";
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const fromParam = req.nextUrl.searchParams.get("from");
  const toParam = req.nextUrl.searchParams.get("to");
  const repoParam = req.nextUrl.searchParams.get("repo");

  let days: number;
  let fromDate: string | undefined;

  if (fromParam && toParam) {
    fromDate = fromParam;
    days = contributionRangeDays(fromParam, toParam);
  } else {
    const daysParam = req.nextUrl.searchParams.get("days");
    const parsedDays = daysParam ? parseInt(daysParam, 10) : NaN;
    days = Number.isNaN(parsedDays)
      ? 30
      : Math.max(1, Math.min(365, parsedDays));
  }

  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone }).format();
  } catch {
    return Response.json({ error: "Invalid timezone" }, { status: 400 });
  }
  if (
    !Number.isFinite(days) ||
    days < 1 ||
    days > MAX_CUSTOM_RANGE_DAYS ||
    (fromParam && !/^\d{4}-\d{2}-\d{2}$/.test(fromParam)) ||
    (toParam && !/^\d{4}-\d{2}-\d{2}$/.test(toParam)) ||
    Boolean(fromParam) !== Boolean(toParam)
  ) {
    return Response.json({ error: "Invalid date range" }, { status: 400 });
  }
  if (
    repoParam &&
    !extractValidRepoFromGoal({ id: "", unit: "commits", repo: repoParam })
  )
    return Response.json({ error: "Invalid repository" }, { status: 400 });

  const accountId = req.nextUrl.searchParams.get("accountId");
  const usernameParam = req.nextUrl.searchParams.get("username");
  const username = usernameParam
    ? normalizeGitHubUsername(usernameParam)
    : null;
  const bypass = isMetricsCacheBypassed(req);
  const includeRepoLanguages =
    req.nextUrl.searchParams.get("includeRepoLanguages") === "1";
  const cacheOptions = { bypass, includeRepoLanguages };
  // GitLab is connected in Settings; the encrypted token lives in
  // gitlab_credentials. Compare mode (another username) never merges the
  // viewer's own GitLab activity into someone else's heatmap.
  let gitlabToken: string | undefined;
  if (!username && session.githubId) {
    const appUser = await resolveAppUser(
      session.githubId,
      session.githubLogin
    ).catch(() => null);
    if (appUser) gitlabToken = await getStoredGitLabToken(appUser.id);
  }

  if (usernameParam && !username) {
    return Response.json({ error: "Invalid GitHub username" }, { status: 400 });
  }

  // Compare mode path: explicitly fetch contributions for a target username.
  let orgName: string | null = null;
  let targetAccountId: string | null = accountId;

  if (accountId && accountId.startsWith("org:")) {
    const parts = accountId.split(":");
    targetAccountId = parts[1];
    orgName = parts[2];
    if (!targetAccountId || !orgName) {
      return Response.json(
        { error: "Invalid organization account ID" },
        { status: 400 }
      );
    }
  }

  // Load excluded organizations config
  let excludedOrgs: string[] = [];
  if (isSupabaseAdminAvailable && session.githubId) {
    try {
      const { data: dbUser } = await supabaseAdmin
        .from("users")
        .select("organizations_config")
        .eq("github_id", session.githubId)
        .single();

      const orgsConfig = (dbUser?.organizations_config || {}) as Record<
        string,
        boolean
      >;
      excludedOrgs = Object.entries(orgsConfig)
        .filter(([_, enabled]) => enabled === false)
        .map(([org]) => org);
    } catch (error) {
      logError(error, {
        endpoint: "/api/metrics/contributions",
        operation: "loadExcludedOrgsConfig",
      });
    }
  }

  // Compare mode path: explicitly fetch contributions for a target username.
  if (username) {
    try {
      const result = await fetchContributionsForAccount(
        session.accessToken,
        username,
        days,
        { ...cacheOptions, userId: session.githubId ?? session.githubLogin },
        timezone,
        fromDate,
        repoParam,
        orgName,
        excludedOrgs,
        toParam ?? undefined
      );
      return Response.json(result);
    } catch (error) {
      return githubApiErrorResponse(error);
    }
  }

  if (!targetAccountId) {
    try {
      const result = await fetchContributionsForAccount(
        session.accessToken,
        session.githubLogin,
        days,
        { ...cacheOptions, userId: session.githubId ?? session.githubLogin },
        timezone,
        fromDate,
        repoParam,
        orgName,
        excludedOrgs,
        toParam ?? undefined
      );

      if (!gitlabToken) {
        return Response.json(result);
      }

      const merged = await mergeGitLabContributions(
        result,
        gitlabToken,
        days,
        {
          bypass,
          userId: session.githubId ?? session.githubLogin,
        },
        timezone
      );

      return Response.json(merged);
    } catch (error) {
      return githubApiErrorResponse(error);
    }
  }

  if (!session.githubId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userRow = await resolveAppUser(session.githubId, session.githubLogin);

  if (!userRow) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (targetAccountId === "combined") {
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
        fetchContributionsForAccount(
          account.token,
          account.githubLogin,
          days,
          { ...cacheOptions, userId: account.githubId },
          timezone,
          fromDate,
          repoParam,
          orgName,
          excludedOrgs,
          toParam ?? undefined
        )
      )
    );

    const rateLimitedResult = results.find(
      (result): result is PromiseRejectedResult =>
        result.status === "rejected" &&
        githubRateLimitResponse(result.reason) !== null
    );

    if (rateLimitedResult) {
      return githubApiErrorResponse(rateLimitedResult.reason);
    }

    const merged = mergeMetrics(results, (a, b) => ({
      days: a.days,
      complete: a.complete !== false && b.complete !== false,
      sampledCommits:
        (a.sampledCommits ?? a.commits.length) +
        (b.sampledCommits ?? b.commits.length),
      partialReason: a.partialReason ?? b.partialReason,
      total: a.total + b.total,
      data: mergeContributionDays(a.data, b.data),
      ...(includeRepoLanguages && {
        repoLanguages: { ...a.repoLanguages, ...b.repoLanguages },
      }),
      commits: [...a.commits, ...b.commits].sort(
        (c, d) => d.date.localeCompare(c.date) || d.sha.localeCompare(c.sha)
      ),
      timeBlocks: {
        morning: a.timeBlocks.morning + b.timeBlocks.morning,
        afternoon: a.timeBlocks.afternoon + b.timeBlocks.afternoon,
        evening: a.timeBlocks.evening + b.timeBlocks.evening,
        night: a.timeBlocks.night + b.timeBlocks.night,
      },
      edgeHours: {
        before9am:
          (a.edgeHours?.before9am ?? 0) + (b.edgeHours?.before9am ?? 0),
        after9pm: (a.edgeHours?.after9pm ?? 0) + (b.edgeHours?.after9pm ?? 0),
      },
    }));

    if (!merged) {
      const authFailedResult = results.find(
        (result): result is PromiseRejectedResult =>
          result.status === "rejected" &&
          result.reason instanceof GitHubAuthError
      );
      if (authFailedResult) {
        return githubAuthErrorResponse();
      }
      return Response.json({ error: "All accounts failed" }, { status: 502 });
    }

    if (!gitlabToken) {
      return Response.json(merged);
    }

    const combined = await mergeGitLabContributions(
      merged,
      gitlabToken,
      days,
      { bypass, userId: session.githubId },
      timezone
    );

    return Response.json(combined);
  }

  if (targetAccountId === session.githubId) {
    try {
      const result = await fetchContributionsForAccount(
        session.accessToken,
        session.githubLogin,
        days,
        { ...cacheOptions, userId: session.githubId },
        timezone,
        fromDate,
        repoParam,
        orgName,
        excludedOrgs,
        toParam ?? undefined
      );

      if (!gitlabToken) {
        return Response.json(result);
      }

      const merged = await mergeGitLabContributions(
        result,
        gitlabToken,
        days,
        {
          bypass,
          userId: session.githubId,
        },
        timezone
      );

      return Response.json(merged);
    } catch (error) {
      return githubApiErrorResponse(error);
    }
  }

  const accountToken = await getAccountToken(userRow.id, targetAccountId);

  if (!accountToken) {
    return Response.json({ error: "Account not found" }, { status: 404 });
  }

  const { data: accountRow } = await supabaseAdmin
    .from("user_github_accounts")
    .select("github_login")
    .eq("user_id", userRow.id)
    .eq("github_id", targetAccountId)
    .single();

  if (!accountRow?.github_login) {
    return Response.json({ error: "Account not found" }, { status: 404 });
  }

  try {
    const result = await fetchContributionsForAccount(
      accountToken,
      accountRow.github_login,
      days,
      { ...cacheOptions, userId: targetAccountId },
      timezone,
      fromDate,
      repoParam,
      orgName,
      excludedOrgs,
      toParam ?? undefined
    );
    return Response.json(result);
  } catch (error) {
    const githubLimit = githubRateLimitResponse(error);
    if (githubLimit) return githubLimit;

    return githubApiErrorResponse(error);
  }
}
