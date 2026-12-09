import "server-only";
import { githubRequest } from "@/lib/github-request";
import { throwIfGitHubRateLimited } from "@/lib/github-rate-limit";
import { GitHubAuthError } from "@/lib/github-fetch";
import { GOAL_SYNC_UNITS, goalSearchRequest } from "@/lib/goals-sync-utils";
import type { Opportunity, QuestSignals, QuestUnit } from "./types";

const BASELINE_DAYS = 28;
/** Items sampled per backlog search to find the repo holding most of them. */
const SAMPLE_SIZE = 50;

/**
 * Backlog searches. `is:public` keeps private repository names out of the
 * prompt and off the card; private work still counts toward the baseline,
 * as a number only. Own and open-source PRs are split by `user:`, so one PR
 * never backs two quests.
 */
export function backlogQueries(login: string) {
  return {
    reviewsWaiting: `is:pr is:open review-requested:${login} is:public`,
    assignedOpen: `is:issue is:open assignee:${login} is:public`,
    ownOpenPRs: `is:pr is:open author:${login} user:${login} is:public`,
    ossOpenPRs: `is:pr is:open author:${login} -user:${login} is:public`,
  } as const;
}

interface SearchPage {
  total_count?: number;
  incomplete_results?: boolean;
  items?: Array<{ repository_url?: string }>;
}

async function search(
  endpoint: "commits" | "issues",
  q: string,
  perPage: number,
  token: string,
  signal: AbortSignal
): Promise<SearchPage & { total_count: number }> {
  const params = new URLSearchParams({ q, per_page: String(perPage) });
  const response = await githubRequest(
    `https://api.github.com/search/${endpoint}?${params}`,
    { headers: { Authorization: `Bearer ${token}` }, signal }
  );
  if (response.status === 401) throw new GitHubAuthError();
  if (!response.ok) {
    throwIfGitHubRateLimited(response);
    throw new Error(`GitHub search failed (${response.status})`);
  }
  const page = (await response.json()) as SearchPage;
  // Same rule as goal sync: a partial count must never become a target.
  if (
    page.incomplete_results ||
    !Number.isSafeInteger(page.total_count) ||
    page.total_count! < 0
  ) {
    throw new Error("GitHub returned incomplete search results");
  }
  return page as SearchPage & { total_count: number };
}

const REPO_URL = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)$/;

export function summariseBacklog(
  page: SearchPage & { total_count: number }
): Opportunity {
  const perRepo = new Map<string, number>();
  for (const item of page.items ?? []) {
    const match = REPO_URL.exec(item.repository_url ?? "");
    if (match) perRepo.set(match[1], (perRepo.get(match[1]) ?? 0) + 1);
  }
  let topRepo: string | null = null;
  let topRepoCount = 0;
  for (const [repo, count] of perRepo) {
    if (count > topRepoCount) {
      topRepo = repo;
      topRepoCount = count;
    }
  }
  return { count: page.total_count, topRepo, topRepoCount };
}

/**
 * Ten searches on the player's own token: six baseline counts (the last 28
 * days, same queries goal sync uses) and four public backlog samples.
 * Run one at a time to stay well inside the 30/min search limit.
 */
export async function fetchQuestSignals(
  login: string,
  token: string,
  now = new Date()
): Promise<QuestSignals> {
  const signal = AbortSignal.timeout(20_000);
  const since = new Date(now.getTime() - BASELINE_DAYS * 86_400_000);
  const range = `${since.toISOString()}..${now.toISOString()}`;

  const baseline = {} as Record<QuestUnit, number>;
  for (const unit of GOAL_SYNC_UNITS) {
    const { endpoint, q } = goalSearchRequest(unit, login, range);
    baseline[unit] = (await search(endpoint, q, 1, token, signal)).total_count;
  }

  const queries = backlogQueries(login);
  const backlog = {} as Record<keyof typeof queries, Opportunity>;
  for (const key of Object.keys(queries) as Array<keyof typeof queries>) {
    backlog[key] = summariseBacklog(
      await search("issues", queries[key], SAMPLE_SIZE, token, signal)
    );
  }

  return { baseline, ...backlog };
}
