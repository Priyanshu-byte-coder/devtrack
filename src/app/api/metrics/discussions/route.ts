import { githubRateLimitResponse } from "@/lib/github-rate-limit";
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

interface DiscussionsMetrics {
  discussionsStarted: number;
  acceptedAnswers: number;
  commentsPosted: number;
}

const MAX_DISCUSSION_PAGES = 30;
const DISCUSSIONS_QUERY = `
  query DiscussionsMetrics($discussionsAfter: String, $commentsAfter: String, $readDiscussions: Boolean!, $readComments: Boolean!) {
    viewer {
      discussions: repositoryDiscussions(first: 100, after: $discussionsAfter, orderBy: { field: CREATED_AT, direction: DESC }) @include(if: $readDiscussions) {
        nodes { createdAt }
        pageInfo { hasNextPage endCursor }
      }
      comments: repositoryDiscussionComments(first: 100, after: $commentsAfter) @include(if: $readComments) {
        nodes { createdAt isAnswer }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`;

type DiscussionNode = { createdAt: string; isAnswer?: boolean };
type DiscussionPage = {
  nodes?: Array<DiscussionNode | null> | null;
  pageInfo?: { hasNextPage: boolean; endCursor: string | null } | null;
};

function readPage(
  page: DiscussionPage | null | undefined,
  seen: Set<string>,
  countNode: (node: DiscussionNode) => void,
  stopAt?: number
): string | null {
  if (
    !Array.isArray(page?.nodes) ||
    typeof page.pageInfo?.hasNextPage !== "boolean"
  ) {
    throw new Error("Incomplete GitHub discussion page");
  }
  for (const node of page.nodes) {
    if (!node) continue;
    const createdAt = Date.parse(node.createdAt);
    if (!Number.isFinite(createdAt))
      throw new Error("Invalid discussion timestamp");
    if (stopAt !== undefined && createdAt < stopAt) return null;
    countNode(node);
  }
  if (!page.pageInfo.hasNextPage) return null;
  const cursor = page.pageInfo.endCursor;
  if (!cursor || seen.has(cursor)) throw new Error("Invalid discussion cursor");
  seen.add(cursor);
  return cursor;
}

async function countDiscussions(
  token: string,
  days: number
): Promise<DiscussionsMetrics> {
  const to = Date.now();
  const from = to - days * 24 * 60 * 60 * 1000;
  const inWindow = (node: DiscussionNode) => {
    const createdAt = Date.parse(node.createdAt);
    return createdAt >= from && createdAt <= to;
  };
  let discussionsAfter: string | null = null;
  let commentsAfter: string | null = null;
  let readDiscussions = true;
  let readComments = true;
  const discussionsSeen = new Set<string>();
  const commentsSeen = new Set<string>();
  const metrics = {
    discussionsStarted: 0,
    commentsPosted: 0,
    acceptedAnswers: 0,
  };

  for (let page = 0; page < MAX_DISCUSSION_PAGES; page += 1) {
    const response = await githubRequest("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        query: DISCUSSIONS_QUERY,
        variables: {
          discussionsAfter,
          commentsAfter,
          readDiscussions,
          readComments,
        },
      }),
      cache: "no-store",
    });
    if (!response.ok) {
      if (response.status === 401) throw new GitHubAuthError();
      throw new Error("GitHub API error");
    }
    const data = (await response.json()) as {
      errors?: unknown[];
      data?: {
        viewer?: { discussions?: DiscussionPage; comments?: DiscussionPage };
      };
    };
    if (data.errors?.length || !data.data?.viewer)
      throw new Error("GitHub GraphQL error");
    const viewer = data.data.viewer;

    if (readDiscussions) {
      discussionsAfter = readPage(
        viewer.discussions,
        discussionsSeen,
        (node) => {
          if (inWindow(node)) metrics.discussionsStarted += 1;
        },
        from
      );
      readDiscussions = discussionsAfter !== null;
    }
    if (readComments) {
      // GitHub does not expose ordering on this connection.
      commentsAfter = readPage(viewer.comments, commentsSeen, (node) => {
        if (!inWindow(node)) return;
        metrics.commentsPosted += 1;
        if (node.isAnswer) metrics.acceptedAnswers += 1;
      });
      readComments = commentsAfter !== null;
    }
    if (!readDiscussions && !readComments) return metrics;
  }
  throw new Error("GitHub discussion pagination limit exceeded");
}

async function fetchDiscussionsMetrics(
  token: string,
  days: number,
  cacheContext: { bypass: boolean; userId: string }
): Promise<DiscussionsMetrics> {
  const key = metricsCacheKey(cacheContext.userId, "discussions", {
    days,
    version: 2,
  });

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
      return countDiscussions(token, days);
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
