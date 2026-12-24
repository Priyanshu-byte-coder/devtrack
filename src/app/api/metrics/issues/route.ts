import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import {
  getServerSession,
  type ServerSession as Session,
} from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  combineIssuesMetrics,
  fetchIssuesMetricsDetails,
  type IssuesMetricsDetails,
} from "@/lib/github";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { getAccountToken, getAllAccounts } from "@/lib/github-accounts";
import { resolveAppUser, type AppUser } from "@/lib/resolve-user";
import { supabaseAdmin } from "@/lib/supabase";
import { isSupabaseAdminAvailable } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

async function loadExcludedOrgs(userId: string): Promise<string[]> {
  if (!isSupabaseAdminAvailable || !supabaseAdmin) return [];
  try {
    const { data: dbUser } = await supabaseAdmin
      .from("users")
      .select("organizations_config")
      .eq("id", userId)
      .single();

    const orgsConfig = (dbUser?.organizations_config || {}) as Record<
      string,
      boolean
    >;
    return Object.entries(orgsConfig)
      .filter(([, enabled]) => enabled === false)
      .map(([org]) => org)
      .sort();
  } catch (err) {
    console.error("Failed to load excluded orgs config:", err);
    return [];
  }
}

async function fetchCachedIssuesDetails(
  token: string,
  githubLogin: string,
  cache: { bypass: boolean; userId: string },
  orgName: string | null,
  excludedOrgs: string[]
): Promise<IssuesMetricsDetails> {
  const normalizedExcludedOrgs = orgName ? [] : [...excludedOrgs].sort();
  const key = metricsCacheKey(cache.userId, "issues", {
    v: 3,
    githubLogin,
    orgName: orgName || undefined,
    excludedOrgs:
      normalizedExcludedOrgs.length > 0
        ? normalizedExcludedOrgs.join(",")
        : undefined,
  });

  return withMetricsCache(
    { bypass: cache.bypass, key, ttlSeconds: METRICS_CACHE_TTL_SECONDS.issues },
    () =>
      fetchIssuesMetricsDetails(
        token,
        githubLogin,
        orgName,
        normalizedExcludedOrgs
      )
  );
}

function issuesApiErrorResponse(error: unknown): Response {
  const githubLimit = githubRateLimitResponse(error);
  if (githubLimit) return githubLimit;

  if (error instanceof GitHubAuthError) return githubAuthErrorResponse();
  return Response.json({ error: "GitHub API error" }, { status: 502 });
}

function combinedFailureResponse(
  results: PromiseSettledResult<unknown>[]
): Response {
  const reasons = results
    .filter((r): r is PromiseRejectedResult => r.status === "rejected")
    .map((r) => r.reason);

  for (const reason of reasons) {
    const githubLimit = githubRateLimitResponse(reason);
    if (githubLimit) return githubLimit;
  }

  if (reasons.some((reason) => reason instanceof GitHubAuthError)) {
    return githubAuthErrorResponse();
  }

  return Response.json({ error: "All accounts failed" }, { status: 502 });
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.error === "TokenRevoked") {
    return githubAuthErrorResponse();
  }

  const parsedAccount = parseAccountParam(
    req.nextUrl.searchParams.get("accountId")
  );
  if (!parsedAccount) {
    return invalidAccountParamResponse();
  }
  const bypass = isMetricsCacheBypassed(req);
  if (parsedAccount.isCombined) {
    return await getCombinedIssuesMetrics(session, bypass);
  }
  const { accountId: targetAccountId, orgName } = parsedAccount;

  // Load excluded organizations config
  let excludedOrgs: string[] = [];
  let userRow: AppUser | null = null;
  if (isSupabaseAdminAvailable && session.githubId) {
    userRow = await resolveAppUser(session.githubId, session.githubLogin);
    if (userRow) {
      excludedOrgs = await loadExcludedOrgs(userRow.id);
    }
  }

  let token = session.accessToken;
  let userId = session.githubId ?? session.githubLogin;
  let githubLogin = session.githubLogin;

  if (targetAccountId && targetAccountId !== session.githubId) {
    if (!session.githubId) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!userRow) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const accountToken = await getAccountToken(userRow.id, targetAccountId);
    if (!accountToken) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }
    const { data: accountRow } = await supabaseAdmin
      .from("user_github_accounts")
      .select("github_login")
      .eq("user_id", userRow.id)
      .eq("github_id", targetAccountId)
      .single();

    if (!accountRow?.github_login) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }

    token = accountToken;
    userId = targetAccountId;
    githubLogin = accountRow.github_login;
  }

  try {
    const details = await fetchCachedIssuesDetails(
      token!,
      githubLogin,
      { bypass, userId },
      orgName,
      excludedOrgs
    );
    return Response.json(details.metrics);
  } catch (e) {
    return issuesApiErrorResponse(e);
  }
}

async function getCombinedIssuesMetrics(session: Session, bypass: boolean) {
  if (!session.githubId || !session.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userRow = await resolveAppUser(session.githubId, session.githubLogin);
  if (!userRow) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const excludedOrgs = await loadExcludedOrgs(userRow.id);

  try {
    const accounts = await getAllAccounts(
      {
        token: session.accessToken,
        githubId: session.githubId,
        githubLogin: session.githubLogin,
      },
      userRow.id
    );

    const results = await Promise.allSettled(
      accounts.map((account) =>
        fetchCachedIssuesDetails(
          account.token,
          account.githubLogin,
          { bypass, userId: account.githubId || account.githubLogin },
          null,
          excludedOrgs
        )
      )
    );

    const fulfilled = results
      .filter(
        (r): r is PromiseFulfilledResult<IssuesMetricsDetails> =>
          r.status === "fulfilled"
      )
      .map((r) => r.value);

    const merged = combineIssuesMetrics(fulfilled);
    if (!merged) {
      return combinedFailureResponse(results);
    }

    if (fulfilled.length < results.length) {
      const reason = `Issue metrics loaded for ${fulfilled.length} of ${results.length} linked accounts`;
      return Response.json({
        ...merged,
        complete: false,
        partialReason: [merged.partialReason, reason].filter(Boolean).join("; "),
      });
    }

    return Response.json(merged);
  } catch (e) {
    return issuesApiErrorResponse(e);
  }
}
