import { githubRequest } from "@/lib/github-request";
import { GITHUB_API } from "@/lib/github";
import { GitHubAuthError } from "@/lib/github-fetch";
import {
  GitHubRateLimitError,
  throwIfGitHubRateLimited,
} from "@/lib/github-rate-limit";
import {
  collectAuthorCommits,
  requireUnthrottled,
  scopeCommits,
} from "@/lib/github-search";

interface TopRepo {
  name: string;
  commits: number;
}

interface WorkflowRun {
  conclusion: string | null;
  run_started_at: string | null;
  name: string | null;
  updated_at: string;
}

export interface CIAnalyticsResponse {
  successRate: number;
  /** Raw successes for merging accounts without rounding each rate first. */
  successCount?: number;
  averageDurationMinutes: number;
  /** Raw duration samples, retained when combining accounts. */
  durationSampleCount?: number;
  durationTotalMinutes?: number;
  flakiestWorkflow: string | null;
  totalRuns: number;
  reposChecked: number;
  failedRepos?: string[];
  workflowStats?: Record<string, { failures: number; total: number }>;
  isComplete?: boolean;
  failedAccountsCount?: number;
  partialReason?: string;
}

function selectFlakiestWorkflow(
  stats: Record<string, { failures: number; total: number }>
): string | null {
  return (
    Object.entries(stats)
      .filter(([, value]) => value.failures > 0 && value.total > 0)
      .sort(
        ([nameA, a], [nameB, b]) =>
          b.failures / b.total - a.failures / a.total ||
          b.failures - a.failures ||
          nameA.localeCompare(nameB)
      )[0]?.[0] ?? null
  );
}

// Conclusions that say whether CI passed. Skipped, cancelled, neutral, stale
// and action_required runs never reached a result, so they are not counted.
const RESULT_CONCLUSIONS = new Set([
  "success",
  "failure",
  "timed_out",
  "startup_failure",
]);

const MAX_WORKFLOW_RUN_PAGES = 3;

function toIsoDate(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

export function getRunDurationMinutes(run: WorkflowRun): number | null {
  if (!run.run_started_at) return null;

  const startedAt = Date.parse(run.run_started_at);
  const completedAt = Date.parse(run.updated_at);

  return Number.isFinite(startedAt) &&
    Number.isFinite(completedAt) &&
    completedAt >= startedAt
    ? (completedAt - startedAt) / 60000
    : null;
}

function getNextPageUrl(linkHeader: string | null): string | null {
  const nextLink = linkHeader
    ?.split(",")
    .map((link) => link.trim())
    .find((link) => /;\s*rel="next"/.test(link));

  return nextLink?.match(/<([^>]+)>/)?.[1] ?? null;
}

function successRate(successes: number, total: number): number {
  return total === 0 ? 0 : Math.round((successes * 100) / total);
}

function successfulRunCount(value: CIAnalyticsResponse): number {
  // Older summaries only have a rounded percentage.
  return (
    value.successCount ??
    Math.round((value.successRate / 100) * value.totalRuns)
  );
}

export function mergeCIAnalytics(
  a: CIAnalyticsResponse,
  b: CIAnalyticsResponse
): CIAnalyticsResponse {
  const totalRuns = a.totalRuns + b.totalRuns;

  // Older cached responses and callers may not have sample metadata.
  // Preserve their previous weighting while new responses use valid samples.
  const sampleCount = (value: CIAnalyticsResponse) =>
    value.durationSampleCount ?? value.totalRuns;
  const durationTotal = (value: CIAnalyticsResponse) =>
    value.durationTotalMinutes ??
    value.averageDurationMinutes * sampleCount(value);
  const durationSampleCount = sampleCount(a) + sampleCount(b);
  const durationTotalMinutes = durationTotal(a) + durationTotal(b);
  const weightedDuration =
    durationSampleCount === 0 ? 0 : durationTotalMinutes / durationSampleCount;

  const successCount = successfulRunCount(a) + successfulRunCount(b);

  const workflowStats = { ...(a.workflowStats ?? {}) };

  for (const [name, stats] of Object.entries(b.workflowStats ?? {})) {
    const existing = workflowStats[name] ?? { failures: 0, total: 0 };

    workflowStats[name] = {
      failures: existing.failures + stats.failures,
      total: existing.total + stats.total,
    };
  }

  const hasWorkflowStats =
    a.workflowStats !== undefined || b.workflowStats !== undefined;

  return {
    successCount,
    successRate: successRate(successCount, totalRuns),
    averageDurationMinutes: Math.round(weightedDuration * 10) / 10,
    durationSampleCount,
    durationTotalMinutes,
    flakiestWorkflow: hasWorkflowStats
      ? selectFlakiestWorkflow(workflowStats)
      : (a.flakiestWorkflow ?? b.flakiestWorkflow),
    totalRuns,
    reposChecked: a.reposChecked + b.reposChecked,
    failedRepos: [...(a.failedRepos ?? []), ...(b.failedRepos ?? [])],
    ...(hasWorkflowStats && { workflowStats }),
  };
}

export async function fetchCIAnalyticsForAccount(
  token: string,
  githubLogin: string,
  orgName?: string | null
): Promise<CIAnalyticsResponse> {
  const data = requireUnthrottled(
    await collectAuthorCommits<{
      commit: { author: { date: string } };
      repository: { full_name: string };
    }>(githubLogin, toIsoDate(30), token)
  );

  const items = orgName
    ? scopeCommits(data.items, { org: orgName })
    : data.items;

  const repoMap = new Map<string, number>();

  for (const item of items) {
    const n = item.repository.full_name;
    repoMap.set(n, (repoMap.get(n) ?? 0) + 1);
  }

  const repos = Array.from(repoMap.entries())
    .map(([name, commits]) => ({ name, commits }))
    .sort((a, b) => b.commits - a.commits)
    .slice(0, 3);

  const failedRepos: string[] = [];

  const runsByRepo = await Promise.all(
    repos.map(async (repo) => {
      try {
        let nextUrl: string | null =
          `${GITHUB_API}/repos/${repo.name}/actions/runs?per_page=100&created=>=${toIsoDate(30)}`;

        const repoRuns: WorkflowRun[] = [];
        let pagesFetched = 0;

        while (nextUrl && pagesFetched < MAX_WORKFLOW_RUN_PAGES) {
          pagesFetched++;

          const res = await githubRequest(nextUrl, {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/vnd.github+json",
            },
            cache: "no-store",
          });

          if (res.status === 401) {
            throw new GitHubAuthError();
          }

          if (res.status === 429) {
            if (res.headers) throwIfGitHubRateLimited(res);
            throw new GitHubRateLimitError(null);
          }

          if (res.status === 403 && res.headers) {
            throwIfGitHubRateLimited(res);
          }

          if (res.status === 404 || res.status === 403) return [];

          if (!res.ok) throw new Error("API error");

          const d = await res.json();

          repoRuns.push(...(d.workflow_runs ?? []));

          nextUrl = getNextPageUrl(res.headers?.get("Link") ?? null);
        }

        return repoRuns;
      } catch (err) {
        if (
          err instanceof GitHubRateLimitError ||
          err instanceof GitHubAuthError
        ) {
          throw err;
        }

        console.error(`Failed to fetch signals for repo ${repo.name}:`, err);
        failedRepos.push(repo.name);

        return [];
      }
    })
  );

  const runs = runsByRepo
    .flat()
    .filter((r: WorkflowRun) => RESULT_CONCLUSIONS.has(r.conclusion ?? ""));

  const successfulRuns = runs.filter(
    (r: WorkflowRun) => r.conclusion === "success"
  );

  const workflowStats = new Map<string, { failures: number; total: number }>();

  for (const run of runs) {
    const name = run.name ?? "Unnamed workflow";
    const stats = workflowStats.get(name) ?? { failures: 0, total: 0 };

    stats.total += 1;

    if (run.conclusion !== "success") stats.failures += 1;

    workflowStats.set(name, stats);
  }

  const workflowStatsRecord = Object.fromEntries(workflowStats);
  const flakiestWorkflow = selectFlakiestWorkflow(workflowStatsRecord);

  const durations = runs
    .map(getRunDurationMinutes)
    .filter((duration): duration is number => duration !== null);

  const totalDuration = durations.reduce((sum, duration) => sum + duration, 0);

  return {
    successCount: successfulRuns.length,
    successRate: successRate(successfulRuns.length, runs.length),
    averageDurationMinutes:
      runs.length === 0
        ? 0
        : durations.length === 0
          ? 0
          : Math.round((totalDuration / durations.length) * 10) / 10,
    durationSampleCount: durations.length,
    durationTotalMinutes: totalDuration,
    flakiestWorkflow,
    totalRuns: runs.length,
    reposChecked: repos.length,
    failedRepos,
    workflowStats: workflowStatsRecord,
    isComplete: failedRepos.length === 0,
  };
}
