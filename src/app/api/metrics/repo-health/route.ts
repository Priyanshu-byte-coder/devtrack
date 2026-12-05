import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubGraphQL } from "@/lib/github-fetch";
import {
  collectAuthorCommits,
  requireUnthrottled,
  scopeCommits,
} from "@/lib/github-search";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { computeHealthScore } from "@/lib/repo-health";
import {
  isMetricsCacheBypassed,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { getAccountToken, getAllAccounts } from "@/lib/github-accounts";
import { resolveAppUser } from "@/lib/resolve-user";
import { supabaseAdmin, isSupabaseAdminAvailable } from "@/lib/supabase";
import type {
  RepoHealthResponse,
  RepoHealthSignals,
  RepoHealthScore,
} from "@/types/repo-health";

export const dynamic = "force-dynamic";

interface RepoSummary {
  name: string;
  commits: number;
  url: string;
}
interface RepoListResponse {
  repos: RepoSummary[];
  days: number;
}

/** A GitHub account whose commits count towards the selected view. */
interface ScopedAccount {
  token: string;
  githubLogin: string;
}

/** A top repo plus the token of the account that can read it. */
interface ScopedRepo extends RepoSummary {
  token: string;
}

/**
 * Organizations the user switched off in settings. Mirrors
 * /api/metrics/repos so both routes rank the same top repos.
 */
async function loadExcludedOrgs(githubId?: string): Promise<string[]> {
  if (!isSupabaseAdminAvailable || !githubId) return [];
  try {
    const { data: dbUser } = await supabaseAdmin
      .from("users")
      .select("organizations_config")
      .eq("github_id", githubId)
      .single();
    const orgsConfig = (dbUser?.organizations_config || {}) as Record<
      string,
      boolean
    >;
    return Object.entries(orgsConfig)
      .filter(([, enabled]) => enabled === false)
      .map(([org]) => org);
  } catch (err) {
    console.error("Failed to load excluded orgs config:", err);
    return [];
  }
}

/**
 * Top 6 repos across the given accounts. For the combined view a repo touched
 * by several accounts has its commits summed and keeps the token of the
 * account with the most commits there, so private repos stay readable.
 */
async function fetchScopedTopRepos(
  accounts: ScopedAccount[],
  days: number,
  scope: { orgName: string | null; excludedOrgs: string[] }
): Promise<ScopedRepo[]> {
  const perAccount = await Promise.all(
    accounts.map(async (account) => ({
      token: account.token,
      repos: (
        await fetchReposForAccount(
          account.token,
          account.githubLogin,
          days,
          scope
        )
      ).repos,
    }))
  );

  const merged = new Map<string, ScopedRepo & { best: number }>();
  for (const { token, repos } of perAccount) {
    for (const repo of repos) {
      const existing = merged.get(repo.name);
      if (!existing) {
        merged.set(repo.name, { ...repo, token, best: repo.commits });
        continue;
      }
      existing.commits += repo.commits;
      if (repo.commits > existing.best) {
        existing.best = repo.commits;
        existing.token = token;
      }
    }
  }

  return [...merged.values()]
    .sort((a, b) => b.commits - a.commits)
    .slice(0, 6)
    .map(({ best: _best, ...repo }) => repo);
}

async function fetchReposForAccount(
  token: string,
  githubLogin: string,
  days: number,
  scope: { orgName: string | null; excludedOrgs: string[] } = {
    orgName: null,
    excludedOrgs: [],
  }
): Promise<RepoListResponse> {
  const since = new Date(Date.now() - days * 86400000)
    .toISOString()
    .slice(0, 10);

  // Active repos come from the shared commit timeline, so this costs no extra searches.
  const data = requireUnthrottled(
    await collectAuthorCommits<{
      commit: { author: { date: string } };
      repository: { full_name: string; html_url: string };
    }>(githubLogin, since, token)
  );
  // Same scoping as /api/metrics/repos: an org view keeps only that org's
  // repos, otherwise orgs switched off in settings are dropped.
  data.items = scopeCommits(data.items, {
    org: scope.orgName,
    excludedOrgs: scope.orgName ? [] : scope.excludedOrgs,
  });
  const repoMap: Record<string, { commits: number; url: string }> = {};
  for (const item of data.items) {
    const name = item.repository.full_name;
    if (!repoMap[name])
      repoMap[name] = { commits: 0, url: item.repository.html_url };
    repoMap[name].commits++;
  }
  // Slice to top 6 repos to cap the number of fetchSignalsForRepo calls below.
  return {
    repos: Object.entries(repoMap)
      .map(([name, info]) => ({ name, ...info }))
      .sort((a, b) => b.commits - a.commits)
      .slice(0, 6),
    days,
  };
}

function hoursBetween(a: string, b: string): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / 3600000;
}
function daysSince(isoDate: string): number {
  return Math.max(
    0,
    Math.floor((Date.now() - new Date(isoDate).getTime()) / 86400000)
  );
}

const REPO_SIGNALS_QUERY = `
  query RepoSignals($owner: String!, $name: String!, $since: GitTimestamp!) {
    repository(owner: $owner, name: $name) {
      issues(states: OPEN) { totalCount }
      recentPrs: pullRequests(first: 100, orderBy: { field: CREATED_AT, direction: DESC }) {
        nodes { createdAt closedAt }
      }
      mergedPrs: pullRequests(first: 100, states: MERGED, orderBy: { field: UPDATED_AT, direction: DESC }) {
        nodes { mergedAt }
      }
      defaultBranchRef {
        target {
          ... on Commit {
            window: history(since: $since) { totalCount }
            latest: history(first: 1) { nodes { committedDate } }
          }
        }
      }
    }
  }
`;

interface RepoSignalsData {
  repository: {
    issues: { totalCount: number };
    recentPrs: { nodes: Array<{ createdAt: string; closedAt: string | null }> };
    mergedPrs: { nodes: Array<{ mergedAt: string | null }> };
    defaultBranchRef: {
      target: {
        window?: { totalCount: number };
        latest?: { nodes: Array<{ committedDate: string }> };
      };
    } | null;
  } | null;
}

// One GraphQL request per repo replaces four Search API calls: six repos used to
// spend 24 of the 30 searches/minute shared by the whole dashboard.
async function fetchSignalsForRepo(
  token: string,
  repoFullName: string,
  days: number
): Promise<RepoHealthSignals> {
  const sinceMs = Date.now() - days * 86400000;
  const [owner, name] = repoFullName.split("/");
  const { repository } = await githubGraphQL<RepoSignalsData>(
    REPO_SIGNALS_QUERY,
    token,
    {
      owner,
      name,
      since: new Date(sinceMs).toISOString(),
    }
  );
  if (!repository) throw new Error("Repository not found");

  const opened = repository.recentPrs.nodes.filter(
    (pr) => Date.parse(pr.createdAt) > sinceMs
  );
  const mergedCount = repository.mergedPrs.nodes.filter(
    (pr) => pr.mergedAt && Date.parse(pr.mergedAt) > sinceMs
  ).length;
  const closedItems = opened.filter((pr) => pr.closedAt);
  const avgPrOpenTimeHours =
    closedItems.length > 0
      ? closedItems.reduce(
          (sum, pr) => sum + hoursBetween(pr.createdAt, pr.closedAt!),
          0
        ) / closedItems.length
      : 0;

  const target = repository.defaultBranchRef?.target;
  const lastCommitDate = target?.latest?.nodes[0]?.committedDate ?? null;

  return {
    commitFrequency: target?.window?.totalCount ?? 0,
    prMergeRate: opened.length > 0 ? mergedCount / opened.length : 0,
    avgPrOpenTimeHours,
    openIssuesCount: repository.issues.totalCount,
    // 9999 signals "no commits found" — treated as maximum staleness by computeHealthScore.
    daysSinceLastCommit: lastCommitDate ? daysSince(lastCommitDate) : 9999,
    contributorCount: 0,
    documentationScore: 0,
  };
}

export async function GET(req: NextRequest) {
  // Session contains the GitHub OAuth token issued at sign-in.
  // Both accessToken and githubLogin are required for the API calls below.
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const requestedDays = parseInt(
    req.nextUrl.searchParams.get("days") ?? "30",
    10
  );
  // Only allow 7, 30, or 90 day windows — other values default to 30.
  const days =
    requestedDays === 7 || requestedDays === 30 || requestedDays === 90
      ? requestedDays
      : 30;

  // Resolve the account selected in AccountToggle the same way
  // /api/metrics/repos does, so health scores line up with the Top
  // repositories list they are shown next to.
  const accountId = req.nextUrl.searchParams.get("accountId");
  let orgName: string | null = null;
  let targetAccountId: string | null = accountId;
  if (accountId?.startsWith("org:")) {
    const [, orgAccountId, orgLogin] = accountId.split(":");
    if (!orgAccountId || !orgLogin) {
      return Response.json({ error: "Invalid accountId" }, { status: 400 });
    }
    targetAccountId = orgAccountId;
    orgName = orgLogin;
  }

  const primary: ScopedAccount = {
    token: session.accessToken,
    githubLogin: session.githubLogin,
  };
  let accounts: ScopedAccount[];
  try {
    if (!targetAccountId || targetAccountId === session.githubId) {
      accounts = [primary];
    } else {
      if (!session.githubId) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      const userRow = await resolveAppUser(
        session.githubId,
        session.githubLogin
      );
      if (!userRow) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      if (targetAccountId === "combined") {
        accounts = await getAllAccounts(
          {
            token: session.accessToken,
            githubId: session.githubId,
            githubLogin: session.githubLogin,
          },
          userRow.id
        );
      } else {
        const token = await getAccountToken(userRow.id, targetAccountId);
        const { data: accountRow } = token
          ? await supabaseAdmin
              .from("user_github_accounts")
              .select("github_login")
              .eq("user_id", userRow.id)
              .eq("github_id", targetAccountId)
              .single()
          : { data: null };
        if (!token || !accountRow?.github_login) {
          return Response.json({ error: "Account not found" }, { status: 404 });
        }
        accounts = [{ token, githubLogin: accountRow.github_login }];
      }
    }
  } catch (err) {
    console.error("repo-health: failed to resolve account", err);
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }

  const excludedOrgs = orgName ? [] : await loadExcludedOrgs(session.githubId);

  const bypass = isMetricsCacheBypassed(req);
  const key = metricsCacheKey(
    session.githubId ?? session.githubLogin,
    "repo-health" as any,
    {
      days,
      accountId: accountId || undefined,
      excludedOrgs: excludedOrgs.length > 0 ? excludedOrgs.join(",") : undefined,
    }
  );

  try {
    // Cache TTL of 10 minutes (600 seconds) — repo health signals (commit frequency,
    // PR merge rate, open issues) change slowly and each load costs one GraphQL
    // request per repo.
    const data = await withMetricsCache(
      { bypass, key, ttlSeconds: 30 * 60 },
      async () => {
        // Step 1: identify the top 6 repos for the selected view from the
        // shared commit timeline.
        const topRepos = await fetchScopedTopRepos(accounts, days, {
          orgName,
          excludedOrgs,
        });

        const scores: RepoHealthScore[] = [];
        for (const repo of topRepos) {
          try {
            // Step 2: fetch health signals for each repo (one GraphQL request per repo).
            // Individual repo failures are silently skipped — a rate limit on one repo
            // should not prevent health scores for the remaining repos from loading.
            const signals = await fetchSignalsForRepo(
              repo.token,
              repo.name,
              days
            );
            scores.push(computeHealthScore(repo.name, signals));
          } catch (e) {
            // Swallow per-repo errors (rate limit, private repo, network blip).
            // The repo is simply omitted from the scores array rather than failing the request.
          }
        }
        return { repos: scores };
      }
    );
    return Response.json(data);
  } catch (e) {
    const githubLimit = githubRateLimitResponse(e);
    if (githubLimit) return githubLimit;

    // Catches errors from fetchReposForAccount (the shared commit timeline).
    // Returns 502 so the client shows an error state rather than an empty health widget.
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
