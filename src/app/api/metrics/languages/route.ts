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

type FailedRepo = {
  name: string;
  statusCode?: number;
  error: string;
};

type AccountLanguageTotals = {
  langTotals: Record<string, number>;
  failedRepos: FailedRepo[];
};

function buildLanguagesResponse(
  langTotals: Record<string, number>,
  failedRepos: FailedRepo[]
) {
  const totalBytes = Object.values(langTotals).reduce((s, b) => s + b, 0);
  const languages = Object.entries(langTotals)
    .map(([name, bytes]) => ({
      name,
      bytes,
      percentage:
        totalBytes > 0 ? Math.round((bytes / totalBytes) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.percentage - a.percentage)
    .slice(0, 6);

  return {
    languages,
    isComplete: failedRepos.length === 0,
    failedRepositoriesCount: failedRepos.length,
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
  });

  return withMetricsCache(
    { bypass, key, ttlSeconds: METRICS_CACHE_TTL_SECONDS.languages },
    async () => {
      const headers = {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      };
      const since = new Date();
      since.setUTCDate(since.getUTCDate() - days);

      const { items } = requireUnthrottled(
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
      const repoNames = Array.from(
        new Set(scopedItems.map((i) => i.repository.full_name))
      );
      const topRepoNames = repoNames.slice(0, 20);
      const langTotals: Record<string, number> = {};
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
                  failedRepos.push({
                    name: repoName,
                    statusCode: res.status,
                    error: `GitHub API returned ${res.status}`,
                  });
                  return {};
                }

                return await res.json();
              }
            );
            for (const [lang, bytes] of Object.entries(langs)) {
              langTotals[lang] = (langTotals[lang] ?? 0) + (bytes as number);
            }
          } catch (e) {
            const errorMessage =
              e instanceof Error ? e.message : "Unknown error";
            failedRepos.push({
              name: repoName,
              error: errorMessage,
            });
            console.warn(
              `[METRICS] Failed to fetch languages for ${repoName}: ${errorMessage}`,
              { userId, githubLogin }
            );
          }
        })
      );

      return { langTotals, failedRepos };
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
      const data = await withMetricsCache(
        {
          bypass,
          key: combinedKey,
          ttlSeconds: METRICS_CACHE_TTL_SECONDS.languages,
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

          const combinedTotals: Record<string, number> = {};
          const combinedFailed: FailedRepo[] = [];
          for (const entry of fulfilled) {
            for (const [lang, bytes] of Object.entries(entry.langTotals)) {
              combinedTotals[lang] = (combinedTotals[lang] ?? 0) + bytes;
            }
            combinedFailed.push(...entry.failedRepos);
          }

          return buildLanguagesResponse(combinedTotals, combinedFailed);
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
      buildLanguagesResponse(totals.langTotals, totals.failedRepos)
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
