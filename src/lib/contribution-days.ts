/**
 * The days a member's streak is counted from, the way the leaderboard counts
 * them: days on GitHub's contribution calendar (commits, pull requests,
 * reviews, issues), minus days whose only contributions were commits to the
 * profile README repo (see profileReadmeCommits). One GraphQL request covers
 * the whole year, so the data is never cut short like commit search was.
 *
 * The badge, public profile, weekly digest, Discord and dashboard all read
 * their streak from here, so they agree with the leaderboard (#5048).
 */
import { githubRequest } from "@/lib/github-request";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import { GitHubAuthError } from "@/lib/github-fetch";
import { resolveServerGitHubToken } from "@/lib/github-app";
import {
  profileReadmeCommits,
  type RepoCommitContributions,
} from "@/lib/leaderboard";
import {
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import type { ActiveDates } from "@/lib/streak-data";

// Same shape and start as the leaderboard's `year` collection.
export const CONTRIBUTION_DAYS_QUERY = `
query StreakDays($login: String!, $yearAgo: DateTime!, $to: DateTime!) {
  user(login: $login) {
    year: contributionsCollection(from: $yearAgo, to: $to) {
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
      commitContributionsByRepository(maxRepositories: 10) {
        repository { nameWithOwner }
        contributions(first: 100, orderBy: { field: OCCURRED_AT, direction: DESC }) {
          totalCount
          nodes { occurredAt commitCount }
        }
      }
    }
  }
}`;

// UTC+14 is the time zone furthest ahead of UTC.
const MAX_UTC_OFFSET_MS = 14 * 3_600_000;

export interface ContributionYear {
  contributionCalendar: {
    weeks: Array<{
      contributionDays: Array<{ date: string; contributionCount: number }>;
    }>;
  };
  commitContributionsByRepository?: RepoCommitContributions[];
}

/** Calendar days that had more than profile README commits on them. */
export function activeContributionDays(
  login: string,
  year: ContributionYear
): string[] {
  const readmeByDay = profileReadmeCommits(
    login,
    year.commitContributionsByRepository
  );
  return year.contributionCalendar.weeks
    .flatMap((week) => week.contributionDays)
    .filter((day) => day.contributionCount > (readmeByDay.get(day.date) ?? 0))
    .map((day) => day.date);
}

type StoredDays = {
  dates: string[];
  complete: boolean;
  partialReason?: string;
};

async function requestContributionDays(
  login: string,
  token: string
): Promise<StoredDays> {
  const res = await githubRequest("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: CONTRIBUTION_DAYS_QUERY,
      variables: {
        login,
        yearAgo: new Date(Date.now() - 365 * 86_400_000).toISOString(),
        // Without `to`, GitHub stops at today's UTC date and leaves out
        // commits made on a local date that is already a day ahead.
        to: new Date(Date.now() + MAX_UTC_OFFSET_MS).toISOString(),
      },
    }),
  });
  // A revoked or expired token is not a server failure: the metric routes
  // answer it with 401 token_expired so the client can offer a reconnect.
  if (res.status === 401) throw new GitHubAuthError();
  if (!res.ok) throw new Error(`Contribution days failed: ${res.status}`);
  const json = (await res.json()) as {
    data?: { user: { year: ContributionYear } | null } | null;
    errors?: Array<{ type?: string; message?: string }>;
  };
  // GraphQL reports its own rate limit with a 200 and an error.
  if (json.errors?.some((e) => e.type === "RATE_LIMITED"))
    throw new GitHubRateLimitError(null);
  const year = json.data?.user?.year;
  if (!year)
    throw new Error(
      `Contribution days unavailable: ${json.errors?.[0]?.message ?? "no user"}`
    );
  return { dates: activeContributionDays(login, year), complete: true };
}

const NO_TOKEN_REASON =
  "Streaks need GitHub contribution data, which needs a server GitHub token";

async function loadContributionDays(
  login: string,
  cacheScope: string,
  bypass: boolean,
  getToken: () => Promise<string | undefined>
): Promise<ActiveDates> {
  // Calendar dates don't depend on the viewer's timezone, so one entry per
  // login and token holder serves every surface.
  const key = metricsCacheKey(cacheScope, "streak", {
    githubLogin: login.toLowerCase(),
    source: "calendar",
  });
  const stored = await withMetricsCache<StoredDays>(
    {
      bypass,
      key,
      // Nothing to count without a token: ask again next time.
      ttlSeconds: (fresh) =>
        fresh.complete ? METRICS_CACHE_TTL_SECONDS.streak : 0,
    },
    async () => {
      const token = await getToken();
      if (!token)
        return { dates: [], complete: false, partialReason: NO_TOKEN_REASON };
      return requestContributionDays(login, token);
    }
  );
  return Object.assign(new Set(stored.dates), {
    complete: stored.complete,
    partialReason: stored.partialReason,
  });
}

/**
 * Active days as anyone can see them, with the server token: what the badge,
 * public profile, digest and Discord count. One cache entry per login.
 */
export function fetchPublicContributionDays(
  login: string,
  { bypass = false }: { bypass?: boolean } = {}
): Promise<ActiveDates> {
  return loadContributionDays(
    login,
    `public-login:${login.toLowerCase()}`,
    bypass,
    resolveServerGitHubToken
  );
}

/**
 * Active days with the member's own token, for their dashboard. GitHub's
 * calendar then also counts the private contributions that token can see.
 */
export function fetchContributionDays(
  login: string,
  token: string,
  context: { bypass: boolean; userId: string }
): Promise<ActiveDates> {
  return loadContributionDays(login, context.userId, context.bypass, () =>
    Promise.resolve(token)
  );
}
