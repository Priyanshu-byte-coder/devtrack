import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { getAllAccounts, type LinkedAccount } from "@/lib/github-accounts";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { mergeImpactDatasets, type ImpactMapDataset } from "@/lib/impact-map";
import { fetchImpactMapForAccount } from "@/lib/impact-map-fetch";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { resolveAppUser } from "@/lib/resolve-user";
import { getServerSession } from "@/lib/server-session";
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

function impactErrorResponse(error: unknown): Response {
  const githubLimit = githubRateLimitResponse(error);
  if (githubLimit) return githubLimit;

  if (error instanceof GitHubAuthError) return githubAuthErrorResponse();
  return Response.json(
    { error: "Failed to load impact map data" },
    { status: 502 }
  );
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

  const githubId = session.githubId ?? session.githubLogin;
  const primary: LinkedAccount = {
    token: session.accessToken,
    githubId,
    githubLogin: session.githubLogin,
  };

  let targetAccounts: LinkedAccount[] = [primary];
  const orgName: string | null = parsedAccount.orgName;
  let excludedOrgs: string[] = [];

  if (parsedAccount.isCombined || parsedAccount.accountId) {
    const appUser = await resolveAppUser(githubId, session.githubLogin);
    if (!appUser) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    excludedOrgs = await loadExcludedOrgs(appUser.id);
    const allAccounts = await getAllAccounts(primary, appUser.id);

    if (parsedAccount.isCombined) {
      targetAccounts = allAccounts;
    } else if (parsedAccount.accountId) {
      const match = allAccounts.find(
        (acc) => acc.githubId === parsedAccount.accountId
      );
      if (!match) {
        return Response.json({ error: "Account not found" }, { status: 404 });
      }
      targetAccounts = [match];
    }
  } else {
    const appUser = await resolveAppUser(githubId, session.githubLogin).catch(
      () => null
    );
    if (appUser) {
      excludedOrgs = await loadExcludedOrgs(appUser.id);
    }
  }

  const bypass = isMetricsCacheBypassed(req);
  const normalizedExcludedOrgs = orgName ? [] : [...excludedOrgs].sort();
  const scopeKey = parsedAccount.isCombined
    ? "combined"
    : parsedAccount.orgName && parsedAccount.accountId
      ? `org:${parsedAccount.accountId}:${parsedAccount.orgName}`
      : targetAccounts[0].githubId;

  const key = metricsCacheKey(githubId, "impact-map", {
    v: 1,
    scope: scopeKey,
    excludedOrgs:
      normalizedExcludedOrgs.length > 0
        ? normalizedExcludedOrgs.join(",")
        : undefined,
  });

  try {
    const dataset = await withMetricsCache<ImpactMapDataset>(
      {
        bypass,
        key,
        ttlSeconds: METRICS_CACHE_TTL_SECONDS["impact-map"],
      },
      async () => {
        const results = await Promise.allSettled(
          targetAccounts.map((acc) =>
            fetchImpactMapForAccount(acc.token, acc.githubLogin, {
              orgName,
              excludedOrgs: normalizedExcludedOrgs,
            })
          )
        );

        const fulfilled = results
          .filter(
            (r): r is PromiseFulfilledResult<ImpactMapDataset> =>
              r.status === "fulfilled"
          )
          .map((r) => r.value);

        if (fulfilled.length === 0) {
          const firstRejected = results.find(
            (r): r is PromiseRejectedResult => r.status === "rejected"
          );
          throw firstRejected?.reason ?? new Error("All accounts failed");
        }

        const merged = mergeImpactDatasets(fulfilled);
        if (fulfilled.length < results.length) {
          merged.partial = true;
          merged.note =
            "Some linked account data could not be loaded right now.";
        }
        return merged;
      }
    );

    return Response.json(dataset);
  } catch (error) {
    return impactErrorResponse(error);
  }
}
