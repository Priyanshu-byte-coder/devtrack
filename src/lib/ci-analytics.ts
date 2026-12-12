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
  created_at: string;
  name: string | null;
  updated_at: string;
}
export interface CIAnalyticsResponse {
  successRate: number;
  averageDurationMinutes: number;
  flakiestWorkflow: string | null;
  totalRuns: number;
  reposChecked: number;
  failedRepos?: string[];
  isComplete?: boolean;
  failedAccountsCount?: number;
  partialReason?: string;
}

// Conclusions that say whether CI passed. Skipped, cancelled, neutral, stale
// and action_required runs never reached a result, so they are not counted.
const RESULT_CONCLUSIONS = new Set([
  "success",
  "failure",
  "timed_out",
  "startup_failure",
]);

function toIsoDate(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}
function getRunDurationMinutes(run: WorkflowRun): number {
  const c = new Date(run.created_at).getTime(),
    u = new Date(run.updated_at).getTime();
  return isNaN(c) || isNaN(u) || u < c ? 0 : (u - c) / 60000;
}

export function mergeCIAnalytics(
  a: CIAnalyticsResponse,
  b: CIAnalyticsResponse
): CIAnalyticsResponse {
  const totalRuns = a.totalRuns + b.totalRuns;
  const weightedDuration =
    totalRuns === 0
      ? 0
      : (a.averageDurationMinutes * a.totalRuns +
          b.averageDurationMinutes * b.totalRuns) /
        totalRuns;
  const successes =
    Math.round((a.successRate / 100) * a.totalRuns) +
    Math.round((b.successRate / 100) * b.totalRuns);
  return {
    successRate:
      totalRuns === 0 ? 0 : Math.round((successes / totalRuns) * 100),
    averageDurationMinutes: Math.round(weightedDuration * 10) / 10,
    flakiestWorkflow: a.flakiestWorkflow ?? b.flakiestWorkflow,
    totalRuns,
    reposChecked: a.reposChecked + b.reposChecked,
    failedRepos: [...(a.failedRepos ?? []), ...(b.failedRepos ?? [])],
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
        const res = await githubRequest(
          `${GITHUB_API}/repos/${repo.name}/actions/runs?per_page=100&created=>=${toIsoDate(30)}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/vnd.github+json",
            },
            cache: "no-store",
          }
        );
        if (res.status === 401) throw new GitHubAuthError();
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
        return d.workflow_runs ?? [];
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

  const flakiestWorkflow =
    Array.from(workflowStats.entries())
      .filter(([, s]) => s.failures > 0)
      .sort(
        (a, b) =>
          b[1].failures / b[1].total - a[1].failures / a[1].total ||
          b[1].failures - a[1].failures
      )[0]?.[0] ?? null;
  const totalDuration = runs.reduce(
    (sum: number, run: any) => sum + getRunDurationMinutes(run),
    0
  );

  return {
    successRate:
      runs.length === 0
        ? 0
        : Math.round((successfulRuns.length / runs.length) * 100),
    averageDurationMinutes:
      runs.length === 0
        ? 0
        : Math.round((totalDuration / runs.length) * 10) / 10,
    flakiestWorkflow,
    totalRuns: runs.length,
    reposChecked: repos.length,
    failedRepos,
    isComplete: failedRepos.length === 0,
  };
}
