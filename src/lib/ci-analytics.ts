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
  workflow_id?: number;
}

type WorkflowStats = { failures: number; total: number };
type IdentifiedWorkflowStats = WorkflowStats & { name: string };

// Workflow identities are needed only when combining fresh account results.
// A symbol keeps this data out of the serialized API and cache payloads.
const workflowStatsById = Symbol("workflowStatsById");

export interface CIAnalyticsResponse {
  successRate: number;
  averageDurationMinutes: number;
  /** Raw duration samples, retained when combining accounts. */
  durationSampleCount?: number;
  durationTotalMinutes?: number;
  flakiestWorkflow: string | null;
  totalRuns: number;
  reposChecked: number;
  failedRepos?: string[];
  workflowStats?: Record<string, WorkflowStats>;
  [workflowStatsById]?: Map<string, IdentifiedWorkflowStats>;
  isComplete?: boolean;
  failedAccountsCount?: number;
  partialReason?: string;
}

function selectFlakiestWorkflow(
  stats: Iterable<[string, WorkflowStats & { name?: string }]>
): string | null {
  const winner = Array.from(stats)
    .filter(([, value]) => value.failures > 0 && value.total > 0)
    .sort(
      ([keyA, a], [keyB, b]) =>
        b.failures / b.total - a.failures / a.total ||
        b.failures - a.failures ||
        (a.name ?? keyA).localeCompare(b.name ?? keyB)
    )[0];
  return winner ? (winner[1].name ?? winner[0]) : null;
}

function addWorkflowStats<T extends WorkflowStats>(
  workflows: Map<string, T>,
  key: string,
  stats: T
) {
  const previous = workflows.get(key);
  workflows.set(key, {
    ...stats,
    failures: (previous?.failures ?? 0) + stats.failures,
    total: (previous?.total ?? 0) + stats.total,
  });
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

  const successes =
    Math.round((a.successRate / 100) * a.totalRuns) +
    Math.round((b.successRate / 100) * b.totalRuns);

  const workflowStats = new Map(Object.entries(a.workflowStats ?? {}));
  for (const [name, stats] of Object.entries(b.workflowStats ?? {})) {
    addWorkflowStats(workflowStats, name, stats);
  }

  const aById = a[workflowStatsById];
  const bById = b[workflowStatsById];
  const hasLegacyStats =
    (!aById && Object.keys(a.workflowStats ?? {}).length > 0) ||
    (!bById && Object.keys(b.workflowStats ?? {}).length > 0);
  const byId = !hasLegacyStats && (aById || bById) ? new Map(aById) : undefined;
  if (byId && bById) {
    for (const [id, stats] of bById) {
      addWorkflowStats(byId, id, stats);
    }
  }

  const hasWorkflowStats =
    a.workflowStats !== undefined || b.workflowStats !== undefined;

  return {
    successRate:
      totalRuns === 0 ? 0 : Math.round((successes / totalRuns) * 100),
    averageDurationMinutes: Math.round(weightedDuration * 10) / 10,
    durationSampleCount,
    durationTotalMinutes,
    flakiestWorkflow: hasWorkflowStats
      ? selectFlakiestWorkflow(byId ?? workflowStats)
      : (a.flakiestWorkflow ?? b.flakiestWorkflow),
    totalRuns,
    reposChecked: a.reposChecked + b.reposChecked,
    failedRepos: [...(a.failedRepos ?? []), ...(b.failedRepos ?? [])],
    ...(hasWorkflowStats && {
      workflowStats: Object.fromEntries(workflowStats),
    }),
    ...(byId && { [workflowStatsById]: byId }),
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

        const repoName = repo.name.toLowerCase();
        return repoRuns.map((run) => ({ ...run, repoName }));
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

  const workflowStats = new Map<string, WorkflowStats>();
  const byId = new Map<string, IdentifiedWorkflowStats>();

  for (const run of runs) {
    const name = run.name ?? "Unnamed workflow";
    const workflowKey = run.workflow_id ?? `name:${name}`;
    const id = `${run.repoName}:${workflowKey}`;
    const stats = { failures: Number(run.conclusion !== "success"), total: 1 };
    addWorkflowStats(workflowStats, name, stats);
    addWorkflowStats(byId, id, { ...stats, name });
  }

  const flakiestWorkflow = selectFlakiestWorkflow(byId);

  const durations = runs
    .map(getRunDurationMinutes)
    .filter((duration): duration is number => duration !== null);

  const totalDuration = durations.reduce((sum, duration) => sum + duration, 0);

  return {
    successRate:
      runs.length === 0
        ? 0
        : Math.round((successfulRuns.length / runs.length) * 100),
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
    workflowStats: Object.fromEntries(workflowStats),
    [workflowStatsById]: byId,
    isComplete: failedRepos.length === 0,
  };
}
