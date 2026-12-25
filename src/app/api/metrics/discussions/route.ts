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

interface DiscussionsMetrics {
  discussionsStarted: number;
  acceptedAnswers: number;
  commentsPosted: number;
}

interface PageInfo {
  hasNextPage?: boolean;
  endCursor?: string | null;
  hasPreviousPage?: boolean;
  startCursor?: string | null;
}

interface DiscussionNode {
  createdAt?: string | null;
}

interface DiscussionCommentNode {
  createdAt?: string | null;
  isAnswer?: boolean | null;
}

interface DiscussionsConnection {
  pageInfo?: PageInfo | null;
  nodes?: Array<DiscussionNode | null> | null;
}

interface DiscussionCommentsConnection {
  pageInfo?: PageInfo | null;
  nodes?: Array<DiscussionCommentNode | null> | null;
}

interface DiscussionsInitialData {
  viewer?: {
    repositoryDiscussions?: DiscussionsConnection | null;
    repositoryDiscussionComments?: DiscussionCommentsConnection | null;
  } | null;
}

interface DiscussionsPageData {
  viewer?: {
    repositoryDiscussions?: DiscussionsConnection | null;
  } | null;
}

interface DiscussionCommentsPageData {
  viewer?: {
    repositoryDiscussionComments?: DiscussionCommentsConnection | null;
  } | null;
}

const DISCUSSIONS_PAGE_SIZE = 100;
const MAX_DISCUSSION_SCAN_PAGES = 20;

const DISCUSSIONS_INITIAL_QUERY = `
  query DiscussionsMetricsInitial {
    viewer {
      repositoryDiscussions(
        first: ${DISCUSSIONS_PAGE_SIZE}
        orderBy: { field: CREATED_AT, direction: DESC }
      ) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          createdAt
        }
      }
      repositoryDiscussionComments(last: ${DISCUSSIONS_PAGE_SIZE}) {
        pageInfo {
          hasPreviousPage
          startCursor
        }
        nodes {
          createdAt
          isAnswer
        }
      }
    }
  }
`;

const DISCUSSIONS_PAGE_QUERY = `
  query DiscussionsMetricsPage($after: String!) {
    viewer {
      repositoryDiscussions(
        first: ${DISCUSSIONS_PAGE_SIZE}
        after: $after
        orderBy: { field: CREATED_AT, direction: DESC }
      ) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          createdAt
        }
      }
    }
  }
`;

const DISCUSSION_COMMENTS_PAGE_QUERY = `
  query DiscussionCommentsMetricsPage($before: String!) {
    viewer {
      repositoryDiscussionComments(
        last: ${DISCUSSIONS_PAGE_SIZE}
        before: $before
      ) {
        pageInfo {
          hasPreviousPage
          startCursor
        }
        nodes {
          createdAt
          isAnswer
        }
      }
    }
  }
`;

function getWindowBounds(days: number) {
  const toMs = Date.now();
  const fromMs = toMs - days * 24 * 60 * 60 * 1000;
  return { fromMs, toMs };
}

async function postDiscussionsGraphQL<T>(
  token: string,
  query: string,
  variables?: Record<string, unknown>
): Promise<T> {
  const response = await githubRequest("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(variables ? { query, variables } : { query }),
    cache: "no-store",
  });

  if (!response.ok) {
    if (response.status === 401) throw new GitHubAuthError();
    throwIfGitHubRateLimited(response);
    throw new Error("GitHub API error");
  }

  const payload = (await response.json()) as {
    data?: T;
    errors?: Array<{ message?: string }>;
  };

  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    const message = payload.errors
      .map((err) => err?.message ?? "GraphQL error")
      .join("; ");
    throw new Error(`GitHub GraphQL error: ${message}`);
  }

  if (!payload.data) {
    throw new Error("GitHub returned incomplete discussion data");
  }

  return payload.data;
}

async function countDiscussionsInWindow(
  token: string,
  firstPage: DiscussionsConnection | null | undefined,
  fromMs: number,
  toMs: number
): Promise<number> {
  let discussionsStarted = 0;
  let page = firstPage;
  let pagesScanned = 1;
  let previousCursor: string | null = null;

  while (true) {
    if (
      !page ||
      !page.pageInfo ||
      !Array.isArray(page.nodes) ||
      typeof page.pageInfo.hasNextPage !== "boolean"
    ) {
      throw new Error("Incomplete GitHub discussions response");
    }

    let reachedWindowStart = false;
    for (const node of page.nodes) {
      if (!node || typeof node.createdAt !== "string") {
        throw new Error("Invalid GitHub discussion node");
      }
      const ts = Date.parse(node.createdAt);
      if (Number.isNaN(ts)) {
        throw new Error("Invalid GitHub discussion timestamp");
      }
      if (ts >= fromMs && ts <= toMs) {
        discussionsStarted += 1;
      } else if (ts < fromMs) {
        reachedWindowStart = true;
      }
    }

    if (reachedWindowStart || !page.pageInfo.hasNextPage) {
      return discussionsStarted;
    }

    const nextCursor = page.pageInfo.endCursor;
    if (
      !nextCursor ||
      nextCursor === previousCursor ||
      page.nodes.length === 0 ||
      pagesScanned >= MAX_DISCUSSION_SCAN_PAGES
    ) {
      throw new Error("Incomplete GitHub discussions scan");
    }

    previousCursor = nextCursor;
    pagesScanned += 1;
    const nextData = await postDiscussionsGraphQL<DiscussionsPageData>(
      token,
      DISCUSSIONS_PAGE_QUERY,
      { after: nextCursor }
    );
    page = nextData.viewer?.repositoryDiscussions;
  }
}

async function countDiscussionCommentsInWindow(
  token: string,
  firstPage: DiscussionCommentsConnection | null | undefined,
  fromMs: number,
  toMs: number
): Promise<{ commentsPosted: number; acceptedAnswers: number }> {
  let commentsPosted = 0;
  let acceptedAnswers = 0;
  let page = firstPage;
  let pagesScanned = 1;
  let previousCursor: string | null = null;

  while (true) {
    if (
      !page ||
      !page.pageInfo ||
      !Array.isArray(page.nodes) ||
      typeof page.pageInfo.hasPreviousPage !== "boolean"
    ) {
      throw new Error("Incomplete GitHub discussion comments response");
    }

    let allBeforeWindow = page.nodes.length > 0;
    for (const node of page.nodes) {
      if (!node || typeof node.createdAt !== "string") {
        throw new Error("Invalid GitHub discussion comment node");
      }
      const ts = Date.parse(node.createdAt);
      if (Number.isNaN(ts)) {
        throw new Error("Invalid GitHub discussion comment timestamp");
      }
      if (ts >= fromMs) {
        allBeforeWindow = false;
      }
      if (ts >= fromMs && ts <= toMs) {
        commentsPosted += 1;
        if (node.isAnswer === true) {
          acceptedAnswers += 1;
        }
      }
    }

    if (allBeforeWindow || !page.pageInfo.hasPreviousPage) {
      return { commentsPosted, acceptedAnswers };
    }

    const nextCursor = page.pageInfo.startCursor;
    if (
      !nextCursor ||
      nextCursor === previousCursor ||
      page.nodes.length === 0 ||
      pagesScanned >= MAX_DISCUSSION_SCAN_PAGES
    ) {
      throw new Error("Incomplete GitHub discussion comments scan");
    }

    previousCursor = nextCursor;
    pagesScanned += 1;
    const nextData = await postDiscussionsGraphQL<DiscussionCommentsPageData>(
      token,
      DISCUSSION_COMMENTS_PAGE_QUERY,
      { before: nextCursor }
    );
    page = nextData.viewer?.repositoryDiscussionComments;
  }
}

async function fetchDiscussionsMetrics(
  token: string,
  days: number,
  cacheContext: { bypass: boolean; userId: string }
): Promise<DiscussionsMetrics> {
  const key = metricsCacheKey(cacheContext.userId, "discussions", {
    days,
    v: 2,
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
      const { fromMs, toMs } = getWindowBounds(days);
      const initialData = await postDiscussionsGraphQL<DiscussionsInitialData>(
        token,
        DISCUSSIONS_INITIAL_QUERY
      );
      const viewer = initialData.viewer;
      if (!viewer) {
        throw new Error("GitHub returned incomplete discussion data");
      }

      const discussionsStarted = await countDiscussionsInWindow(
        token,
        viewer.repositoryDiscussions,
        fromMs,
        toMs
      );
      const { commentsPosted, acceptedAnswers } =
        await countDiscussionCommentsInWindow(
          token,
          viewer.repositoryDiscussionComments,
          fromMs,
          toMs
        );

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
