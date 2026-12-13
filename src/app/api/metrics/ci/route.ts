import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import { getSessionWithToken } from "@/lib/get-session-token";
import { NextRequest } from "next/server";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { getAllAccounts, mergeMetrics } from "@/lib/github-accounts";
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
} from "@/lib/ci-analytics";

export const dynamic = "force-dynamic";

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
      { bypass, key, ttlSeconds: 30 * 60 },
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
          const merged = mergeMetrics(results, mergeCIAnalytics);
          if (!merged) throw new Error("Merge failed");
          return merged;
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
