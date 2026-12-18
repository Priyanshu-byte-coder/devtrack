import {
  GitHubRateLimitError,
  githubRateLimitResponse,
  throwIfGitHubRateLimited,
} from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { getSessionWithToken } from "@/lib/get-session-token";
import { NextRequest } from "next/server";
import {
  invalidAccountParamResponse,
  matchesOrgPrefix,
  parseAccountParam,
} from "@/lib/account-param";
import { getAllAccounts } from "@/lib/github-accounts";
import { GITHUB_API, fetchUserEvents } from "@/lib/github";
import {
  GitHubAuthError,
  githubAuthErrorResponse,
  githubGraphQL,
} from "@/lib/github-fetch";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { resolveGitHubAccountCredentials } from "@/lib/resolve-metrics-account";
import { resolveAppUser } from "@/lib/resolve-user";
import { supabaseAdmin, isSupabaseAdminAvailable } from "@/lib/supabase";
import {
  type ActivityItem,
  type RawEvent,
  type GraphQLDiscussionCommentNode,
  formatActivity,
  formatGraphQLDiscussionComment,
  mergeActivityItems,
} from "@/lib/activity-formatter";

export const dynamic = "force-dynamic";

// ─── GraphQL discussion query ─────────────────────────────────────────────────

/**
 * Fetches the 20 most recent discussion comments the authenticated user has
 * made across all repositories.  `repositoryDiscussionComments` is the most
 * reliable GitHub GraphQL field for this purpose — the REST
 * /users/{username}/events endpoint does not consistently surface
 * DiscussionCommentEvent entries.
 */
const DISCUSSION_COMMENTS_QUERY = `
  query {
    viewer {
      repositoryDiscussionComments(first: 20) {
        nodes {
          createdAt
          url
          discussion {
            title
            number
            url
            repository {
              nameWithOwner
            }
          }
        }
      }
    }
  }
`;

interface DiscussionCommentsQueryResult {
  viewer: {
    repositoryDiscussionComments: {
      nodes: GraphQLDiscussionCommentNode[];
    };
  };
}

/**
 * Fetches recent discussion-comment activity via GraphQL.
 * Returns an empty array on any failure so callers never need to handle
 * errors from this path — discussions are supplementary, not a hard
 * dependency of the activity feed.
 */
async function fetchDiscussionItemsViaGraphQL(
  token: string
): Promise<ActivityItem[]> {
  try {
    const data = await githubGraphQL<DiscussionCommentsQueryResult>(
      DISCUSSION_COMMENTS_QUERY,
      token
    );
    const nodes = data?.viewer?.repositoryDiscussionComments?.nodes ?? [];
    return nodes.map(formatGraphQLDiscussionComment);
  } catch {
    // Discussions may be disabled, rate-limited, or the token may lack the
    // required scope — never allow this to block the main activity feed.
    return [];
  }
}

// ─── Activity fetching ────────────────────────────────────────────────────────

async function fetchFormattedActivity(
  token: string,
  githubLogin: string
): Promise<ActivityItem[]> {
  // Run REST events and GraphQL discussions in parallel.
  // fetchDiscussionItemsViaGraphQL always resolves (returns [] on error) so
  // Promise.all only rejects if fetchUserEvents throws — preserving the
  // existing error-propagation path through fetchFormattedActivityWithFallback.
  const [events, discussionItems] = await Promise.all([
    fetchUserEvents(token, githubLogin) as Promise<RawEvent[]>,
    fetchDiscussionItemsViaGraphQL(token),
  ]);

  const restItems = events
    .map(formatActivity)
    .filter((item): item is ActivityItem => item !== null);

  return mergeActivityItems(restItems, discussionItems);
}

async function fetchPublicEvents(
  token: string,
  githubLogin: string
): Promise<RawEvent[]> {
  const response = await githubRequest(
    `${GITHUB_API}/users/${encodeURIComponent(githubLogin)}/events/public?per_page=100`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      },
      cache: "no-store",
    }
  );

  if (!response.ok) {
    if (response.status === 401) throw new GitHubAuthError();
    throwIfGitHubRateLimited(response);
    throw new Error("GitHub API error");
  }

  return (await response.json()) as RawEvent[];
}

/**
 * A revoked token or an exhausted rate limit would fail the public-events
 * fallback in exactly the same way, so retrying only doubles the request
 * count and hides the real cause from the client.
 */
function isTerminalGitHubError(error: unknown): boolean {
  return (
    error instanceof GitHubAuthError || error instanceof GitHubRateLimitError
  );
}

async function fetchFormattedActivityWithFallback(
  token: string,
  githubLogin: string
): Promise<ActivityItem[]> {
  try {
    return await fetchFormattedActivity(token, githubLogin);
  } catch (e) {
    if (isTerminalGitHubError(e)) throw e;

    // The primary REST endpoint failed for another reason (e.g. a 5xx);
    // use the public events fallback. Run it in parallel with the GraphQL
    // discussion fetch so discussion activity is still included.
    const [events, discussionItems] = await Promise.all([
      fetchPublicEvents(token, githubLogin),
      fetchDiscussionItemsViaGraphQL(token),
    ]);

    const restItems = events
      .map(formatActivity)
      .filter((item): item is ActivityItem => item !== null);

    return mergeActivityItems(restItems, discussionItems);
  }
}

/**
 * Organizations the user switched off in Settings (organizations_config
 * entries set to false), the same list /api/metrics/repos excludes.
 */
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
  } catch (err) {
    console.error("Failed to load excluded orgs config:", err);
    return [];
  }
}

function withoutExcludedOrgs(
  items: ActivityItem[],
  excludedOrgs: string[]
): ActivityItem[] {
  if (excludedOrgs.length === 0) return items;
  const excluded = new Set(excludedOrgs.map((org) => org.toLowerCase()));
  return items.filter(
    (item) => !excluded.has(item.repo.split("/")[0].toLowerCase())
  );
}

export async function GET(req: NextRequest) {
  const sessionData = await getSessionWithToken();

  if (!sessionData || !sessionData.session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const session = sessionData.session;
  const accessToken = sessionData.accessToken;
  const githubLogin: string = session.githubLogin!;
  const parsed = parseAccountParam(req.nextUrl.searchParams.get("accountId"));
  if (!parsed) {
    return invalidAccountParamResponse();
  }
  const limitParam = req.nextUrl.searchParams.get("limit");
  const offsetParam = req.nextUrl.searchParams.get("offset");

  let limit = limitParam ? parseInt(limitParam, 10) : 10;
  let offset = offsetParam ? parseInt(offsetParam, 10) : 0;

  if (Number.isNaN(limit) || limit < 1) limit = 10;
  if (limit > 100) limit = 100;
  if (Number.isNaN(offset) || offset < 0) offset = 0;

  const bypass = isMetricsCacheBypassed(req);
  const cacheKey = metricsCacheKey(
    session.githubId ?? githubLogin,
    "activity",
    {
      accountId: parsed.isCombined ? "combined" : parsed.accountId || undefined,
      ...(parsed.orgName ? { orgName: parsed.orgName } : {}),
    }
  );

  try {
    const result = await withMetricsCache(
      {
        bypass,
        key: cacheKey,
        ttlSeconds: METRICS_CACHE_TTL_SECONDS.activity,
      },
      async () => {
        if (!parsed.isCombined && !parsed.accountId) {
          const items = await fetchFormattedActivityWithFallback(
            accessToken,
            githubLogin
          );
          return { items };
        }

        if (!session.githubId) {
          throw new Error("Unauthorized");
        }

        const userRow = await resolveAppUser(session.githubId, githubLogin);

        if (!userRow) {
          throw new Error("Unauthorized");
        }

        if (parsed.isCombined) {
          const accounts = await getAllAccounts(
            {
              token: accessToken,
              githubId: session.githubId,
              githubLogin: githubLogin,
            },
            userRow.id
          );

          const results = await Promise.allSettled(
            accounts.map((account) =>
              fetchFormattedActivityWithFallback(
                account.token,
                account.githubLogin
              )
            )
          );

          const mergedActivities = results
            .filter(
              (result): result is PromiseFulfilledResult<ActivityItem[]> =>
                result.status === "fulfilled"
            )
            .flatMap((result) => result.value);

          const uniqueActivities = Array.from(
            new Map(
              mergedActivities.map((item) => [
                `${item.type}-${item.repo}-${item.createdAt}-${item.title}`,
                item,
              ])
            ).values()
          );

          const merged = uniqueActivities.sort(
            (a, b) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );

          if (merged.length === 0 && results.length > 0) {
            const allFailed = results.every(
              (result) => result.status === "rejected"
            );
            if (allFailed) {
              // Surface a revoked token or rate limit instead of a generic
              // 502 so the client can prompt a reconnect or back off.
              const terminal = results.find(
                (result): result is PromiseRejectedResult =>
                  result.status === "rejected" &&
                  isTerminalGitHubError(result.reason)
              );
              if (terminal) throw terminal.reason;
              throw new Error("GitHub API error");
            }
          }

          return { items: merged };
        }

        const resolved = await resolveGitHubAccountCredentials(
          userRow.id,
          parsed.accountId!,
          {
            token: accessToken,
            githubLogin,
            githubId: session.githubId,
          }
        );

        if (!resolved) {
          throw new Error("Account not found");
        }

        const items = await fetchFormattedActivityWithFallback(
          resolved.token,
          resolved.githubLogin
        );
        const filteredItems = parsed.orgName
          ? items.filter((item) => matchesOrgPrefix(item.repo, parsed.orgName!))
          : items;
        return { items: filteredItems };
      }
    );

    // Applied after the cache so a Settings change takes effect immediately.
    // An explicit org view shows that org even if it is excluded elsewhere,
    // matching /api/metrics/repos.
    const excludedOrgs =
      !parsed.orgName && session.githubId
        ? await loadExcludedOrgs(session.githubId)
        : [];
    const items = withoutExcludedOrgs(result.items || [], excludedOrgs).slice(
      offset,
      offset + limit
    );
    return Response.json({ ...result, items });
  } catch (error) {
    if (error instanceof GitHubAuthError) return githubAuthErrorResponse();
    const githubLimit = githubRateLimitResponse(error);
    if (githubLimit) return githubLimit;

    if (error instanceof Error) {
      if (error.message === "Unauthorized") {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      if (error.message === "Account not found") {
        return Response.json({ error: "Account not found" }, { status: 404 });
      }
    }
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
