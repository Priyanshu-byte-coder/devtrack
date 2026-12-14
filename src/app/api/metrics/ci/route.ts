import {
  GitHubRateLimitError,
  githubRateLimitResponse,
} from "@/lib/github-rate-limit";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import { getSessionWithToken } from "@/lib/get-session-token";
import { NextRequest } from "next/server";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { getAllAccounts } from "@/lib/github-accounts";
import {
  resolveGitHubAccountCredentials,
  type ResolvedGitHubCredentials,
} from "@/lib/resolve-metrics-account";
import { resolveAppUser } from "@/lib/resolve-user";
import {
  isMetricsCacheBypassed,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import {
  fetchCIAnalyticsForAccount,
  mergeCIAnalytics,
  type CIAnalyticsResponse,
} from "@/lib/ci-analytics";

export const dynamic = "force-dynamic";

const CI_METRICS_CACHE_TTL_SECONDS = 30 * 60;

function isCompleteCIAnalytics(result: CIAnalyticsResponse): boolean {
  return (
    result.isComplete !== false &&
    (result.failedRepos?.length ?? 0) === 0 &&
    (result.failedAccountsCount ?? 0) === 0
  );
}

export async function GET(req: NextRequest) {
  const sessionData = await getSessionWithToken();
  if (!sessionData || !sessionData.session.githubLogin)
    return Response.json({ error: "Unauthorized" }, { status: 401 });

  const session = sessionData.session;
  const primaryLogin = session.githubLogin!;
  const accessToken = sessionData.accessToken;

  const parsed = parseAccountParam(req.nextUrl.searchParams.get("accountId"));
  if (!parsed) {
    return invalidAccountParamResponse();
  }
  const bypass = isMetricsCacheBypassed(req);

  let targetAppUserId: string | null = null;
  let resolvedCredentials: ResolvedGitHubCredentials | null = null;

  if (parsed.isCombined || parsed.accountId) {
    if (!session.githubId) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userRow = await resolveAppUser(session.githubId, session.githubLogin);
    if (!userRow) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    targetAppUserId = userRow.id;

    if (!parsed.isCombined) {
      resolvedCredentials = await resolveGitHubAccountCredentials(
        userRow.id,
        parsed.accountId!,
        {
          token: accessToken,
          githubId: session.githubId,
          githubLogin: primaryLogin,
        }
      );
      if (!resolvedCredentials) {
        return Response.json({ error: "Account not found" }, { status: 404 });
      }
    }
  }

  const key = metricsCacheKey(session.githubId ?? primaryLogin, "ci" as any, {
    accountId: parsed.isCombined ? "combined" : parsed.accountId || "default",
    ...(parsed.orgName ? { orgName: parsed.orgName } : {}),
  });

  try {
    const data = await withMetricsCache(
      {
        bypass,
        key,
        ttlSeconds: (fresh) =>
          isCompleteCIAnalytics(fresh) ? CI_METRICS_CACHE_TTL_SECONDS : 0,
      },
      async () => {
        if (!parsed.isCombined && !parsed.accountId) {
          return await fetchCIAnalyticsForAccount(
            accessToken,
            session.githubLogin!
          );
        }

        if (parsed.isCombined) {
          const accounts = await getAllAccounts(
            {
              token: accessToken,
              githubId: session.githubId!,
              githubLogin: session.githubLogin!,
            },
            targetAppUserId!
          );
          const results = await Promise.allSettled(
            accounts.map((a) =>
              fetchCIAnalyticsForAccount(a.token, a.githubLogin)
            )
          );
          const fulfilled = results.filter(
            (r): r is PromiseFulfilledResult<CIAnalyticsResponse> =>
              r.status === "fulfilled"
          );

          if (fulfilled.length === 0) {
            const reasons = results
              .filter(
                (r): r is PromiseRejectedResult => r.status === "rejected"
              )
              .map((r) => r.reason);

            const rateLimitError = reasons.find(
              (reason) => reason instanceof GitHubRateLimitError
            );
            if (rateLimitError) throw rateLimitError;
            const authError = reasons.find(
              (reason) => reason instanceof GitHubAuthError
            );
            if (authError) throw authError;

            throw reasons[0] ?? new Error("GitHub API error");
          }

          const merged = fulfilled
            .slice(1)
            .reduce(
              (acc, r) => mergeCIAnalytics(acc, r.value),
              fulfilled[0].value
            );
          const failedAccountsCount = results.length - fulfilled.length;
          const failedReposCount = merged.failedRepos?.length ?? 0;
          const isComplete =
            failedAccountsCount === 0 && failedReposCount === 0;
          const partialReason =
            failedAccountsCount > 0
              ? `Failed to fetch CI analytics for ${failedAccountsCount} linked account(s).`
              : failedReposCount > 0
                ? `Failed to fetch CI analytics for ${failedReposCount} repository(ies).`
                : undefined;

          return {
            ...merged,
            isComplete,
            ...(failedAccountsCount > 0 && { failedAccountsCount }),
            ...(partialReason && { partialReason }),
          };
        }

        return await fetchCIAnalyticsForAccount(
          resolvedCredentials!.token,
          resolvedCredentials!.githubLogin,
          parsed.orgName
        );
      }
    );

    return Response.json(data);
  } catch (e) {
    const githubLimit = githubRateLimitResponse(e);
    if (githubLimit) return githubLimit;
    if (e instanceof GitHubAuthError) return githubAuthErrorResponse();

    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
