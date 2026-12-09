import { githubRequest } from "@/lib/github-request";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { GITHUB_API } from "@/lib/github";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";

export const dynamic = "force-dynamic";

export interface CommunityEngagementScore {
  total: number; // 0-100
  breakdown: {
    reviews: { count: number; points: number };
    issuesOpened: { count: number; points: number };
    issuesClosed: { count: number; points: number };
    discussions: { count: number; points: number };
    openSourcePrs: { count: number; points: number };
    documentationPrs: { count: number; points: number };
  };
  label: "Newcomer" | "Contributor" | "Collaborator" | "Community Champion";
}

const DISCUSSIONS_QUERY = `
  query CommunityEngagementDiscussions($from: DateTime!, $to: DateTime!) {
    viewer {
      contributionsCollection(from: $from, to: $to) {
        totalDiscussionContributions
        totalDiscussionCommentContributions
      }
    }
  }
`;

const REVIEWS_QUERY = `
  query CommunityEngagementReviews($from: DateTime!, $to: DateTime!) {
    viewer {
      contributionsCollection(from: $from, to: $to) {
        totalPullRequestReviewContributions
      }
    }
  }
`;

interface ClosedIssue {
  closed_by?: { login?: string } | null;
}

interface ClosedIssueSearchResult {
  total_count?: number;
  items?: ClosedIssue[];
}

async function countIssuesClosedByUser(
  firstPage: PromiseSettledResult<Response>,
  githubLogin: string,
  since: string,
  headers: Record<string, string>
): Promise<number> {
  if (firstPage.status !== "fulfilled" || !firstPage.value.ok) return 0;

  try {
    const { total_count = 0, items = [] } =
      (await firstPage.value.json()) as ClosedIssueSearchResult;
    if (!Array.isArray(items)) return 0;

    const matchesUser = (issue: ClosedIssue) =>
      issue.closed_by?.login?.toLowerCase() === githubLogin.toLowerCase();
    let count = items.filter(matchesUser).length;

    // Search returns at most 100 issues per page and caps results at 1,000.
    const pageCount = Math.min(Math.ceil(total_count / 100), 10);
    for (let page = 2; page <= pageCount; page += 1) {
      const response = await githubRequest(
        `${GITHUB_API}/search/issues?q=type:issue+state:closed+closed:>=${since}&per_page=100&page=${page}`,
        { headers, cache: "no-store" }
      );
      if (!response.ok) return 0;

      const { items: pageItems = [] } =
        (await response.json()) as ClosedIssueSearchResult;
      if (!Array.isArray(pageItems)) return 0;
      count += pageItems.filter(matchesUser).length;
    }

    return count;
  } catch {
    // Do not publish a partial count if a later search page fails.
    return 0;
  }
}

function scoreLabel(total: number): CommunityEngagementScore["label"] {
  if (total >= 75) return "Community Champion";
  if (total >= 50) return "Collaborator";
  if (total >= 25) return "Contributor";
  return "Newcomer";
}

async function fetchDiscussionCount(
  token: string,
  from: string,
  to: string
): Promise<number> {
  try {
    const response = await githubRequest("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        query: DISCUSSIONS_QUERY,
        variables: { from, to },
      }),
      cache: "no-store",
    });

    if (!response.ok) return 0;

    const json = (await response.json()) as {
      data?: {
        viewer?: {
          contributionsCollection?: {
            totalDiscussionContributions?: number | null;
            totalDiscussionCommentContributions?: number | null;
          } | null;
        } | null;
      };
      errors?: Array<{ message?: string }>;
    };

    if (json.errors?.length) return 0;

    const collection = json.data?.viewer?.contributionsCollection;
    if (!collection) return 0;

    return (
      (collection.totalDiscussionContributions ?? 0) +
      (collection.totalDiscussionCommentContributions ?? 0)
    );
  } catch {
    return 0;
  }
}

async function fetchReviewCount(
  token: string,
  from: string,
  to: string
): Promise<number> {
  try {
    // PR search's `updated` filter dates the PR, not the user's review.
    const response = await githubRequest("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ query: REVIEWS_QUERY, variables: { from, to } }),
      cache: "no-store",
    });
    if (!response.ok) return 0;

    const json = (await response.json()) as {
      data?: {
        viewer?: {
          contributionsCollection?: {
            totalPullRequestReviewContributions?: number | null;
          } | null;
        } | null;
      };
      errors?: Array<{ message?: string }>;
    };
    if (json.errors?.length) return 0;

    return (
      json.data?.viewer?.contributionsCollection
        ?.totalPullRequestReviewContributions ?? 0
    );
  } catch {
    return 0;
  }
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const since = new Date();
  since.setDate(since.getDate() - 30);
  const sinceStr = since.toISOString().slice(0, 10);
  const fromIso = since.toISOString();
  const toIso = new Date().toISOString();

  const key = metricsCacheKey(
    session.githubId ?? session.githubLogin,
    "community-engagement" as any,
    { since: sinceStr }
  );
  const bypass = isMetricsCacheBypassed(req);

  const data = await withMetricsCache(
    { bypass, key, ttlSeconds: METRICS_CACHE_TTL_SECONDS.contributions },
    async () => {
      const headers = {
        Authorization: `Bearer ${session.accessToken}`,
        Accept: "application/vnd.github+json",
      };

      const [searchResults, discussions, reviews] = await Promise.all([
        Promise.allSettled([
          githubRequest(
            `${GITHUB_API}/search/issues?q=author:${session.githubLogin}+type:issue+created:>=${sinceStr}&per_page=1`,
            { headers, cache: "no-store" }
          ),
          githubRequest(
            `${GITHUB_API}/search/issues?q=type:issue+state:closed+closed:>=${sinceStr}&per_page=100`,
            { headers, cache: "no-store" }
          ),
          githubRequest(
            `${GITHUB_API}/search/issues?q=author:${session.githubLogin}+type:pr+is:merged+-user:${session.githubLogin}+merged:>=${sinceStr}&per_page=1`,
            { headers, cache: "no-store" }
          ),
          githubRequest(
            `${GITHUB_API}/search/issues?q=author:${session.githubLogin}+type:pr+is:merged+label:documentation+merged:>=${sinceStr}&per_page=1`,
            { headers, cache: "no-store" }
          ),
        ]),
        fetchDiscussionCount(session.accessToken!, fromIso, toIso),
        fetchReviewCount(session.accessToken!, fromIso, toIso),
      ]);

      const [issuesOpenRes, issuesClosedRes, openSourceRes, docsRes] =
        searchResults;

      const getCount = async (r: PromiseSettledResult<Response>) => {
        if (r.status !== "fulfilled" || !r.value.ok) return 0;
        const d = (await r.value.json()) as { total_count?: number };
        return d.total_count ?? 0;
      };

      const [issuesOpened, issuesClosed, openSourcePrs, documentationPrs] =
        await Promise.all([
          getCount(issuesOpenRes),
          countIssuesClosedByUser(
            issuesClosedRes,
            session.githubLogin!,
            sinceStr,
            headers
          ),
          getCount(openSourceRes),
          getCount(docsRes),
        ]);

      // Weighted scoring (max 100)
      const reviewPoints = Math.min(reviews * 3, 30);
      const issuesOpenedPoints = Math.min(issuesOpened * 2, 15);
      const issuesClosedPoints = Math.min(issuesClosed * 3, 20);
      const discussionsPoints = Math.min(discussions * 2, 15);
      const openSourcePoints = Math.min(openSourcePrs * 5, 25);
      const documentationPoints = Math.min(documentationPrs * 5, 10);

      const total = Math.min(
        reviewPoints +
          issuesOpenedPoints +
          issuesClosedPoints +
          discussionsPoints +
          openSourcePoints +
          documentationPoints,
        100
      );

      const score: CommunityEngagementScore = {
        total,
        breakdown: {
          reviews: { count: reviews, points: reviewPoints },
          issuesOpened: { count: issuesOpened, points: issuesOpenedPoints },
          issuesClosed: { count: issuesClosed, points: issuesClosedPoints },
          discussions: { count: discussions, points: discussionsPoints },
          openSourcePrs: { count: openSourcePrs, points: openSourcePoints },
          documentationPrs: {
            count: documentationPrs,
            points: documentationPoints,
          },
        },
        label: scoreLabel(total),
      };

      return score;
    }
  );

  return Response.json(data);
}
