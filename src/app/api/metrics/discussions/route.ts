import {
  githubRateLimitResponse,
  throwIfGitHubRateLimited,
} from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import {
  getAccountToken,
  getAllAccounts,
  mergeMetrics,
} from "@/lib/github-accounts";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { resolveAppUser } from "@/lib/resolve-user";

export const dynamic = "force-dynamic";

const DISCUSSION_PAGE_SIZE = 100;
export const MAX_DISCUSSION_PAGES = 20;

interface DiscussionsMetrics {
  discussionsStarted: number;
  acceptedAnswers: number;
  commentsPosted: number;
}

interface PageInfo {
  hasNextPage: boolean;
  endCursor: string | null;
}

interface DiscussionNode {
  createdAt?: string | null;
}

interface DiscussionCommentNode {
  createdAt?: string | null;
  isAnswer?: boolean | null;
}

interface GraphQLDiscussionsResponse {
  data?: {
    viewer?: {
      repositoryDiscussions?: {
        nodes?: Array<DiscussionNode | null> | null;
        pageInfo?: PageInfo | null;
      } | null;
      repositoryDiscussionComments?: {
        nodes?: Array<DiscussionCommentNode | null> | null;
        pageInfo?: PageInfo | null;
      } | null;
    } | null;
  } | null;
  errors?: Array<{ message?: string }>;
}

const DISCUSSIONS_BOTH_QUERY = `
  query DiscussionsMetrics($discAfter: String, $commentAfter: String) {
    viewer {
      repositoryDiscussions(
        first: ${DISCUSSION_PAGE_SIZE}
        after: $discAfter
        orderBy: { field: CREATED_AT, direction: DESC }
      ) {
        nodes {
          createdAt
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
      repositoryDiscussionComments(
        first: ${DISCUSSION_PAGE_SIZE}
        after: $commentAfter
      ) {
        nodes {
          createdAt
          isAnswer
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  }
`;

const DISCUSSIONS_ONLY_QUERY = `
  query DiscussionsOnly($discAfter: String) {
    viewer {
      repositoryDiscussions(
        first: ${DISCUSSION_PAGE_SIZE}
        after: $discAfter
        orderBy: { field: CREATED_AT, direction: DESC }
      ) {
        nodes {
          createdAt
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  }
`;

const COMMENTS_ONLY_QUERY = `
  query DiscussionCommentsOnly($commentAfter: String) {
    viewer {
      repositoryDiscussionComments(
        first: ${DISCUSSION_PAGE_SIZE}
        after: $commentAfter
      ) {
        nodes {
          createdAt
          isAnswer
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  }
`;

function parseCreatedAtMs(value: string | null | undefined): number {
  if (typeof value !== "string") {
    throw new Error("Invalid discussion timestamp");
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new Error("Invalid discussion timestamp");
  }
  return ms;
}

async function postDiscussionsGraphQL(
  token: string,
  query: string,
  variables: Record<string, string | null>
): Promise<
  NonNullable<NonNullable<GraphQLDiscussionsResponse["data"]>["viewer"]>
> {
  const response = await githubRequest("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
  });

  if (!response.ok) {
    if (response.status === 401) throw new GitHubAuthError();
    throwIfGitHubRateLimited(response);
    throw new Error("GitHub API error");
  }

  const data = (await response.json()) as GraphQLDiscussionsResponse;
  if (data.errors?.length) {
    throw new Error(data.errors[0]?.message ?? "GitHub GraphQL error");
  }

  const viewer = data.data?.viewer;
  if (!viewer) {
    throw new Error("GitHub API error");
  }
  return viewer;
}

async function fetchDiscussionsMetrics(
  token: string,
  days: number,
  cacheContext: { bypass: boolean; userId: string }
): Promise<DiscussionsMetrics> {
  const key = metricsCacheKey(cacheContext.userId, "discussions", { days });

  return withMetricsCache(
    {
      bypass: cacheContext.bypass,
      key,
      ttlSeconds: METRICS_CACHE_TTL_SECONDS.discussions,
    },
    async () => {
      if (token === "mock-token") {
        return {
          discussionsStarted: 5,
          acceptedAnswers: 2,
          commentsPosted: 14,
        };
      }

      const toMs = Date.now();
      const fromMs = toMs - days * 24 * 60 * 60 * 1000;

      let discussionsStarted = 0;
      let acceptedAnswers = 0;
      let commentsPosted = 0;

      let needDiscussions = true;
      let needComments = true;
      let discAfter: string | null = null;
      let commentAfter: string | null = null;

      for (
        let page = 0;
        page < MAX_DISCUSSION_PAGES && (needDiscussions || needComments);
        page++
      ) {
        const query =
          needDiscussions && needComments
            ? DISCUSSIONS_BOTH_QUERY
            : needDiscussions
              ? DISCUSSIONS_ONLY_QUERY
              : COMMENTS_ONLY_QUERY;
        const variables: Record<string, string | null> = {};
        if (needDiscussions) variables.discAfter = discAfter;
        if (needComments) variables.commentAfter = commentAfter;

        const viewer = await postDiscussionsGraphQL(token, query, variables);

        if (needDiscussions) {
          const conn = viewer.repositoryDiscussions;
          if (!conn || !Array.isArray(conn.nodes) || !conn.pageInfo) {
            throw new Error("GitHub API error");
          }

          let sawOlderThanWindow = false;
          for (const node of conn.nodes) {
            const ts = parseCreatedAtMs(node?.createdAt);
            if (ts >= fromMs && ts <= toMs) {
              discussionsStarted += 1;
            }
            if (ts < fromMs) {
              sawOlderThanWindow = true;
            }
          }

          if (sawOlderThanWindow || !conn.pageInfo.hasNextPage) {
            needDiscussions = false;
          } else {
            if (!conn.pageInfo.endCursor) {
              throw new Error("Incomplete discussion scan");
            }
            discAfter = conn.pageInfo.endCursor;
          }
        }

        if (needComments) {
          const conn = viewer.repositoryDiscussionComments;
          if (!conn || !Array.isArray(conn.nodes) || !conn.pageInfo) {
            throw new Error("GitHub API error");
          }

          for (const node of conn.nodes) {
            const ts = parseCreatedAtMs(node?.createdAt);
            if (ts >= fromMs && ts <= toMs) {
              commentsPosted += 1;
              if (node?.isAnswer) {
                acceptedAnswers += 1;
              }
            }
          }

          if (!conn.pageInfo.hasNextPage) {
            needComments = false;
          } else {
            if (!conn.pageInfo.endCursor) {
              throw new Error("Incomplete discussion scan");
            }
            commentAfter = conn.pageInfo.endCursor;
          }
        }
      }

      if (needDiscussions || needComments) {
        throw new Error("Incomplete discussion scan");
      }

      return {
        discussionsStarted,
        acceptedAnswers,
        commentsPosted,
      };
    }
  );
}

function mergeDiscussionMetrics(
  a: DiscussionsMetrics,
  b: DiscussionsMetrics
): DiscussionsMetrics {
  return {
    discussionsStarted: a.discussionsStarted + b.discussionsStarted,
    acceptedAnswers: a.acceptedAnswers + b.acceptedAnswers,
    commentsPosted: a.commentsPosted + b.commentsPosted,
  };
}

function formatDiscussionsMetrics(metrics: DiscussionsMetrics) {
  return metrics;
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken) {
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
  const days = 30;

  if (!parsed.isCombined && !parsed.accountId) {
    try {
      const result = await fetchDiscussionsMetrics(session.accessToken, days, {
        bypass,
        userId: session.githubId ?? session.githubLogin ?? "primary",
      });
      return Response.json(formatDiscussionsMetrics(result));
    } catch (e) {
      const githubLimit = githubRateLimitResponse(e);
      if (githubLimit) return githubLimit;
      if (e instanceof GitHubAuthError) return githubAuthErrorResponse();
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }
  }

  if (!session.githubId || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userRow = await resolveAppUser(session.githubId, session.githubLogin);

  if (parsed.isCombined) {
    if (!userRow) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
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
        fetchDiscussionsMetrics(account.token, days, {
          bypass,
          userId: account.githubId,
        })
      )
    );

    const merged = mergeMetrics(results, mergeDiscussionMetrics);

    if (!merged) {
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }

    return Response.json(formatDiscussionsMetrics(merged));
  }

  const targetAccountId = parsed.accountId!;
  let token: string | null = null;
  if (!userRow) {
    token = session.accessToken;
  } else {
    token =
      targetAccountId === session.githubId
        ? session.accessToken
        : await getAccountToken(userRow.id, targetAccountId);
  }

  if (!token) {
    return Response.json({ error: "Account not found" }, { status: 404 });
  }

  try {
    const result = await fetchDiscussionsMetrics(token, days, {
      bypass,
      userId:
        targetAccountId === session.githubId
          ? session.githubId
          : targetAccountId,
    });
    return Response.json(formatDiscussionsMetrics(result));
  } catch (e) {
    const githubLimit = githubRateLimitResponse(e);
    if (githubLimit) return githubLimit;

    if (e instanceof GitHubAuthError) return githubAuthErrorResponse();
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
