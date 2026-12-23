import { collectAuthorCommits, scopeCommits } from "@/lib/github-search";
import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { getAccountToken, getAllAccounts } from "@/lib/github-accounts";
import { GITHUB_API } from "@/lib/github";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import {
  type AccountRepoDetails,
  type RepoLanguage,
  type RepoSummary,
  type RepoResponse,
  rankRepoCommits,
  combineRepoMetrics,
  countExternalRepos,
  toPublicRepoResponse,
} from "@/lib/repo-metrics";
import { supabaseAdmin, isSupabaseAdminAvailable } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";

export const dynamic = "force-dynamic";

async function fetchRepoLanguages(
  token: string,
  repoName: string
): Promise<RepoLanguage[]> {
  // GitHub REST API — NOT the Search API, so it uses the higher quota:
  //   • Authenticated (OAuth token / PAT): 5,000 requests/hour
  //   • Unauthenticated:                      60 requests/hour
  //
  // Called only for the final top six repos in the selected view.
  const res = await githubRequest(`${GITHUB_API}/repos/${repoName}/languages`, {
    headers: {
      // OAuth token / PAT: keeps requests in the 5,000/hr authenticated tier.
      // Without this, 60 req/hr unauthenticated would be exhausted almost immediately.
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
    },
    cache: "no-store",
  });

  // Silently return empty array on any failure (rate limit, private repo access
  // denied, network error) — language data is decorative and should not prevent
  // the repos widget from rendering if this secondary call fails.
  if (!res.ok) {
    return [];
  }

  const langs = (await res.json()) as Record<string, number>;
  const totalBytes = Object.values(langs).reduce(
    (sum, bytes) => sum + bytes,
    0
  );

  if (totalBytes <= 0) {
    return [];
  }

  return Object.entries(langs)
    .map(([name, bytes]) => ({
      name,
      bytes,
      percentage: Math.round((bytes / totalBytes) * 1000) / 10,
    }))
    .sort((a, b) => b.percentage - a.percentage)
    .slice(0, 6);
}

// Keep language enrichment cached per contributing account and repository.
// The account ID and login keep private repository data credential-scoped.
async function enrichRepoLanguages(
  repo: RepoSummary,
  account: { token: string; githubId: string; githubLogin: string },
  bypass: boolean
): Promise<RepoSummary> {
  try {
    const languages = await withMetricsCache(
      {
        bypass,
        key: metricsCacheKey(account.githubId, "repos", {
          v: 3,
          githubLogin: account.githubLogin,
          languageRepo: repo.name.toLowerCase(),
        }),
        ttlSeconds: METRICS_CACHE_TTL_SECONDS.repos,
      },
      () => fetchRepoLanguages(account.token, repo.name)
    );
    return languages.length > 0 ? { ...repo, languages } : repo;
  } catch {
    // Language data is optional; a failed lookup must not discard commit counts.
    return repo;
  }
}

async function publicReposForAccount(
  details: AccountRepoDetails,
  account: { token: string; githubId: string; githubLogin: string },
  bypass: boolean
): Promise<RepoResponse> {
  const result = toPublicRepoResponse(details);
  return {
    ...result,
    repos: await Promise.all(
      result.repos.map((repo) => enrichRepoLanguages(repo, account, bypass))
    ),
  };
}

async function fetchReposForAccount(
  token: string,
  githubLogin: string,
  days: number,
  cacheContext: { bypass: boolean; userId: string },
  orgName?: string | null,
  excludedOrgs: string[] = []
): Promise<AccountRepoDetails> {
  // Cache key is scoped per user + githubLogin + days so different time range
  // selections and multi-account views don't return each other's cached results.
  const normalizedExcludedOrgs = orgName ? [] : [...excludedOrgs].sort();
  const key = metricsCacheKey(cacheContext.userId, "repos", {
    v: 3, // Cached summaries now include every repository.
    days,
    githubLogin,
    orgName: orgName || undefined,
    excludedOrgs:
      normalizedExcludedOrgs.length > 0
        ? normalizedExcludedOrgs.join(",")
        : undefined,
  });

  // withMetricsCache returns cached results within the TTL window, skipping all
  // GitHub API calls below. This is the primary protection against exhausting
  // the Search API's 30 req/min rate limit on repeated dashboard loads.
  return withMetricsCache(
    {
      bypass: cacheContext.bypass,
      key,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS.repos,
    },
    async () => {
      const sinceStr = new Date(Date.now() - days * 86400000)
        .toISOString()
        .slice(0, 10);

      type RepoCommit = {
        repository: {
          full_name: string;
          html_url: string;
          description: string | null;
        };
        commit: { author: { date: string } };
      };
      // Org views are slices of the shared commit timeline, so they cost no searches.
      const search = await collectAuthorCommits<RepoCommit>(
        githubLogin,
        sinceStr,
        token,
        { fresh: cacheContext.bypass }
      );
      search.items = scopeCommits(search.items, {
        org: orgName,
        excludedOrgs: normalizedExcludedOrgs,
      });
      const data = { items: search.items };

      // Group commits by repository and count them.
      // Each item in the Search API response represents one commit, so we tally
      // per repo to find the most actively committed-to repositories.
      const repoMap = new Map<string, RepoSummary>();
      for (const item of data.items) {
        const name = item.repository.full_name;
        const key = name.toLowerCase();
        const existing = repoMap.get(key);
        if (existing) {
          existing.commits++;
        } else {
          repoMap.set(key, {
            name,
            commits: 1,
            description: item.repository.description,
            url: item.repository.html_url,
          });
        }
      }

      // Cache all counts; select and enrich only the global top six later.
      const repos = [...repoMap.values()];
      const repoNames = repos.map((repo) => repo.name);

      return {
        repos,
        days,
        complete: search.complete,
        sampledCommits: search.items.length,
        totalRepos: repoNames.length,
        externalRepos: countExternalRepos(repoNames, githubLogin),
        partialReason: search.partialReason,
        repoNames,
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
  // Session contains the GitHub OAuth token issued at sign-in.
  // Both accessToken and githubLogin are required: token for API auth,
  // login for the Commit Search query filter.
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.error === "TokenRevoked") {
    return githubAuthErrorResponse();
  }

  const daysParam = req.nextUrl.searchParams.get("days");
  const parsedDays = daysParam ? parseInt(daysParam, 10) : NaN;
  // Clamp days between 1 and 365 — GitHub Commit Search supports up to ~1 year lookback.
  const days = Number.isNaN(parsedDays)
    ? 30
    : Math.max(1, Math.min(365, parsedDays));
  const accountId = req.nextUrl.searchParams.get("accountId");
  const bypass = isMetricsCacheBypassed(req);

  let orgName: string | null = null;
  let targetAccountId: string | null = accountId;

  if (accountId && accountId.startsWith("org:")) {
    const parts = accountId.split(":");
    targetAccountId = parts[1];
    orgName = parts[2];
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
    } catch (err) {
      console.error("Failed to load excluded orgs config:", err);
    }
  }

  // No accountId = use the primary signed-in GitHub account only.
  if (!targetAccountId) {
    try {
      const result = await fetchReposForAccount(
        session.accessToken,
        session.githubLogin,
        days,
        { bypass, userId: session.githubId ?? session.githubLogin },
        orgName,
        excludedOrgs
      );
      return Response.json(
        await publicReposForAccount(
          result,
          {
            token: session.accessToken,
            githubId: session.githubId ?? session.githubLogin,
            githubLogin: session.githubLogin,
          },
          bypass
        )
      );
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

    // Each account makes its own Search API call — N accounts = N requests
    // against the 30 req/min Search API limit. Promise.allSettled ensures one
    // account's rate limit error or expired token doesn't block the others.
    const results = await Promise.allSettled(
      accounts.map((account) =>
        fetchReposForAccount(
          account.token,
          account.githubLogin,
          days,
          { bypass, userId: account.githubId },
          orgName,
          excludedOrgs
        )
      )
    );

    // Combine fulfilled results while preserving completeness metadata,
    // sampled commit totals, and deduplicated/multi-owner repo counts.
    // If all accounts fail, propagate rate-limit/auth errors before falling back to 502.
    const merged = combineRepoMetrics(
      results,
      accounts.map((account) => account.githubLogin)
    );

    if (!merged) {
      return combinedFailureResponse(results);
    }

    // Use the same ranking and contributing-account selection as repo-health.
    // Empty lists preserve account indexes when an account request failed.
    const ranked = rankRepoCommits(
      results.map((result) =>
        result.status === "fulfilled" ? result.value.repos : []
      )
    ).slice(0, 6);
    return Response.json({
      ...merged,
      repos: await Promise.all(
        ranked.map(({ repo, accountIndex }) =>
          enrichRepoLanguages(repo, accounts[accountIndex], bypass)
        )
      ),
    });
  }

  // accountId matches the primary session account — no extra token lookup needed.
  if (targetAccountId === session.githubId) {
    try {
      const result = await fetchReposForAccount(
        session.accessToken,
        session.githubLogin,
        days,
        { bypass, userId: session.githubId },
        orgName,
        excludedOrgs
      );
      return Response.json(
        await publicReposForAccount(
          result,
          {
            token: session.accessToken,
            githubId: session.githubId,
            githubLogin: session.githubLogin,
          },
          bypass
        )
      );
    } catch (e) {
      const githubLimit = githubRateLimitResponse(e);
      if (githubLimit) return githubLimit;
      if (e instanceof GitHubAuthError) return githubAuthErrorResponse();
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }
  }

  try {
    // accountId is a different linked account — look up its token from Supabase.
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

    const result = await fetchReposForAccount(
      accountToken,
      accountRow.github_login,
      days,
      { bypass, userId: targetAccountId },
      orgName,
      excludedOrgs
    );
    return Response.json(
      await publicReposForAccount(
        result,
        {
          token: accountToken,
          githubId: targetAccountId,
          githubLogin: accountRow.github_login,
        },
        bypass
      )
    );
  } catch (e) {
    const githubLimit = githubRateLimitResponse(e);
    if (githubLimit) return githubLimit;

    if (e instanceof GitHubAuthError) return githubAuthErrorResponse();
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
