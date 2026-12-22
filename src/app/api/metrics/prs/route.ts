import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { getAccountToken, getAllAccounts } from "@/lib/github-accounts";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { resolveAppUser } from "@/lib/resolve-user";
import { supabaseAdmin } from "@/lib/supabase";
import { isSupabaseAdminAvailable } from "@/lib/supabase-admin";
import {
  legacyPullRequestFields,
  PULL_REQUESTS_QUERY,
  pullRequestQueries,
  RANGE_DAYS,
  summarizePullRequests,
  type PullRequestNode,
  type PullRequestRange,
  type PullRequestRaw,
  type ReviewContributionNode,
} from "@/lib/pull-requests";

export const dynamic = "force-dynamic";

interface PullRequestScope {
  org: string | null;
  excludedOrgs: string[];
  mergedOnly: boolean;
}

interface QueryResult {
  inRange: { issueCount: number; nodes: PullRequestNode[] };
  openNow: { issueCount: number; nodes: PullRequestNode[] };
  openDrafts?: { issueCount: number } | null;
  user: {
    contributionsCollection: {
      pullRequestReviewContributions: {
        totalCount: number;
        nodes: ReviewContributionNode[];
      };
    };
  } | null;
}

function parseRange(value: string | null): PullRequestRange {
  return value === "7d" || value === "90d" ? value : "30d";
}

/** One GraphQL request per account: it used to be ~22 REST and search calls. */
async function fetchPullRequestRaw(
  token: string,
  login: string,
  range: PullRequestRange,
  scope: PullRequestScope
): Promise<PullRequestRaw> {
  const from = new Date(Date.now() - RANGE_DAYS[range] * 86_400_000);
  const queries = pullRequestQueries(
    login,
    scope.mergedOnly
      ? from.toISOString().slice(0, 19) + "Z"
      : from.toISOString().slice(0, 10),
    scope
  );
  const res = await githubRequest("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: PULL_REQUESTS_QUERY,
      variables: { ...queries, login, from: from.toISOString() },
    }),
  });
  if (!res.ok) throw new Error(`GitHub GraphQL failed: ${res.status}`);
  const json = (await res.json()) as { data?: QueryResult };
  if (!json.data) throw new Error("GitHub returned no pull request data");

  // Search can return non-PR nodes as empty objects; keep real PRs only.
  const prs = (nodes: PullRequestNode[]) => nodes.filter((n) => n?.url);
  const openNow = prs(json.data.openNow.nodes);
  const openTotal = json.data.openNow.issueCount;
  const draftCount = json.data.openDrafts?.issueCount;
  // A partial GraphQL result can omit the draft search. A truncated list
  // cannot substitute for it, but the other PR metrics are still usable.
  const openDraftTotal =
    typeof draftCount === "number" &&
    Number.isInteger(draftCount) &&
    draftCount >= 0 &&
    draftCount <= openTotal
      ? draftCount
      : openNow.length === openTotal
        ? openNow.filter((pr) => pr.isDraft).length
        : null;
  const reviews =
    json.data.user?.contributionsCollection.pullRequestReviewContributions;
  const reviewNodes = reviews?.nodes ?? [];
  const reviewTotal = reviews?.totalCount ?? 0;
  const org = scope.org?.toLowerCase();
  const excludedOrgs = new Set(scope.excludedOrgs.map((name) => name.toLowerCase()));
  const scoped = Boolean(org || excludedOrgs.size);
  const ownerOf = (node: ReviewContributionNode | null) =>
    node?.repository?.nameWithOwner.split("/")[0]?.toLowerCase();
  const scopedReviews = scoped
    ? reviewNodes.filter((node) => {
        const owner = ownerOf(node);
        return Boolean(owner && (org ? owner === org : !excludedOrgs.has(owner)));
      })
    : reviewNodes;
  // GitHub's total is account-wide. Never substitute it for a scoped total.
  const totalSampled = scoped && (
    reviewTotal > reviewNodes.length || reviewNodes.some((node) => !ownerOf(node))
  );
  return {
    login,
    inRange: prs(json.data.inRange.nodes),
    inRangeTotal: json.data.inRange.issueCount,
    openNow,
    openTotal,
    openDraftTotal,
    reviews: scopedReviews,
    reviewsTotal: scoped ? scopedReviews.length : reviewTotal,
    reviewsTotalSampled: totalSampled,
  };
}

function cachedRaw(
  token: string,
  login: string,
  range: PullRequestRange,
  scope: PullRequestScope,
  cache: { bypass: boolean; userId: string }
) {
  const key = metricsCacheKey(cache.userId, "prs", {
    v: 5,
    view: scope.mergedOnly ? "merges" : undefined,
    range,
    githubLogin: login,
    orgName: scope.org ?? undefined,
    excludedOrgs: scope.excludedOrgs.join(",") || undefined,
  });
  return withMetricsCache(
    { bypass: cache.bypass, key, ttlSeconds: METRICS_CACHE_TTL_SECONDS.prs },
    () => fetchPullRequestRaw(token, login, range, scope)
  );
}

async function loadExcludedOrgs(userId: string): Promise<string[]> {
  try {
    const { data } = await supabaseAdmin
      .from("users")
      .select("organizations_config")
      .eq("id", userId)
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

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const range = parseRange(req.nextUrl.searchParams.get("range"));
  const bypass = isMetricsCacheBypassed(req);
  let accountId = req.nextUrl.searchParams.get("accountId");
  let org: string | null = null;
  if (accountId?.startsWith("org:")) {
    const [, id, name] = accountId.split(":");
    accountId = id || null;
    org = name || null;
  }

  const userRow =
    isSupabaseAdminAvailable && session.githubId
      ? await resolveAppUser(session.githubId, session.githubLogin)
      : null;
  const scope = {
    mergedOnly: req.nextUrl.searchParams.get("view") === "merges",
    org,
    excludedOrgs: userRow ? await loadExcludedOrgs(userRow.id) : [],
  };
  const primaryId = session.githubId ?? session.githubLogin;

  try {
    let raws: PullRequestRaw[];

    if (!accountId || accountId === session.githubId) {
      raws = [
        await cachedRaw(
          session.accessToken,
          session.githubLogin,
          range,
          scope,
          {
            bypass,
            userId: primaryId,
          }
        ),
      ];
    } else {
      if (!userRow || !session.githubId) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      if (accountId === "combined") {
        const accounts = await getAllAccounts(
          {
            token: session.accessToken,
            githubId: session.githubId,
            githubLogin: session.githubLogin,
          },
          userRow.id
        );
        const settled = await Promise.allSettled(
          accounts.map((a) =>
            cachedRaw(a.token, a.githubLogin, range, scope, {
              bypass,
              userId: a.githubId,
            })
          )
        );
        raws = settled
          .filter(
            (r): r is PromiseFulfilledResult<PullRequestRaw> =>
              r.status === "fulfilled"
          )
          .map((r) => r.value);
        if (
          raws.length === 0 ||
          (scope.mergedOnly && raws.length !== accounts.length)
        ) {
          const failure = settled.find(
            (r): r is PromiseRejectedResult => r.status === "rejected"
          );
          throw failure?.reason ?? new Error("No accounts found");
        }
      } else {
        const token = await getAccountToken(userRow.id, accountId);
        const { data: accountRow } = await supabaseAdmin
          .from("user_github_accounts")
          .select("github_login")
          .eq("user_id", userRow.id)
          .eq("github_id", accountId)
          .single();
        if (!token || !accountRow?.github_login) {
          return Response.json({ error: "Account not found" }, { status: 404 });
        }
        raws = [
          await cachedRaw(token, accountRow.github_login, range, scope, {
            bypass,
            userId: accountId,
          }),
        ];
      }
    }

    const summary = summarizePullRequests(raws, range);
    if (scope.mergedOnly) {
      // A merge-date search cannot describe openings or the dashboard merge rate.
      return Response.json({
        open: summary.openNow,
        merged: summary.merged,
        avgReviewHours: summary.medianHoursToMerge ?? 0,
        summary: {
          mergedExternal: summary.mergedExternal,
          sampled: summary.sampled || summary.merged !== summary.opened,
          reviews: {
            prsReviewed: summary.reviews.prsReviewed,
            changesRequested: summary.reviews.changesRequested,
          },
        },
      });
    }
    return Response.json({
      ...legacyPullRequestFields(summary),
      summary,
      reviews: {
        totalReviews: summary.reviews.total,
        approvalRate:
          summary.reviews.total > 0
            ? `${Math.round((summary.reviews.approved / summary.reviews.total) * 100)}%`
            : "0%",
        topRepos: summary.reviews.topRepos,
      },
    });
  } catch (error) {
    const githubLimit = githubRateLimitResponse(error);
    if (githubLimit) return githubLimit;
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
