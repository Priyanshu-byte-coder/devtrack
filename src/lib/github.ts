import { githubRequest } from "@/lib/github-request";
import {
  GitHubRateLimitError,
  throwIfGitHubRateLimited,
} from "@/lib/github-rate-limit";

// Re-export the canonical GitHubAuthError class from github-fetch so all
// callers share the same class reference and instanceof checks work correctly.
import { GitHubAuthError } from "@/lib/github-fetch";
export { GitHubAuthError };

export const GITHUB_API = "https://api.github.com";

/**
 * Fetch wrapper with AbortController-based timeout for GitHub API calls.
 * Prevents hanging requests under slow/stalled network conditions.
 */
async function githubFetch(
  url: string,
  options: RequestInit = {},
  timeoutMs = 30_000
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await githubRequest(url, {
      ...options,
      signal: controller.signal,
    });
    return res;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Fetches recent events for a GitHub user, including events from private
 * repositories when `token` belongs to that user.
 *
 * GitHub has no `/user/events` route; the documented endpoint for "events for
 * the authenticated user" is `/users/{username}/events`, which returns
 * private events only when the token owner and `username` match.
 *
 * @param token - The user's GitHub OAuth token.
 * @param githubLogin - The login of the account that owns `token`.
 * @returns A promise that resolves to an array of GitHub events.
 */
export async function fetchUserEvents(
  token: string,
  githubLogin: string
): Promise<GitHubEvent[]> {
  const url = `${GITHUB_API}/users/${encodeURIComponent(githubLogin)}/events?per_page=100`;
  const res = await githubFetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
    },
  });
  if (!res.ok) {
    if (res.status === 401) throw new GitHubAuthError();
    throwIfGitHubRateLimited(res);
    throw new Error(`GitHub API error: ${res.status}`);
  }
  return res.json();
}

interface FetchUserReposOptions {
  perPage?: number;
  maxPages?: number;
}

/**
 * Fetches all repositories (public, private, and internal) for the authenticated user.
 * @param token - The user's GitHub personal access token.
 * @param options - Pagination options like perPage and maxPages.
 * @returns A promise that resolves to an array of GitHub repositories.
 */
export async function fetchUserRepos(
  token: string,
  options: FetchUserReposOptions = {}
): Promise<GitHubRepo[]> {
  const perPage = options.perPage ?? 100;
  const maxPages = options.maxPages ?? 10;
  const repos: GitHubRepo[] = [];

  for (let page = 1; page <= maxPages; page++) {
    const res = await githubFetch(
      `${GITHUB_API}/user/repos?visibility=all&sort=pushed&direction=desc&per_page=${perPage}&page=${page}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
        },
      }
    );

    if (!res.ok) {
      if (res.status === 401) throw new GitHubAuthError();
      throwIfGitHubRateLimited(res);
      throw new Error(`GitHub API error: ${res.status}`);
    }

    const pageRepos = (await res.json()) as GitHubRepo[];
    repos.push(...pageRepos);

    if (pageRepos.length < perPage) {
      break;
    }
  }

  return repos;
}

export interface GitHubEvent {
  id: string;
  type: string;
  created_at: string;
  repo: { name: string };
}

export interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  private: boolean;
  visibility?: "public" | "private" | "internal";
  open_issues_count: number;
  stargazers_count: number;
  pushed_at: string | null;
  updated_at: string;
  created_at: string;
  language: string | null;
  archived?: boolean;
}

export interface GitHubCommitSearchItem {
  sha: string;
  commit: {
    author: { date: string };
    message: string;
  };
  repository: { full_name: string };
  html_url: string;
}

export interface CommitItem {
  sha: string;
  message: string;
  date: string;
  repo: string;
  url: string;
}

export interface GitHubIssueItem {
  state: string;
  created_at: string;
  closed_at: string | null;
  repository_url: string;
}

export interface IssuesMetrics {
  opened: number;
  closed: number;
  currentlyOpen: number;
  avgCloseTimeDays: number;
  trend: number;
  /** False when the month comparison could not be calculated. */
  trendAvailable?: boolean;
  mostActiveRepo: string | null;
  /** Present when GitHub Search could not return every matching issue. */
  complete?: boolean;
  partialReason?: string;
}

export interface IssuesMetricsDetails {
  metrics: IssuesMetrics;
  totalCloseTimeMs: number;
  closedSampleCount: number;
  repoCounts: Record<string, number>;
}

function computeAvgCloseTimeDays(
  totalCloseTimeMs: number,
  closedSampleCount: number
): number {
  return closedSampleCount > 0
    ? Math.round(totalCloseTimeMs / closedSampleCount / 86400000)
    : 0;
}

function pickMostActiveRepo(repoCounts: Record<string, number>): string | null {
  const entries = Object.entries(repoCounts).filter(
    ([repo, count]) => repo.length > 0 && count > 0
  );
  if (entries.length === 0) return null;
  return entries.sort((a, b) => b[1] - a[1])[0][0];
}

/**
 * Combines per-account issue details into a single aggregated metrics summary.
 * Uses raw close durations, sampled close counts, and per-repo issue counts so
 * 3+ accounts aggregate without pairwise rounding drift or repo ranking loss.
 */
export function combineIssuesMetrics(
  detailsList: IssuesMetricsDetails[]
): IssuesMetrics | null {
  if (detailsList.length === 0) return null;

  let opened = 0;
  let closed = 0;
  let currentlyOpen = 0;
  let trend = 0;
  let totalCloseTimeMs = 0;
  let closedSampleCount = 0;
  const partialReasons = new Set<string>();
  let trendAvailable = true;
  const combinedRepoCounts: Record<string, number> = {};

  for (const item of detailsList) {
    opened += item.metrics.opened;
    closed += item.metrics.closed;
    currentlyOpen += item.metrics.currentlyOpen;
    trend += item.metrics.trend;
    if (item.metrics.trendAvailable === false) trendAvailable = false;
    if (item.metrics.complete === false) {
      partialReasons.add(
        item.metrics.partialReason ?? "Some issue results are incomplete"
      );
    }
    totalCloseTimeMs += item.totalCloseTimeMs;
    closedSampleCount += item.closedSampleCount;

    for (const [repo, count] of Object.entries(item.repoCounts)) {
      if (!repo || count <= 0) continue;
      combinedRepoCounts[repo] = (combinedRepoCounts[repo] ?? 0) + count;
    }
  }

  return {
    opened,
    closed,
    currentlyOpen,
    avgCloseTimeDays: computeAvgCloseTimeDays(
      totalCloseTimeMs,
      closedSampleCount
    ),
    trend: trendAvailable ? trend : 0,
    ...(!trendAvailable ? { trendAvailable: false } : {}),
    mostActiveRepo: pickMostActiveRepo(combinedRepoCounts),
    ...(partialReasons.size > 0
      ? {
          complete: false,
          partialReason: [...partialReasons].join("; "),
        }
      : {}),
  };
}

/**
 * Fetches issue metrics along with raw close duration, sampled close count,
 * and per-repo issue counts needed for multi-account aggregation.
 */
export async function fetchIssuesMetricsDetails(
  token: string,
  githubLogin?: string,
  orgName?: string | null,
  excludedOrgs: string[] = []
): Promise<IssuesMetricsDetails> {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
  };

  const now = new Date();
  // Both windows are serialized as UTC for the GitHub search, so they are
  // built in UTC too. Boundaries built from local-time components drift by
  // the host's offset on any host that is not on UTC, which leaves the two
  // windows overlapping or a day apart.
  const thisMonthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );
  const lastMonthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)
  );
  // This month is only partly over, so last month is counted up to the same
  // day and time, or its last second when it's shorter.
  const lastMonthSoFar = new Date(
    Math.min(
      new Date(now).setUTCMonth(now.getUTCMonth() - 1),
      thisMonthStart.getTime() - 1000
    )
  );
  const since30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const authorQ = githubLogin ? githubLogin : "@me";
  let q = `type:issue+author:${authorQ}`;
  if (orgName) {
    q += `+org:${orgName}`;
  } else if (excludedOrgs.length > 0) {
    q += excludedOrgs.map((org) => `+-org:${org}`).join("");
  }

  const searchRes = await githubFetch(
    `https://api.github.com/search/issues?q=${q}+created:>=${since30d.toISOString().slice(0, 10)}&per_page=100`,
    { headers, cache: "no-store" }
  );

  if (!searchRes.ok) {
    if (searchRes.status === 401) throw new GitHubAuthError();
    throwIfGitHubRateLimited(searchRes);
    throw new Error(`GitHub API error: ${searchRes.status}`);
  }

  const searchData = (await searchRes.json()) as {
    items: GitHubIssueItem[];
    total_count: number;
    incomplete_results?: boolean;
  };
  if (
    !Array.isArray(searchData.items) ||
    !Number.isFinite(searchData.total_count)
  ) {
    throw new Error("Invalid GitHub issue search response");
  }
  const { items, total_count: opened } = searchData;
  const partialReason =
    searchData.incomplete_results === true
      ? "GitHub Search reported incomplete issue results"
      : items.length < opened
        ? "Issue metrics use only the first 100 GitHub Search results"
        : undefined;

  const closedItems = items.filter((i) => i.state === "closed" && i.closed_at);
  const closed = closedItems.length;
  const currentlyOpen = items.filter((i) => i.state === "open").length;

  const totalCloseTimeMs = closedItems.reduce((sum, i) => {
    return (
      sum +
      (new Date(i.closed_at!).getTime() - new Date(i.created_at).getTime())
    );
  }, 0);
  const closedSampleCount = closedItems.length;
  const avgCloseTimeDays = computeAvgCloseTimeDays(
    totalCloseTimeMs,
    closedSampleCount
  );

  async function comparisonCount(url: string): Promise<number | null> {
    try {
      const response = await githubFetch(url, { headers, cache: "no-store" });
      if (!response.ok) {
        if (response.status === 401) throw new GitHubAuthError();
        throwIfGitHubRateLimited(response);
        return null;
      }
      const data = (await response.json()) as {
        total_count?: number;
        incomplete_results?: boolean;
      };
      if (
        data.incomplete_results === true ||
        typeof data.total_count !== "number" ||
        !Number.isSafeInteger(data.total_count) ||
        data.total_count < 0
      ) return null;
      return data.total_count;
    } catch (error) {
      if (error instanceof GitHubAuthError || error instanceof GitHubRateLimitError)
        throw error;
      return null;
    }
  }

  const thisMonthCount = await comparisonCount(
    `https://api.github.com/search/issues?q=${q}+created:>=${thisMonthStart.toISOString().slice(0, 10)}&per_page=1`
  );
  const lastMonthCount = await comparisonCount(
    `https://api.github.com/search/issues?q=${q}+created:${lastMonthStart.toISOString().slice(0, 10)}..${lastMonthSoFar.toISOString().slice(0, 19)}Z&per_page=1`
  );
  const trendAvailable = thisMonthCount !== null && lastMonthCount !== null;
  const reasons = [
    partialReason,
    ...(!trendAvailable ? ["Month comparison unavailable"] : []),
  ].filter(Boolean);

  const repoCounts: Record<string, number> = {};

  for (const item of items) {
    const repo = /\/repos\/([^/]+\/[^/]+)$/.exec(item.repository_url)?.[1];
    if (!repo) continue;
    repoCounts[repo] = (repoCounts[repo] ?? 0) + 1;
  }

  const mostActiveRepo = pickMostActiveRepo(repoCounts);

  return {
    metrics: {
      opened,
      closed,
      currentlyOpen,
      avgCloseTimeDays,
      trend: trendAvailable ? thisMonthCount - lastMonthCount : 0,
      ...(!trendAvailable ? { trendAvailable: false } : {}),
      mostActiveRepo,
      ...(reasons.length ? { complete: false, partialReason: reasons.join("; ") } : {}),
    },
    totalCloseTimeMs,
    closedSampleCount,
    repoCounts,
  };
}

/**
 * Fetches issue metrics (opened, closed, etc.) for a user or organization over the last 30 days.
 * @param token - A GitHub personal access token.
 * @param githubLogin - The GitHub username to search for (defaults to "@me").
 * @param orgName - Optional organization name to filter issues.
 * @param excludedOrgs - Array of organizations to exclude from the search.
 * @returns A promise that resolves to calculated issue metrics.
 */
export async function fetchIssuesMetrics(
  token: string,
  githubLogin?: string,
  orgName?: string | null,
  excludedOrgs: string[] = []
): Promise<IssuesMetrics> {
  const { metrics } = await fetchIssuesMetricsDetails(
    token,
    githubLogin,
    orgName,
    excludedOrgs
  );
  return metrics;
}
