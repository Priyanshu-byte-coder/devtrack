import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  isMetricsCacheBypassed,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { githubGraphQL } from "@/lib/github-fetch";
import { computeHealthScore } from "@/lib/repo-health";
import { LANGUAGE_COLORS } from "@/lib/language-colors";
import { RepoAnalyticsResponse } from "@/lib/repo-analytics-types";
import { isSafeUrl } from "@/lib/ssrf-protection";
import { parseRepoParam } from "@/lib/repo-analytics-utils";

export const dynamic = "force-dynamic";
const GITHUB_API = "https://api.github.com";

const OPEN_ISSUES_QUERY = `
  query OpenIssues($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      issues(states: OPEN) { totalCount }
    }
  }
`;

const COLORS = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
];

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const accessToken = session.accessToken;
  const rawRepo = req.nextUrl.searchParams.get("repo");
  if (!rawRepo) {
    return Response.json({ error: "Missing repo parameter" }, { status: 400 });
  }

  const parsed = parseRepoParam(rawRepo);
  if (!parsed) {
    return Response.json(
      {
        error:
          "Invalid repo parameter. Expected format: owner/repo (e.g. octocat/Hello-World)",
      },
      { status: 400 }
    );
  }

  const { owner, repo } = parsed;
  const safeRepoPath = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  const repoUrl = `${GITHUB_API}/repos/${safeRepoPath}`;
  let urlSafe = false;
  try {
    urlSafe = await isSafeUrl(repoUrl);
  } catch {
    urlSafe = false;
  }
  if (!urlSafe) {
    return Response.json({ error: "Invalid repository URL" }, { status: 400 });
  }

  const bypass = isMetricsCacheBypassed(req);
  const key = metricsCacheKey(
    session.githubId ?? session.githubLogin,
    `repo-analytics-${owner}/${repo}` as any,
    { weeks: 12, v: 2 }
  );

  try {
    let secondaryFailed = false;
    const data = await withMetricsCache(
      {
        bypass,
        key,
        // The sheet asks the reader to check back in a minute while GitHub is
        // still computing, so that placeholder must not be kept for the hour.
        // Transient secondary failures use the same short TTL so empty or zero
        // fallback data is not cached for an hour either.
        ttlSeconds: (data: RepoAnalyticsResponse) =>
          secondaryFailed ||
          data.statsBuilding ||
          data.overview.openIssues === null
            ? 30
            : 60 * 60,
      },
      async () => {
        const repoRes = await githubRequest(repoUrl, {
          headers: {
            Authorization: `Bearer ${session.accessToken}`,
            Accept: "application/vnd.github+json",
          },
          cache: "no-store",
        });
        if (!repoRes.ok) throw new Error("API error fetching repo overview");
        const repoData = await repoRes.json();
        const issueData = await githubGraphQL<{
          repository: { issues: { totalCount: number } } | null;
        }>(OPEN_ISSUES_QUERY, accessToken, { owner, name: repo }).catch(
          () => null
        );
        const count = issueData?.repository?.issues?.totalCount;
        const openIssues =
          typeof count === "number" && Number.isSafeInteger(count) && count >= 0
            ? count
            : null;

        const contribRes = await githubRequest(
          `${GITHUB_API}/repos/${safeRepoPath}/contributors?per_page=10`,
          {
            headers: {
              Authorization: `Bearer ${session.accessToken}`,
              Accept: "application/vnd.github+json",
            },
            cache: "no-store",
          }
        );
        if (!contribRes.ok) secondaryFailed = true;
        const contribData = contribRes.ok ? await contribRes.json() : [];

        const langRes = await githubRequest(
          `${GITHUB_API}/repos/${safeRepoPath}/languages`,
          {
            headers: {
              Authorization: `Bearer ${session.accessToken}`,
              Accept: "application/vnd.github+json",
            },
            cache: "no-store",
          }
        );
        if (!langRes.ok) secondaryFailed = true;
        const langData = langRes.ok ? await langRes.json() : {};

        const totalBytes = Object.values(langData).reduce(
          (a: any, b: any) => a + b,
          0
        ) as number;
        const languageBreakdown = Object.entries(langData)
          .map(([name, bytes]: [string, any], index) => ({
            name,
            percentage:
              totalBytes > 0 ? Math.round((bytes / totalBytes) * 100) : 0,
            color: LANGUAGE_COLORS[name] ?? COLORS[index % COLORS.length],
          }))
          .sort((a, b) => b.percentage - a.percentage);

        const primaryStack = languageBreakdown.slice(0, 3).map((l) => l.name);

        const activityRes = await githubRequest(
          `${GITHUB_API}/repos/${safeRepoPath}/stats/commit_activity`,
          {
            headers: {
              Authorization: `Bearer ${session.accessToken}`,
              Accept: "application/vnd.github+json",
            },
            cache: "no-store",
          }
        );

        let timeline: { date: string; events: number }[] = [];
        let statsBuilding = false;

        if (activityRes.status === 202) {
          // GitHub is computing stats asynchronously; surface this to the caller
          statsBuilding = true;
        } else if (activityRes.ok) {
          const activityData = await activityRes.json();
          if (Array.isArray(activityData) && activityData.length > 0) {
            // The last 12 weeks of commits. `week` is a Unix timestamp (seconds)
            // for the Sunday that starts each bucket.
            for (const week of activityData.slice(-12) as Array<{
              week: number;
              total: number;
            }>) {
              timeline.push({
                date: new Date(week.week * 1000).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  timeZone: "UTC",
                }),
                events: week.total ?? 0,
              });
            }
          }
        } else {
          secondaryFailed = true;
        }

        if (timeline.length === 0) {
          for (let i = 6; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            timeline.push({
              date: d.toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              }),
              events: 0,
            });
          }
        }

        // Unmeasured signals stay null so they are excluded from the score
        // instead of presented as measured values (see repo-health route).
        // commitFrequency is calibrated for 30 days, so only the last four
        // weekly buckets count, not the whole 12-week timeline.
        const pushedAt = Date.parse(repoData.pushed_at ?? "");
        const healthSignals = {
          commitFrequency: timeline
            .slice(-4)
            .reduce((a, b) => a + b.events, 0),
          prMergeRate: null,
          avgPrOpenTimeHours: null,
          openIssuesCount: openIssues ?? repoData.open_issues_count ?? 0,
          daysSinceLastCommit: Number.isFinite(pushedAt)
            ? Math.max(0, Math.floor((Date.now() - pushedAt) / 86_400_000))
            : 9999,
          contributorCount: null,
          documentationScore: null,
        };

        const health = computeHealthScore(repoData.name, healthSignals);

        // Fetch PR activity for this repo (Issue 1: top repos by PR activity)
        const prRes = await githubRequest(
          `${GITHUB_API}/repos/${safeRepoPath}/pulls?state=all&per_page=1`,
          {
            headers: {
              Authorization: `Bearer ${session.accessToken}`,
              Accept: "application/vnd.github+json",
            },
            cache: "no-store",
          }
        );
        if (!prRes.ok) secondaryFailed = true;
        const prLinkHeader = prRes.headers.get("link") ?? "";
        const prLastMatch = prLinkHeader.match(/page=(\d+)>; rel="last"/);
        let totalPrs = 0;
        if (prLastMatch) {
          totalPrs = parseInt(prLastMatch[1], 10);
        } else if (prRes.ok) {
          // No rel="last" link means at most one page. An empty list (no
          // Link header) must report 0, not 1.
          const prData = await prRes.json().catch(() => []);
          totalPrs = Array.isArray(prData) ? prData.length : 0;
        }

        const result: RepoAnalyticsResponse = {
          overview: {
            description: repoData.description,
            stars: repoData.stargazers_count,
            forks: repoData.forks_count,
            openIssues,
            watchers:
              repoData.subscribers_count || repoData.watchers_count || 0,
            license: repoData.license?.name || "No License",
            defaultBranch: repoData.default_branch,
            createdAt: repoData.created_at,
            updatedAt: repoData.updated_at,
          },
          contributors: Array.isArray(contribData)
            ? contribData.map((c: any) => ({
                login: c.login,
                avatarUrl: c.avatar_url,
                contributions: c.contributions,
              }))
            : [],
          timeline,
          health,
          primaryStack,
          languageBreakdown,
          prActivity: { total: totalPrs },
          ...(statsBuilding ? { statsBuilding: true } : {}),
        };

        return result;
      }
    );

    return Response.json(data);
  } catch (error) {
    const githubLimit = githubRateLimitResponse(error);
    if (githubLimit) return githubLimit;

    console.error(error);
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
