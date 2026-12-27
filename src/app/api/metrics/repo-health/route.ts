import {
  GitHubRateLimitError,
  githubRateLimitResponse,
} from "@/lib/github-rate-limit";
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
import { rankRepoCommits } from "@/lib/repo-metrics";
import { computePrStats, type RepoHealthPrNode } from "@/lib/repo-health-prs";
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
    accounts.map(async (account) =>
      (
        await fetchReposForAccount(
          account.token,
          account.githubLogin,
          days,
          scope
        )
      ).repos.map((repo) => ({ ...repo, description: null }))
    )
  );

  return rankRepoCommits(perAccount)
    .slice(0, 6)
    .map(({ repo, accountIndex }) => ({
      name: repo.name,
      commits: repo.commits,
      url: repo.url,
      token: accounts[accountIndex].token,
    }));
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
  const repoMap = new Map<string, RepoSummary>();
  for (const item of data.items) {
    const name = item.repository.full_name;
    const key = name.toLowerCase();
    const existing = repoMap.get(key);
    if (existing) {
      existing.commits++;
    } else {
      repoMap.set(key, { name, commits: 1, url: item.repository.html_url });
    }
  }
  // Keep all repositories until commit counts have been merged across accounts.
  // fetchScopedTopRepos applies the top-six limit before fetching health signals.
  return {
    repos: [...repoMap.values()],
    days,
  };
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
        nodes { createdAt closedAt mergedAt }
        pageInfo { hasNextPage endCursor }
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

interface PrPage {
  nodes: RepoHealthPrNode[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

const PR_PAGE_QUERY = `
  query RepoPrPage($owner: String!, $name: String!, $after: String!) {
    repository(owner: $owner, name: $name) {
      recentPrs: pullRequests(first: 100, after: $after, orderBy: { field: CREATED_AT, direction: DESC }) {
        nodes { createdAt closedAt mergedAt }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`;
const MAX_PR_PAGES = 3;

interface RepoSignalsData {
  repository: {
    issues: { totalCount: number };
    recentPrs: PrPage;
    defaultBranchRef: {
      target: {
        window?: { totalCount: number };
        latest?: { nodes: Array<{ committedDate: string }> };
      };
    } | null;
  } | null;
}

// PR pages are ordered newest first, so stop once the window boundary is reached.
async function collectWindowPrs(
  first: PrPage,
  sinceMs: number,
  token: string,
  owner: string,
  name: string
): Promise<{ nodes: RepoHealthPrNode[]; sampled: boolean } | null> {
  const nodes: RepoHealthPrNode[] = [];
  const cursors = new Set<string>();
  let page = first;
  for (let count = 1; count <= MAX_PR_PAGES; count++) {
    if (!page || !Array.isArray(page.nodes) || !page.pageInfo) return null;
    nodes.push(...page.nodes);
    const last = page.nodes.at(-1);
    if (
      !page.pageInfo.hasNextPage ||
      (last && Date.parse(last.createdAt) <= sinceMs)
    ) {
      return { nodes, sampled: false };
    }
    const cursor = page.pageInfo.endCursor;
    if (!cursor || !last || cursors.has(cursor)) return null;
    if (count === MAX_PR_PAGES) return { nodes, sampled: true };
    cursors.add(cursor);
    try {
      const result = await githubGraphQL<{
        repository: { recentPrs: PrPage } | null;
      }>(PR_PAGE_QUERY, token, { owner, name, after: cursor });
      if (!result.repository) return null;
      page = result.repository.recentPrs;
    } catch {
      // Keep the other signals, but do not score a partial PR cohort.
      return null;
    }
  }
  return null;
}

// The initial request collects all non-PR signals as well as the first PR page.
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

  // Merge rate and open time both use the PRs opened in the window, so the
  // rate stays within 0–1 (see computePrStats).
  const prs = await collectWindowPrs(
    repository.recentPrs,
    sinceMs,
    token,
    owner,
    name
  );
  const { prMergeRate, avgPrOpenTimeHours } = prs
    ? computePrStats(prs.nodes, sinceMs)
    : { prMergeRate: null, avgPrOpenTimeHours: null };

  const target = repository.defaultBranchRef?.target;
  const lastCommitDate = target?.latest?.nodes[0]?.committedDate ?? null;

  return {
    commitFrequency: target?.window?.totalCount ?? 0,
    prMergeRate,
    avgPrOpenTimeHours,
    ...(prs === null ? { prStatsIncomplete: true } : {}),
    ...(prs?.sampled ? { prStatsSampled: true } : {}),
    openIssuesCount: repository.issues.totalCount,
    // 9999 signals "no commits found" — treated as maximum staleness by computeHealthScore.
    daysSinceLastCommit: lastCommitDate ? daysSince(lastCommitDate) : 9999,
    // These signals are not collected yet. Keep them distinct from a real zero
    // so they are not presented or scored as measured values.
    contributorCount: null,
    documentationScore: null,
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
      v: 4,
      days,
      accountId: accountId || undefined,
      excludedOrgs:
        excludedOrgs.length > 0 ? excludedOrgs.join(",") : undefined,
    }
  );

  try {
    let hasPartialFailure = false;
    // Cache TTL of 10 minutes (600 seconds) — repo health signals (commit frequency,
    // PR merge rate, open issues) change slowly and each load costs one GraphQL
    // request per repo.
    const data = await withMetricsCache(
      {
        bypass,
        key,
        ttlSeconds: () => (hasPartialFailure ? 0 : 30 * 60),
      },
      async () => {
        // Step 1: identify the top 6 repos for the selected view from the
        // shared commit timeline.
        const topRepos = await fetchScopedTopRepos(accounts, days, {
          orgName,
          excludedOrgs,
        });

        // At most six repositories are ranked. Fetch them concurrently so the
        // bounded PR pages do not accumulate across every repository.
        const errors: unknown[] = [];
        const results = await Promise.all(
          topRepos.map(async (repo): Promise<RepoHealthScore | null> => {
            try {
              const signals = await fetchSignalsForRepo(
                repo.token,
                repo.name,
                days
              );
              return computeHealthScore(repo.name, signals);
            } catch (err) {
              // A failure for one repository should not hide the others.
              errors.push(err);
              return null;
            }
          })
        );
        const scores = results.filter(
          (score): score is RepoHealthScore => score !== null
        );
        if (topRepos.length > 0 && scores.length === 0) {
          // Every repository failed: surface the error instead of caching
          // an empty list for 30 minutes. Prefer the rate-limit error so
          // the client sees 429 (with its reset time) over a generic 502.
          throw (
            errors.find((err) => err instanceof GitHubRateLimitError) ??
            errors[0] ??
            new Error("GitHub API error")
          );
        }
        hasPartialFailure = errors.length > 0;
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
