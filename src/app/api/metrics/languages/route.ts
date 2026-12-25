import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import {
  languageSharesByCommits,
  type RepoLanguages,
} from "@/lib/language-shares";
import {
  collectAuthorCommits,
  requireUnthrottled,
  scopeCommits,
} from "@/lib/github-search";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  isMetricsCacheBypassed,
  metricsCacheKey,
  withMetricsCache,
  METRICS_CACHE_TTL_SECONDS,
} from "@/lib/metrics-cache";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { getAllAccounts } from "@/lib/github-accounts";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import { resolveGitHubAccountCredentials } from "@/lib/resolve-metrics-account";
import { resolveAppUser } from "@/lib/resolve-user";

export const dynamic = "force-dynamic";
const GITHUB_API = "https://api.github.com";
const MAX_LANGUAGE_REPOSITORIES = 20;

type FailedRepo = {
  name: string;
  statusCode?: number;
  error: string;
};

type AccountLanguageTotals = {
  repoLanguages: RepoLanguages[];
  failedRepos: FailedRepo[];
  omittedRepositoriesCount: number;
  commitsIncomplete: boolean;
  commitsPartialReason?: string;
};

function buildLanguagesResponse(
  repoLanguages: RepoLanguages[],
  failedRepos: FailedRepo[],
  options: {
    omittedRepositoriesCount?: number;
    commitsIncomplete?: boolean;
    commitsPartialReason?: string;
    failedAccountsCount?: number;
  } = {}
) {
  const {
    omittedRepositoriesCount = 0,
    commitsIncomplete = false,
    commitsPartialReason,
    failedAccountsCount = 0,
  } = options;
  const languages = languageSharesByCommits(repoLanguages).slice(0, 6);

  const isComplete =
    failedRepos.length === 0 &&
    omittedRepositoriesCount === 0 &&
    !commitsIncomplete &&
    failedAccountsCount === 0;

  let partialReason: string | undefined;
  if (omittedRepositoriesCount > 0) {
    partialReason = `Language breakdown includes only the top ${MAX_LANGUAGE_REPOSITORIES} repositories (${omittedRepositoriesCount} omitted).`;
  } else if (commitsIncomplete) {
    partialReason =
      commitsPartialReason ??
      "Commit history was incomplete; some repositories may be omitted.";
  } else if (failedRepos.length > 0) {
    partialReason = `Failed to fetch languages for ${failedRepos.length} repository(ies).`;
  } else if (failedAccountsCount > 0) {
    partialReason = `Failed to fetch language data for ${failedAccountsCount} linked account(s).`;
  }

  return {
    languages,
    isComplete,
    failedRepositoriesCount: failedRepos.length,
    omittedRepositoriesCount,
    ...(partialReason && { partialReason }),
    ...(process.env.NODE_ENV === "development" && {
      failedRepositories: failedRepos,
    }),
  };
}

async function fetchAccountLanguageTotals(
  token: string,
  githubLogin: string,
  userId: string,
  days: number,
  bypass: boolean,
  orgName?: string | null,
  cacheAccountId?: string | null
): Promise<AccountLanguageTotals> {
  const key = metricsCacheKey(userId, "languages" as any, {
    accountId: cacheAccountId || undefined,
    days,
    ...(orgName ? { orgName } : {}),
    // Entries cached before shares were weighted by commits hold a different
    // shape, so they must not be read back.
    weighting: "commits",
  });

  class RepoLanguageFetchError extends Error {
    constructor(
      public readonly statusCode: number,
      message: string
    ) {
      super(message);
    }
  }

  return withMetricsCache(
    {
      bypass,
      key,
      ttlSeconds: (fresh) =>
        fresh.failedRepos.length === 0 && !fresh.commitsIncomplete
          ? METRICS_CACHE_TTL_SECONDS.languages
          : 0,
    },
    async () => {
      const headers = {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      };
      const since = new Date();
      since.setUTCDate(since.getUTCDate() - days);

      const {
        items,
        complete: commitsComplete,
        partialReason: commitsPartialReason,
      } = requireUnthrottled(
        await collectAuthorCommits<{
          commit: { author: { date: string } };
          repository: { full_name: string };
        }>(githubLogin, since.toISOString().slice(0, 10), token, {
          fresh: bypass,
        })
      );
      const scopedItems = orgName
        ? scopeCommits(items, { org: orgName })
        : items;
      // The user's commits per repository: languages are weighted by these,
      // and the 20 repositories with the most commits are the ones read.
      const commitsByRepo = new Map<string, number>();
      for (const item of scopedItems) {
        const name = item.repository.full_name;
        commitsByRepo.set(name, (commitsByRepo.get(name) ?? 0) + 1);
      }
      const topRepoNames = [...commitsByRepo.keys()]
        .sort((a, b) => commitsByRepo.get(b)! - commitsByRepo.get(a)!)
        .slice(0, MAX_LANGUAGE_REPOSITORIES);
      const omittedRepositoriesCount = commitsByRepo.size - topRepoNames.length;
      const commitsIncomplete = commitsComplete === false;
      const repoLanguages: RepoLanguages[] = [];
      const failedRepos: FailedRepo[] = [];

      await Promise.all(
        topRepoNames.map(async (repoName) => {
          try {
            const repoCacheKey = metricsCacheKey(
              userId,
              "repo_languages" as any,
              { repoName }
            );

            const langs = await withMetricsCache(
              {
                bypass,
                key: repoCacheKey,
                ttlSeconds: METRICS_CACHE_TTL_SECONDS.languages,
              },
              async () => {
                const res = await githubRequest(
                  `${GITHUB_API}/repos/${repoName}/languages`,
                  { headers, cache: "no-store" }
                );

                if (!res.ok) {
                  throw new RepoLanguageFetchError(
                    res.status,
                    `GitHub API returned ${res.status}`
                  );
                }

                return await res.json();
              }
            );
            repoLanguages.push({
              commits: commitsByRepo.get(repoName) ?? 0,
              languages: langs as Record<string, number>,
            });
          } catch (e) {
            const errorMessage =
              e instanceof Error ? e.message : "Unknown error";
            failedRepos.push({
              name: repoName,
              ...(e instanceof RepoLanguageFetchError && {
                statusCode: e.statusCode,
              }),
              error: errorMessage,
            });
            console.warn(
              `[METRICS] Failed to fetch languages for ${repoName}: ${errorMessage}`,
              { userId, githubLogin }
            );
          }
        })
      );

      return {
        repoLanguages,
        failedRepos,
        omittedRepositoriesCount,
        commitsIncomplete,
        commitsPartialReason,
      };
    }
  );
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin)
    return Response.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = parseAccountParam(req.nextUrl.searchParams.get("accountId"));
  if (!parsed) {
    return invalidAccountParamResponse();
  }
  const bypass = isMetricsCacheBypassed(req);

  const rawDays = Number(req.nextUrl.searchParams.get("days") ?? "90");
  const days =
    Number.isFinite(rawDays) && rawDays > 0
      ? Math.min(Math.floor(rawDays), 365)
      : 90;

  if (parsed.isCombined) {
    if (!session.githubId) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userRow = await resolveAppUser(session.githubId, session.githubLogin);
    if (!userRow) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
      const combinedKey = metricsCacheKey(userRow.id, "languages" as any, {
        accountId: "combined",
        days,
      });
      let shouldCache = false;
      const data = await withMetricsCache(
        {
          bypass,
          key: combinedKey,
          ttlSeconds: () =>
            shouldCache ? METRICS_CACHE_TTL_SECONDS.languages : 0,
        },
        async () => {
          const accounts = await getAllAccounts(
            {
              token: session.accessToken!,
              githubId: session.githubId!,
              githubLogin: session.githubLogin!,
            },
            userRow.id
          );
          const settled = await Promise.allSettled(
            accounts.map((acc) =>
              fetchAccountLanguageTotals(
                acc.token,
                acc.githubLogin,
                acc.githubId,
                days,
                bypass,
                null,
                acc.githubId
              )
            )
          );
          const fulfilled = settled
            .filter(
              (r): r is PromiseFulfilledResult<AccountLanguageTotals> =>
                r.status === "fulfilled"
            )
            .map((r) => r.value);

          if (fulfilled.length === 0) {
            const rejected = settled.find(
              (r): r is PromiseRejectedResult => r.status === "rejected"
            );
            throw rejected?.reason ?? new Error("GitHub API error");
          }

          // Each account's commits are added up, so a repository both
          // accounts committed to counts once per commit, not once per account.
          const combinedRepos: RepoLanguages[] = [];
          const combinedFailed: FailedRepo[] = [];
          let omittedRepositoriesCount = 0;
          let commitsIncomplete = false;
          let commitsPartialReason: string | undefined;
          for (const entry of fulfilled) {
            combinedRepos.push(...entry.repoLanguages);
            combinedFailed.push(...entry.failedRepos);
            omittedRepositoriesCount += entry.omittedRepositoriesCount;
            if (entry.commitsIncomplete) {
              commitsIncomplete = true;
              commitsPartialReason ??= entry.commitsPartialReason;
            }
          }

          const failedAccountsCount = settled.length - fulfilled.length;
          // Skip caching transient failures, but still cache when only repos
          // were omitted due to the top-20 cap.
          shouldCache =
            combinedFailed.length === 0 &&
            !commitsIncomplete &&
            failedAccountsCount === 0;

          return buildLanguagesResponse(combinedRepos, combinedFailed, {
            omittedRepositoriesCount,
            commitsIncomplete,
            commitsPartialReason,
            failedAccountsCount,
          });
        }
      );
      return Response.json(data);
    } catch (e) {
      const githubLimit = githubRateLimitResponse(e);
      if (githubLimit) return githubLimit;
      if (e instanceof GitHubAuthError) return githubAuthErrorResponse();
      return Response.json(
        { error: "GitHub API error", isComplete: false },
        { status: 502 }
      );
    }
  }

  let token = session.accessToken;
  let githubLogin = session.githubLogin;
  let userId = session.githubId ?? session.githubLogin;

  if (parsed.accountId && parsed.accountId !== session.githubId) {
    if (!session.githubId) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userRow = await resolveAppUser(session.githubId, session.githubLogin);
    if (!userRow) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const resolved = await resolveGitHubAccountCredentials(
      userRow.id,
      parsed.accountId,
      {
        token: session.accessToken,
        githubLogin: session.githubLogin,
        githubId: session.githubId,
      }
    );
    if (!resolved) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }
    token = resolved.token;
    githubLogin = resolved.githubLogin;
    userId = resolved.githubId;
  } else if (parsed.accountId) {
    userId = parsed.accountId;
  }

  try {
    const totals = await fetchAccountLanguageTotals(
      token,
      githubLogin,
      userId,
      days,
      bypass,
      parsed.orgName,
      parsed.accountId
    );
    return Response.json(
      buildLanguagesResponse(totals.repoLanguages, totals.failedRepos, {
        omittedRepositoriesCount: totals.omittedRepositoriesCount,
        commitsIncomplete: totals.commitsIncomplete,
        commitsPartialReason: totals.commitsPartialReason,
      })
    );
  } catch (e) {
    const githubLimit = githubRateLimitResponse(e);
    if (githubLimit) return githubLimit;
    if (e instanceof GitHubAuthError) return githubAuthErrorResponse();

    const errorMessage = e instanceof Error ? e.message : "Unknown error";
    console.error("[METRICS] Language metrics endpoint error", {
      userId: session.githubId ?? session.githubLogin,
      error: errorMessage,
    });
    return Response.json(
      { error: "GitHub API error", isComplete: false },
      { status: 502 }
    );
  }
}
