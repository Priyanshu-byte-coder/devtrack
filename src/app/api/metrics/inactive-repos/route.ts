import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { getSessionWithToken } from "@/lib/get-session-token";
import { NextRequest } from "next/server";
import {
  invalidAccountParamResponse,
  matchesOrgPrefix,
  parseAccountParam,
} from "@/lib/account-param";
import { getAllAccounts, mergeMetrics } from "@/lib/github-accounts";
import { fetchUserRepos, type GitHubRepo } from "@/lib/github";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { resolveGitHubAccountCredentials } from "@/lib/resolve-metrics-account";
import { resolveAppUser } from "@/lib/resolve-user";
import type {
  InactiveRepo,
  InactiveReposResponse,
  RepoVisibility,
} from "@/types/inactive-repos";

export const dynamic = "force-dynamic";

const ALLOWED_THRESHOLDS = new Set([30, 60, 90]);

function parseThreshold(value: string | null): number {
  const parsed = Number.parseInt(value ?? "30", 10);
  return ALLOWED_THRESHOLDS.has(parsed) ? parsed : 30;
}

function getVisibility(repo: GitHubRepo): RepoVisibility {
  if (
    repo.visibility === "public" ||
    repo.visibility === "private" ||
    repo.visibility === "internal"
  ) {
    return repo.visibility;
  }

  return repo.private ? "private" : "public";
}

function getLastActiveAt(repo: GitHubRepo): string | null {
  return repo.pushed_at ?? repo.updated_at ?? null;
}

function formatInactiveRepo(
  repo: GitHubRepo,
  thresholdDays: number
): InactiveRepo | null {
  const lastActiveAt = getLastActiveAt(repo);

  if (!lastActiveAt) {
    return null;
  }

  const activityDate = new Date(lastActiveAt);

  if (Number.isNaN(activityDate.getTime())) {
    return null;
  }

  const inactiveDays = Math.floor(
    (Date.now() - activityDate.getTime()) / 86400000
  );

  if (inactiveDays < thresholdDays) {
    return null;
  }

  return {
    name: repo.full_name,
    lastActiveAt: activityDate.toISOString(),
    inactiveDays,
    visibility: getVisibility(repo),
    url: repo.html_url,
  };
}

function sortInactiveRepos(repos: InactiveRepo[]): InactiveRepo[] {
  return [...repos].sort((a, b) => {
    if (b.inactiveDays !== a.inactiveDays) {
      return b.inactiveDays - a.inactiveDays;
    }

    return (
      new Date(a.lastActiveAt).getTime() - new Date(b.lastActiveAt).getTime()
    );
  });
}

function mergeInactiveRepoLists(
  a: InactiveRepo[],
  b: InactiveRepo[]
): InactiveRepo[] {
  const map = new Map<string, InactiveRepo>();

  for (const repo of [...a, ...b]) {
    const existing = map.get(repo.name);

    if (!existing) {
      map.set(repo.name, repo);
      continue;
    }

    const currentTime = new Date(repo.lastActiveAt).getTime();
    const existingTime = new Date(existing.lastActiveAt).getTime();

    if (
      repo.inactiveDays > existing.inactiveDays ||
      (repo.inactiveDays === existing.inactiveDays &&
        currentTime < existingTime)
    ) {
      map.set(repo.name, repo);
    }
  }

  return sortInactiveRepos(Array.from(map.values()));
}

async function fetchInactiveReposForAccount(
  token: string,
  githubLogin: string,
  thresholdDays: number,
  cacheContext: { bypass: boolean; userId: string },
  orgName?: string | null
): Promise<InactiveReposResponse> {
  const key = metricsCacheKey(cacheContext.userId, "inactive-repos", {
    thresholdDays,
    githubLogin,
    ...(orgName ? { orgName } : {}),
  });

  return withMetricsCache(
    {
      bypass: cacheContext.bypass,
      key,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS["inactive-repos"],
    },
    async () => {
      const repos = await fetchUserRepos(token);
      const visibleRepos = orgName
        ? repos.filter((repo) => matchesOrgPrefix(repo.full_name, orgName))
        : repos;
      const inactiveRepos = visibleRepos
        .map((repo) => formatInactiveRepo(repo, thresholdDays))
        .filter((repo): repo is InactiveRepo => repo !== null);

      return {
        repos: sortInactiveRepos(inactiveRepos),
        thresholdDays,
      };
    }
  );
}

function combinedFailureResponse(
  results: PromiseSettledResult<unknown>[]
): Response {
  const reasons = results
    .filter((r): r is PromiseRejectedResult => r.status === "rejected")
    .map((r) => r.reason);

  for (const reason of reasons) {
    const githubLimit = githubRateLimitResponse(reason);
    if (githubLimit) return githubLimit;
  }

  if (reasons.some((reason) => reason instanceof GitHubAuthError)) {
    return githubAuthErrorResponse();
  }

  return Response.json({ error: "GitHub API error" }, { status: 502 });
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

  const thresholdDays = parseThreshold(req.nextUrl.searchParams.get("days"));
  const parsed = parseAccountParam(req.nextUrl.searchParams.get("accountId"));
  if (!parsed) {
    return invalidAccountParamResponse();
  }
  const bypass = isMetricsCacheBypassed(req);

  if (!parsed.isCombined && !parsed.accountId) {
    try {
      const result = await fetchInactiveReposForAccount(
        accessToken,
        githubLogin,
        thresholdDays,
        { bypass, userId: githubId }
      );

      return Response.json(result);
    } catch (e) {
      const githubLimit = githubRateLimitResponse(e);
      if (githubLimit) return githubLimit;
      if (e instanceof GitHubAuthError) return githubAuthErrorResponse();
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }
  }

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
        fetchInactiveReposForAccount(
          account.token,
          account.githubLogin,
          thresholdDays,
          {
            bypass,
            userId: account.githubId,
          }
        )
      )
    );

    const merged = mergeMetrics(results, (a, b) => ({
      thresholdDays: a.thresholdDays,
      repos: mergeInactiveRepoLists(a.repos, b.repos),
    }));

    if (!merged) {
      return combinedFailureResponse(results);
    }

    return Response.json(merged);
  }

  const targetAccountId = parsed.accountId!;
  if (targetAccountId === githubId) {
    try {
      const result = await fetchInactiveReposForAccount(
        accessToken,
        githubLogin,
        thresholdDays,
        { bypass, userId: githubId },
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

  try {
    const result = await fetchInactiveReposForAccount(
      resolved.token,
      resolved.githubLogin,
      thresholdDays,
      { bypass, userId: resolved.githubId },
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
