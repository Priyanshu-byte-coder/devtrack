import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import {
  collectAuthorCommits,
  requireUnthrottled,
  scopeCommits,
} from "@/lib/github-search";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { GITHUB_API } from "@/lib/github";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { supabaseAdmin, isSupabaseAdminAvailable } from "@/lib/supabase";
import {
  authorWeeks,
  buildDiffTrendWeeks,
  type ContributorStats,
  DIFF_TREND_PARTIAL_TTL_SECONDS,
  diffTrendWeekStarts,
  type DiffTrendResponse,
  lacksLineCounts,
  topCommitRepos,
} from "@/lib/diff-trend";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { getAllAccounts } from "@/lib/github-accounts";
import { resolveGitHubAccountCredentials } from "@/lib/resolve-metrics-account";
import { resolveAppUser } from "@/lib/resolve-user";

export const dynamic = "force-dynamic";

/** GitHub answers 202 while it computes a repository's statistics. */
class StatsComputingError extends Error {
  constructor(readonly pending: string[]) {
    super("GitHub is computing contributor statistics");
  }
}

type RepoCommit = {
  repository: { full_name: string };
  commit: { author: { date: string } };
};

/** The repository's per-author weekly stats, null when none to give, or 'computing' when 202. */
async function fetchContributorStats(
  token: string,
  repo: string
): Promise<ContributorStats[] | "computing" | null> {
  const [owner, name] = repo.split("/");
  const res = await githubRequest(
    `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/stats/contributors`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      },
      cache: "no-store",
    }
  );
  if (res.status === 202) return "computing";
  if (res.status === 401) throw new GitHubAuthError();
  // 204: empty repository. 403/404: access lost since the commits were made.
  if (!res.ok || res.status === 204) return null;
  const data: unknown = await res.json();
  return Array.isArray(data) ? (data as ContributorStats[]) : null;
}

async function fetchDiffTrend(
  token: string,
  githubLogin: string,
  cacheContext: {
    bypass: boolean;
    userId: string;
    accountId?: string;
  },
  excludedOrgs: string[],
  orgName?: string | null
): Promise<DiffTrendResponse> {
  const key = metricsCacheKey(cacheContext.userId, "diff-trend", {
    githubLogin,
    accountId: cacheContext.accountId,
    orgName: orgName?.toLowerCase(),
    excludedOrgs: excludedOrgs.length > 0 ? excludedOrgs.join(",") : undefined,
  });

  // A StatsComputingError escapes the loader when all candidate repos are computing stats.
  // When only some repos are computing, a shorter TTL is used so the next load picks up the finished numbers.
  return withMetricsCache(
    {
      bypass: cacheContext.bypass,
      key,
      ttlSeconds: (data: DiffTrendResponse) =>
        data.pending?.length
          ? DIFF_TREND_PARTIAL_TTL_SECONDS
          : METRICS_CACHE_TTL_SECONDS["diff-trend"],
    },
    async () => {
      const weekStarts = diffTrendWeekStarts(new Date());
      const since = new Date(weekStarts[0] * 1000).toISOString().slice(0, 10);

      // Ranking repos reads the shared commit timeline, so it costs no searches.
      const search = requireUnthrottled(
        await collectAuthorCommits<RepoCommit>(githubLogin, since, token, {
          fresh: cacheContext.bypass,
        })
      );
      const candidates = topCommitRepos(
        scopeCommits(search.items, { excludedOrgs, org: orgName })
      );

      const stats = await Promise.all(
        candidates.map((repo) => fetchContributorStats(token, repo))
      );

      const pending: string[] = [];
      const unavailable: string[] = [];
      const repos: string[] = [];
      const repoWeeks: Array<ContributorStats["weeks"]> = [];

      candidates.forEach((repo, i) => {
        const repoStat = stats[i];
        if (repoStat === "computing") {
          pending.push(repo);
          return;
        }
        const weeks = repoStat && authorWeeks(repoStat, githubLogin);
        if (!weeks || lacksLineCounts(weeks, weekStarts)) {
          unavailable.push(repo);
          return;
        }
        repos.push(repo);
        repoWeeks.push(weeks);
      });

      if (candidates.length > 0 && pending.length === candidates.length) {
        throw new StatsComputingError(pending);
      }

      return {
        weeks: buildDiffTrendWeeks(weekStarts, repoWeeks),
        repos,
        ...(pending.length > 0 ? { pending } : {}),
        ...(unavailable.length > 0 ? { unavailable } : {}),
      };
    }
  );
}

async function loadExcludedOrgs(githubId: string): Promise<string[]> {
  if (!isSupabaseAdminAvailable) return [];
  try {
    const { data } = await supabaseAdmin
      .from("users")
      .select("organizations_config")
      .eq("github_id", githubId)
      .single();
    const config = (data?.organizations_config || {}) as Record<
      string,
      boolean
    >;
    return Object.entries(config)
      .filter(([, enabled]) => enabled === false)
      .map(([org]) => org);
  } catch {
    return [];
  }
}

/** Merge account-specific statistics by their UTC week. */
function mergeDiffTrends(
  results: DiffTrendResponse[],
  computing: string[]
): DiffTrendResponse {
  const weeks = new Map<string, { additions: number; deletions: number }>();
  const repos = new Set<string>();
  const pending = new Set(computing);
  const unavailable = new Set<string>();

  for (const result of results) {
    for (const week of result.weeks) {
      const total = weeks.get(week.weekStart) ?? {
        additions: 0,
        deletions: 0,
      };

      total.additions += week.additions;
      total.deletions += week.deletions;

      weeks.set(week.weekStart, total);
    }

    for (const repo of result.repos) {
      repos.add(repo);
    }

    for (const repo of result.pending ?? []) {
      pending.add(repo);
    }
    for (const repo of result.unavailable ?? []) {
      unavailable.add(repo);
    }
  }

  return {
    weeks: [...weeks.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([weekStart, totals]) => ({
        weekStart,
        ...totals,
      })),
    repos: [...repos],
    ...(pending.size > 0 ? { pending: [...pending] } : {}),
    ...(unavailable.size > 0 ? { unavailable: [...unavailable] } : {}),
  };
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.error === "TokenRevoked") {
    return githubAuthErrorResponse();
  }

  const parsed = parseAccountParam(req.nextUrl.searchParams.get("accountId"));

  if (!parsed) {
    return invalidAccountParamResponse();
  }

  const bypass = isMetricsCacheBypassed(req);

  const excludedOrgs = session.githubId
    ? await loadExcludedOrgs(session.githubId)
    : [];

  try {
    // Preserve the original behavior when no account is selected.
    if (!parsed.isCombined && !parsed.accountId) {
      const result = await fetchDiffTrend(
        session.accessToken,
        session.githubLogin,
        {
          bypass,
          userId: session.githubId ?? session.githubLogin,
        },
        excludedOrgs
      );

      return Response.json(result);
    }

    if (!session.githubId) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const primary = {
      token: session.accessToken,
      githubLogin: session.githubLogin,
      githubId: session.githubId,
    };

    // Explicit selection of the primary account,
    // including its organization-scoped views.
    if (!parsed.isCombined && parsed.accountId === primary.githubId) {
      const result = await fetchDiffTrend(
        primary.token,
        primary.githubLogin,
        {
          bypass,
          userId: primary.githubId,
        },
        excludedOrgs,
        parsed.orgName
      );

      return Response.json(result);
    }

    // Resolve the authenticated application user before accessing linked accounts.
    const userRow = await resolveAppUser(primary.githubId, primary.githubLogin);

    if (!userRow) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Combined view: merge the trends from all authorized accounts.
    if (parsed.isCombined) {
      const accounts = await getAllAccounts(primary, userRow.id);

      const settled = await Promise.allSettled(
        accounts.map((account) =>
          fetchDiffTrend(
            account.token,
            account.githubLogin,
            {
              bypass,
              userId: primary.githubId,
              accountId:
                account.githubId === primary.githubId
                  ? undefined
                  : account.githubId,
            },
            excludedOrgs
          )
        )
      );

      const fulfilled = settled
        .filter(
          (r): r is PromiseFulfilledResult<DiffTrendResponse> =>
            r.status === "fulfilled"
        )
        .map((r) => r.value);

      if (fulfilled.length === 0) {
        const rejected = settled.find(
          (r): r is PromiseRejectedResult => r.status === "rejected"
        );
        throw rejected?.reason ?? new Error("GitHub API error");
      }

      // Fully pending accounts reject to keep the computing response out of the cache.
      const computing = settled.flatMap((result) =>
        result.status === "rejected" &&
        result.reason instanceof StatsComputingError
          ? result.reason.pending
          : []
      );
      return Response.json(mergeDiffTrends(fulfilled, computing));
    }

    // Resolve credentials for the selected linked account.
    const resolved = await resolveGitHubAccountCredentials(
      userRow.id,
      parsed.accountId!,
      primary
    );

    if (!resolved) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }

    const result = await fetchDiffTrend(
      resolved.token,
      resolved.githubLogin,
      {
        bypass,
        userId: primary.githubId,
        accountId: resolved.githubId,
      },
      excludedOrgs,
      parsed.orgName
    );

    return Response.json(result);
  } catch (e) {
    if (e instanceof StatsComputingError) {
      return Response.json({ computing: true }, { status: 202 });
    }
    const githubLimit = githubRateLimitResponse(e);
    if (githubLimit) return githubLimit;
    if (e instanceof GitHubAuthError) return githubAuthErrorResponse();
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
