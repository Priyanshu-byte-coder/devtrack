import { resolveAppUser } from "@/lib/resolve-user";
import { loadStreakSettings } from "@/lib/streak-data";
import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { GITHUB_API, GitHubCommitSearchItem } from "@/lib/github";
import {
  cacheDelete,
  isMetricsCacheBypassed,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { languageSharesByCommits } from "@/lib/language-shares";
import {
  calculateLongestStreak,
  calculatePersonality,
  getCommitLocalHour,
  getDailyLevels,
  getHourCounts,
  getMonthlyContributions,
  getMostProductiveMonth,
  getPeakCodingHour,
  getWeekdayContributions,
  getYearRange,
} from "@/lib/wrapped";

export const dynamic = "force-dynamic";

interface GitHubSearchResponse {
  total_count: number;
  incomplete_results: boolean;
  items: GitHubCommitSearchItem[];
}

interface YearQueryResult {
  user: {
    contributionsCollection: {
      totalCommitContributions: number;
      totalPullRequestContributions?: number;
      totalRepositoriesWithContributedCommits?: number;
      contributionCalendar: {
        weeks: Array<{
          contributionDays: Array<{ date: string; contributionCount: number }>;
        }>;
      };
      commitContributionsByRepository: Array<{
        contributions: { totalCount: number };
        repository: {
          nameWithOwner: string;
          isPrivate: boolean;
          languages: {
            edges: Array<{ size: number; node: { name: string } }>;
          };
        };
      }>;
    };
  } | null;
  merged: { issueCount: number };
}

const MAX_WRAPPED_REPOSITORIES = 10;

// Everything but the coding clock in one request: the year's calendar,
// commit total, top repositories with their languages and merged PRs. It used
// to take ten pages of commit search plus a request per repository.
const YEAR_QUERY = `
query YearInCode($login: String!, $from: DateTime!, $to: DateTime!, $merged: String!) {
  user(login: $login) {
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      totalPullRequestContributions
      totalRepositoriesWithContributedCommits
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
      commitContributionsByRepository(maxRepositories: 10) {
        contributions { totalCount }
        repository {
          nameWithOwner
          isPrivate
          languages(first: 5, orderBy: { field: SIZE, direction: DESC }) {
            edges { size node { name } }
          }
        }
      }
    }
  }
  merged: search(query: $merged, type: ISSUE, first: 1) { issueCount }
}`;

// A past year never changes; the current one is fine a few hours stale.
const PAST_YEAR_TTL_SECONDS = 7 * 24 * 60 * 60;
const CURRENT_YEAR_TTL_SECONDS = 6 * 60 * 60;

function getRequestedYear(req: NextRequest) {
  const now = new Date();
  const currentYear = now.getFullYear();
  const rawYear = req.nextUrl.searchParams.get("year");

  if (!rawYear || !rawYear.trim()) {
    return currentYear;
  }

  const parsed = Number(rawYear);
  if (!Number.isInteger(parsed)) {
    return currentYear;
  }

  return Math.min(currentYear, Math.max(2008, parsed));
}

async function fetchYearSummary(
  token: string,
  githubLogin: string,
  start: Date,
  end: Date,
  startDate: string,
  endDate: string
) {
  const res = await githubRequest("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: YEAR_QUERY,
      variables: {
        login: githubLogin,
        from: start.toISOString(),
        to: end.toISOString(),
        merged: `type:pr author:${githubLogin} merged:${startDate}..${endDate}`,
      },
    }),
  });
  if (!res.ok) throw new Error(`GitHub GraphQL failed: ${res.status}`);
  const json = (await res.json()) as { data?: YearQueryResult };
  const collection = json.data?.user?.contributionsCollection;
  if (!collection) throw new Error("GitHub returned no contribution data");

  const contributionsByDate: Record<string, number> = {};
  for (const week of collection.contributionCalendar.weeks)
    for (const day of week.contributionDays)
      if (day.date >= startDate && day.date <= endDate)
        contributionsByDate[day.date] = day.contributionCount;

  const repos = collection.commitContributionsByRepository;
  const totalRepos = collection.totalRepositoriesWithContributedCommits;
  const reposSampled =
    typeof totalRepos === "number"
      ? totalRepos > repos.length
      : repos.length >= MAX_WRAPPED_REPOSITORIES;
  // Weighted by the user's commits to each repository, not by how big the
  // repositories are.
  const languages = languageSharesByCommits(
    repos.map(({ contributions, repository }) => ({
      commits: contributions.totalCount,
      languages: Object.fromEntries(
        repository.languages.edges.map((edge) => [edge.node.name, edge.size])
      ),
    }))
  );

  // The recap is made to be shared, so it never names a private repository.
  const topPublic = repos
    .filter((r) => !r.repository.isPrivate)
    .sort((a, b) => b.contributions.totalCount - a.contributions.totalCount)[0];

  return {
    totalCommits: collection.totalCommitContributions,
    contributionsByDate,
    // Up to five; the 4th and 5th only when they round to a visible share.
    topLanguages: languages
      .slice(0, 5)
      .filter((language, rank) => rank < 3 || language.percentage > 0),
    mostContributedRepo: topPublic
      ? {
          name: topPublic.repository.nameWithOwner,
          commits: topPublic.contributions.totalCount,
        }
      : { name: "No public repository", commits: 0 },
    prsMerged: json.data?.merged.issueCount ?? 0,
    // PRs opened in the year, merged or not.
    prsOpened: collection.totalPullRequestContributions ?? 0,
    reposSampled,
  };
}

/**
 * Hours only come from commit timestamps: one page of the latest commits,
 * read on each author's own clock rather than the server's.
 */
async function fetchCommitHours(
  token: string,
  githubLogin: string,
  startDate: string,
  endDate: string
): Promise<{ hours: number[]; sampled: boolean; failed?: boolean }> {
  const searchUrl = new URL(`${GITHUB_API}/search/commits`);
  searchUrl.searchParams.set(
    "q",
    `author:${githubLogin} author-date:${startDate}..${endDate}`
  );
  searchUrl.searchParams.set("per_page", "100");
  searchUrl.searchParams.set("sort", "author-date");
  searchUrl.searchParams.set("order", "desc");

  try {
    const res = await githubRequest(searchUrl.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      },
    });
    if (!res.ok) return { hours: [], sampled: true, failed: true };
    const data = (await res.json()) as GitHubSearchResponse;
    const hours = data.items
      .map((item) => getCommitLocalHour(item.commit.author.date))
      .filter((hour): hour is number => hour !== null);
    return {
      hours,
      sampled: data.incomplete_results || data.total_count > data.items.length,
    };
  } catch {
    // The coding clock is a nice-to-have; the recap renders without it.
    return { hours: [], sampled: true, failed: true };
  }
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const year = getRequestedYear(req);
  const {
    start,
    end,
    startDate,
    endDate,
    partial: isYearInProgress,
  } = getYearRange(year);

  const userId = session.githubId ?? session.githubLogin;
  const user = session.githubId
    ? await resolveAppUser(session.githubId, session.githubLogin)
    : null;
  const settings = await loadStreakSettings(
    user?.id ?? null,
    req.nextUrl.searchParams.get("timezone") ?? req.headers.get("X-Timezone")
  );
  if (!settings) {
    return Response.json({ error: "Invalid timezone" }, { status: 400 });
  }

  const { timeZone } = settings;
  const freezes = Array.from(settings.freezeDates)
    .filter((day) => day >= startDate && day <= endDate)
    .sort();
  const key = metricsCacheKey(userId, "wrapped", {
    year,
    timeZone,
    freezes: freezes.join(","),
    v: 4,
  });

  // Set when the coding clock could not be read, so that recap is not kept.
  let hoursFailed = false;

  try {
    const stats = await withMetricsCache(
      {
        bypass: isMetricsCacheBypassed(req),
        key,
        ttlSeconds: isYearInProgress
          ? CURRENT_YEAR_TTL_SECONDS
          : PAST_YEAR_TTL_SECONDS,
      },
      async () => {
        const [summary, hoursResult] = await Promise.all([
          fetchYearSummary(
            session.accessToken!,
            session.githubLogin!,
            start,
            end,
            startDate,
            endDate
          ),
          fetchCommitHours(
            session.accessToken!,
            session.githubLogin!,
            startDate,
            endDate
          ),
        ]);
        hoursFailed = Boolean(hoursResult.failed);
        const {
          contributionsByDate,
          totalCommits,
          prsMerged,
          prsOpened,
          reposSampled,
        } = summary;
        const activeDays = Object.values(contributionsByDate).filter(
          (count) => count > 0
        ).length;
        const longestStreak = calculateLongestStreak(
          contributionsByDate,
          timeZone,
          new Set(freezes)
        );
        const peakCodingHour = getPeakCodingHour(hoursResult.hours);

        const sampledMetrics: string[] = [];
        if (reposSampled) {
          sampledMetrics.push("topLanguages", "mostContributedRepo");
        }
        if (hoursResult.sampled) {
          sampledMetrics.push("peakCodingHour");
        }
        const partial = isYearInProgress || sampledMetrics.length > 0;
        const partialReason =
          sampledMetrics.length > 0
            ? `Sampled figures (${sampledMetrics.join(", ")}) reflect a subset of the year's activity.`
            : undefined;

        return {
          year,
          username: session.githubLogin!,
          totalCommits,
          activeDays,
          longestStreak,
          mostProductiveMonth: getMostProductiveMonth(contributionsByDate),
          topLanguages: summary.topLanguages,
          prsMerged,
          mostContributedRepo: summary.mostContributedRepo,
          peakCodingHour,
          personality: calculatePersonality(
            contributionsByDate,
            totalCommits,
            prsOpened,
            peakCodingHour,
            longestStreak,
            activeDays
          ),
          monthlyContributions: getMonthlyContributions(contributionsByDate),
          weekdayContributions: getWeekdayContributions(contributionsByDate),
          hourCounts: getHourCounts(hoursResult.hours),
          dailyLevels: getDailyLevels(contributionsByDate, startDate, endDate),
          generatedAt: new Date().toISOString(),
          partial,
          ...(partialReason ? { partialReason, sampledMetrics } : {}),
        };
      }
    );

    // Show the recap either way, but let the next visit try the clock again.
    if (hoursFailed) await cacheDelete(key);

    return Response.json(stats);
  } catch (e) {
    const githubLimit = githubRateLimitResponse(e);
    if (githubLimit) return githubLimit;

    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
