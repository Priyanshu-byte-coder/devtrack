import { collectGitHubSearch } from "@/lib/github-search";
import { fetchPublicContributionDays } from "@/lib/contribution-days";
import { githubRequest } from "@/lib/github-request";
import { calculateStreakFromDates } from "@/lib/streak";
import { resolveStreakTimeZone } from "@/lib/streak-timezone";
import type { GitHubAchievement } from "@/lib/github-achievements";
import { syncGitHubAchievementsForUser } from "@/lib/github-achievements";
import {
  fetchPinnedRepoDetails,
  type PinnedRepoDetails,
} from "@/lib/pinned-repos";
import { getUserByUsername, supabaseAdmin } from "@/lib/supabase";
import { resolveServerGitHubToken } from "@/lib/github-app";
import {
  PROFILE_STATS_QUERY,
  PROFILE_LANGUAGE_PAGE_QUERY,
  buildProfileStats,
  type ProfileStatsNode,
} from "@/lib/profile-stats";

const GITHUB_API = "https://api.github.com";

export interface TopRepo {
  name: string;
  commits: number;
  url: string;
}

export interface PublicLanguage {
  name: string;
  count: number;
  percentage: number;
}

export interface ContributionData {
  days: number;
  total: number;
  data: Record<string, number>;
  complete?: boolean;
  partialReason?: string;
}

export interface StreakData {
  current: number;
  longest: number;
  lastCommitDate: string | null;
  totalActiveDays: number;
  freezeDates: string[];
  complete?: boolean;
  partialReason?: string;
}

export interface WeeklyGoalProgress {
  completed: number;
  total: number;
  percentage: number;
}

export type PublicWidgetKey =
  "streak" | "contributions" | "languages" | "prs" | "opensource";

export interface PublicProfileData {
  username: string;
  bio: string | null;
  isSponsor: boolean;
  hasSponsorsListing?: boolean;
  publicGists: number;
  memberSince: string | null;
  repos: TopRepo[];
  contributions: ContributionData;
  streak: StreakData;
  topLanguages: PublicLanguage[];
  pullRequests: number;
  achievements: GitHubAchievement[];
  achievementsError?: string | null;
  spotlightRepos?: PinnedRepoDetails[];
  contributionMilestones?: { label: string; achievedAt: string | null }[];
  weeklyGoalProgress: WeeklyGoalProgress | null;
  publicWidgets: PublicWidgetKey[];
}

/** Remove disabled widget data before a public profile leaves the server. */
export function filterPublicProfileData(
  profile: PublicProfileData
): Partial<PublicProfileData> {
  const visibleProfile: Partial<PublicProfileData> = { ...profile };
  const publicWidgets = profile.publicWidgets ?? [
    "streak",
    "contributions",
    "opensource",
  ];

  if (!publicWidgets.includes("streak")) {
    delete visibleProfile.streak;
    // "100-Day Streak" and its date would still give the hidden streak away.
    delete visibleProfile.contributionMilestones;
  }
  if (!publicWidgets.includes("contributions"))
    delete visibleProfile.contributions;
  if (!publicWidgets.includes("languages")) delete visibleProfile.topLanguages;
  if (!publicWidgets.includes("prs")) delete visibleProfile.pullRequests;

  return visibleProfile;
}

async function ghFetch(url: string, token?: string): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return githubRequest(url, { headers, cache: "no-store" });
}

/**
 * Fetches the total number of public gists for a given GitHub user.
 * @param username - The GitHub username.
 * @param token - Optional GitHub personal access token.
 * @returns The number of public gists.
 */
export async function fetchPublicGists(
  username: string,
  token?: string
): Promise<number> {
  const res = await ghFetch(`${GITHUB_API}/users/${username}`, token);

  if (!res.ok) throw new Error("Public GitHub metric unavailable");

  const data = (await res.json()) as { public_gists?: number };
  return data.public_gists ?? 0;
}

/**
 * Fetches the user's top public repositories based on recent commit activity.
 * @param username - The GitHub username.
 * @param token - Optional GitHub personal access token.
 * @param days - The number of days to look back for activity (default: 30).
 * @returns An array of top repositories.
 */
export async function fetchPublicTopRepos(
  username: string,
  token?: string,
  days = 30
): Promise<TopRepo[]> {
  // UTC calendar cutoff, inclusive: author-date:>=sinceStr below counts
  // commits on the cutoff date itself, so `days` is how many days before
  // today the window starts, not how many dates it spans.
  const sinceStr = new Date(Date.now() - days * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const data = await collectGitHubSearch<{
    repository: { full_name: string; html_url: string };
  }>(
    "commits",
    `author:${username} author-date:>=${sinceStr} is:public`,
    token
  );
  if (!data.complete)
    throw new Error("Public repository activity is incomplete");

  const repoMap: Record<string, { commits: number; url: string }> = {};
  for (const item of data.items) {
    const name = item.repository.full_name;
    if (!repoMap[name])
      repoMap[name] = { commits: 0, url: item.repository.html_url };
    repoMap[name].commits++;
  }

  return Object.entries(repoMap)
    .map(([name, info]) => ({ name, ...info }))
    .sort((a, b) => b.commits - a.commits)
    .slice(0, 6);
}

/**
 * Fetches the user's public contribution data over a specified number of days.
 * @param username - The GitHub username.
 * @param token - Optional GitHub personal access token.
 * @param days - The number of days to look back for activity (default: 30).
 * @returns Contribution data including daily counts and total.
 */
export async function fetchPublicContributions(
  username: string,
  token?: string,
  days = 30
): Promise<ContributionData> {
  // UTC calendar cutoff, inclusive: author-date:>=sinceStr below counts
  // commits on the cutoff date itself, so `days` is how many days before
  // today the window starts, not how many dates it spans.
  const sinceStr = new Date(Date.now() - days * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const data = await collectGitHubSearch<{
    commit: { author: { date: string } };
  }>(
    "commits",
    `author:${username} author-date:>=${sinceStr} is:public`,
    token
  );

  const commitsByDay: Record<string, number> = {};
  for (const item of data.items) {
    const date = item.commit.author.date.slice(0, 10);
    commitsByDay[date] = (commitsByDay[date] ?? 0) + 1;
  }

  return {
    days,
    total: data.total,
    data: commitsByDay,
    complete: data.complete,
    partialReason: data.partialReason,
  };
}

/**
 * A member's current and longest streak as everyone sees it: contribution
 * days counted like the leaderboard (lib/contribution-days), plus their
 * streak freezes, in their timezone. The badge, profile, digest and Discord
 * all show this number.
 * @param username - The GitHub username.
 * @param member - The DevTrack user, when the caller already has it; looked
 *   up from the public profile otherwise. Its timezone, else UTC.
 */
export async function fetchPublicStreak(
  username: string,
  member?: { id: string; timezone?: string | null } | null
): Promise<StreakData> {
  const user =
    member === undefined ? await getUserByUsername(username) : member;
  const timeZone = resolveStreakTimeZone(user?.timezone, null);
  const [dates, freezes] = await Promise.all([
    fetchPublicContributionDays(username),
    user ? fetchStreakFreezes(user.id) : new Set<string>(),
  ]);
  return {
    ...calculateStreakFromDates(dates, freezes, timeZone),
    complete: dates.complete,
    partialReason: dates.partialReason,
  };
}

/**
 * Calculates the top language by sampling the user's 30 most recently updated
 * repositories and counting which primary language appears most frequently.
 */
export async function fetchTopLanguage(
  username: string,
  token?: string
): Promise<string | null> {
  const res = await ghFetch(
    `${GITHUB_API}/users/${username}/repos?sort=updated&per_page=30`,
    token
  );

  if (!res.ok) return null;

  const repos = (await res.json()) as Array<{ language: string | null }>;

  const counts: Record<string, number> = {};
  for (const r of repos) {
    if (r.language) {
      counts[r.language] = (counts[r.language] || 0) + 1;
    }
  }

  let topLang: string | null = null;
  let maxCount = 0;
  for (const [lang, count] of Object.entries(counts)) {
    if (count > maxCount) {
      maxCount = count;
      topLang = lang;
    }
  }

  return topLang;
}

/**
 * Fetches the top programming languages used in the user's recently updated public repositories.
 * @param username - The GitHub username.
 * @param token - Optional GitHub personal access token.
 * @returns An array of the top languages with their usage percentages.
 */
export async function fetchPublicTopLanguages(
  username: string,
  token?: string
): Promise<PublicLanguage[]> {
  const res = await ghFetch(
    `${GITHUB_API}/users/${username}/repos?sort=updated&per_page=30`,
    token
  );

  if (!res.ok) throw new Error("Public languages unavailable");

  const repos = (await res.json()) as Array<{ language: string | null }>;
  const counts: Record<string, number> = {};

  for (const repo of repos) {
    if (repo.language) {
      counts[repo.language] = (counts[repo.language] ?? 0) + 1;
    }
  }

  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  if (total === 0) return [];

  return Object.entries(counts)
    .map(([name, count]) => ({
      name,
      count,
      percentage: Math.round((count / total) * 1000) / 10,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
}

/**
 * Fetches the total number of pull requests opened by the user.
 * @param username - The GitHub username.
 * @param token - Optional GitHub personal access token.
 * @returns The number of pull requests.
 */
export async function fetchPublicPullRequests(
  username: string,
  token?: string
): Promise<number> {
  const res = await ghFetch(
    `${GITHUB_API}/search/issues?q=type:pr+author:${username}+is:public&per_page=1`,
    token
  );

  if (!res.ok) throw new Error("Public GitHub metric unavailable");

  const data = (await res.json()) as { total_count?: number };
  return data.total_count ?? 0;
}

const PROFILE_WINDOW_DAYS = 30;
const MAX_PUBLIC_LANGUAGE_EXTRA_PAGES = 5;

/** Streak freeze days a member has used; they keep a streak alive. */
async function fetchStreakFreezes(userId: string): Promise<Set<string>> {
  const { data, error } = await supabaseAdmin
    .from("streak_freezes")
    .select("freeze_date")
    .eq("user_id", userId);
  if (error) throw new Error("Public streak freezes unavailable");
  return new Set((data ?? []).map((row) => row.freeze_date));
}

/**
 * Gists, PRs, 30-day commits by day and repository and languages, in one
 * GraphQL request (see lib/profile-stats.ts). The streak comes from
 * fetchPublicStreak, shared with the badge.
 */
export async function fetchProfileStatsGraphql(login: string, token: string) {
  const since = new Date(Date.now() - PROFILE_WINDOW_DAYS * 86_400_000);
  since.setUTCHours(0, 0, 0, 0);
  const res = await githubRequest("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: PROFILE_STATS_QUERY,
      variables: {
        login,
        since: since.toISOString(),
        // The token may be authorized to read private repositories.
        prQuery: `type:pr author:${login} is:public`,
      },
    }),
  });
  if (!res.ok) throw new Error(`Public profile stats failed: ${res.status}`);
  const json = (await res.json()) as {
    data?: {
      user: ProfileStatsNode | null;
      publicPrs?: { issueCount: number } | null;
    };
    errors?: Array<{ type?: string; message?: string }>;
  };
  if (!json.data?.user) {
    // A member who deleted or renamed their GitHub account comes back as
    // `user: null` with only NOT_FOUND errors: no profile, not an outage.
    if (
      json.errors?.length &&
      json.errors.every((e) => e.type === "NOT_FOUND")
    ) {
      return null;
    }
    throw new Error(
      `Public profile stats unavailable: ${json.errors?.[0]?.message ?? "no user"}`
    );
  }
  const user = json.data.user;
  const languageNodes = [...user.repositories.nodes];
  let pageInfo = user.repositories.pageInfo;
  let extraPagesFetched = 0;

  while (
    pageInfo?.hasNextPage &&
    extraPagesFetched < MAX_PUBLIC_LANGUAGE_EXTRA_PAGES
  ) {
    if (!pageInfo.endCursor) {
      break;
    }
    extraPagesFetched++;

    try {
      const pageResponse = await githubRequest(
        "https://api.github.com/graphql",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            query: PROFILE_LANGUAGE_PAGE_QUERY,
            variables: { login, after: pageInfo.endCursor },
          }),
        }
      );
      if (!pageResponse.ok) break;

      const pageJson = (await pageResponse.json()) as {
        data?: {
          user: {
            repositories: ProfileStatsNode["repositories"];
          } | null;
        };
        errors?: Array<{ message?: string }>;
      };
      const repositories = pageJson.data?.user?.repositories;
      if (!repositories) break;

      languageNodes.push(...repositories.nodes);
      pageInfo = repositories.pageInfo;
    } catch {
      // A later-page failure should not discard the profile stats or
      // languages already collected from successful pages.
      break;
    }
  }

  return {
    ...buildProfileStats(
      { ...user, repositories: { ...user.repositories, nodes: languageNodes } },
      PROFILE_WINDOW_DAYS
    ),
    pullRequests: json.data.publicPrs?.issueCount ?? 0,
  };
}

async function fetchPublicWeeklyGoalProgress(
  userId: string,
  showOnProfile: boolean
): Promise<WeeklyGoalProgress | null> {
  if (!showOnProfile) return null;

  const { data: goals, error } = await supabaseAdmin
    .from("goals")
    .select("current, target")
    .eq("user_id", userId)
    .eq("recurrence", "weekly");
  // Throw rather than hide the card: the profile cache would keep it hidden
  // for hours although the member chose to show it.
  if (error) throw new Error("Public weekly goals unavailable");

  if (!goals?.length) return null;

  const total = goals.length;
  const completed = goals.filter((g) => g.current >= g.target).length;
  const percentage = Math.round((completed / total) * 100);

  return { completed, total, percentage };
}

/**
 * Aggregates all public profile data for a given user, including repos, contributions, and streaks.
 * @param username - The GitHub username.
 * @param options - Additional options like whether to include achievements.
 * @returns The aggregated public profile data, or null if the user isn't found.
 */
export async function fetchPublicProfile(
  username: string,
  options: { includeAchievements?: boolean } = {}
): Promise<PublicProfileData | null> {
  if (
    process.env.PLAYWRIGHT_TEST === "true" &&
    username === "playwright-user"
  ) {
    const today = new Date();
    const activeDays = Array.from({ length: 5 }, (_, index) => {
      const date = new Date(today);
      date.setUTCDate(date.getUTCDate() - (4 - index));
      return date.toISOString().slice(0, 10);
    });
    const contributionData = Object.fromEntries(
      activeDays.map((date) => [date, 2])
    );

    return {
      username: "playwright-user",
      bio: "Test user for visual regression",
      isSponsor: false,
      publicGists: 5,
      memberSince: "2026-06-01T00:00:00.000Z",
      repos: [],
      contributions: { days: 30, total: 10, data: contributionData },
      streak: {
        current: 5,
        longest: 10,
        lastCommitDate: activeDays.at(-1) ?? null,
        totalActiveDays: 50,
        freezeDates: [],
      },
      topLanguages: [{ name: "TypeScript", count: 10, percentage: 100 }],
      pullRequests: 2,
      achievements: [],
      achievementsError: null,
      spotlightRepos: [],
      contributionMilestones: [],
      weeklyGoalProgress: null,
      publicWidgets: ["streak", "contributions", "opensource"],
    };
  }

  const user = await getUserByUsername(username);
  if (!user) return null;

  // Prefer a GitHub App installation token (5 000 req/hr per installation)
  // over a plain PAT, then fall back to unauthenticated (60 req/hr per IP).
  const githubToken = await resolveServerGitHubToken();

  // With a token, one GraphQL request covers the stats. Without one (a
  // self-hosted instance with no GitHub App or PAT) GraphQL is unavailable,
  // so fall back to the REST and search requests; the streak then can't be
  // counted and comes back marked incomplete.
  const statsPromise = githubToken
    ? Promise.all([
        fetchProfileStatsGraphql(user.github_login, githubToken),
        // Kept as a value so a deleted GitHub account still ends in "no
        // profile" below rather than a streak error.
        fetchPublicStreak(user.github_login, user).catch((error: unknown) =>
          error instanceof Error ? error : new Error(String(error))
        ),
        // GraphQL's gists field refuses GitHub App tokens; REST doesn't.
        fetchPublicGists(user.github_login, githubToken).catch(() => 0),
      ]).then(([stats, streak, publicGists]) => {
        if (!stats) return null;
        if (streak instanceof Error) throw streak;
        return {
          publicGists,
          hasSponsorsListing: stats.hasSponsorsListing,
          repos: stats.repos,
          contributions: stats.contributions,
          streak,
          topLanguages: stats.topLanguages,
          pullRequests: stats.pullRequests,
        };
      })
    : Promise.all([
        fetchPublicGists(user.github_login).catch(() => 0),
        fetchPublicTopRepos(user.github_login, undefined, PROFILE_WINDOW_DAYS),
        fetchPublicContributions(
          user.github_login,
          undefined,
          PROFILE_WINDOW_DAYS
        ),
        fetchPublicStreak(user.github_login, user),
        fetchPublicTopLanguages(user.github_login),
        fetchPublicPullRequests(user.github_login),
      ]).then(
        ([
          publicGists,
          repos,
          contributions,
          streak,
          topLanguages,
          pullRequests,
        ]) => ({
          publicGists,
          hasSponsorsListing: false,
          repos,
          contributions,
          streak,
          topLanguages,
          pullRequests,
        })
      );

  const [stats, achievementsCache, spotlight, weeklyGoalProgress] =
    await Promise.all([
      statsPromise,
      options.includeAchievements
        ? syncGitHubAchievementsForUser({
            userId: user.id,
            githubId: user.github_id,
            githubLogin: user.github_login,
            token: githubToken,
          })
        : Promise.resolve({ achievements: [], syncedAt: null, error: null }),
      fetchPinnedRepoDetails(
        user.github_login,
        user.pinned_repos || [],
        githubToken || "",
        "public"
      ),
      fetchPublicWeeklyGoalProgress(user.id, user.show_weekly_goals ?? false),
    ]);
  // The GitHub account behind this member is gone.
  if (!stats) return null;
  const {
    publicGists,
    hasSponsorsListing,
    repos,
    contributions,
    streak,
    topLanguages,
    pullRequests,
  } = stats;

  // Fetch streak milestones for contribution highlights on public profile
  const { data: streakMilestones } = await supabaseAdmin
    .from("streak_milestones")
    .select("streak_count, achieved_at")
    .eq("user_id", user.id)
    .order("streak_count", { ascending: false })
    .limit(5);

  // Which widgets the member shows on their public profile.
  const { data: widgetsRow, error: widgetsError } = await supabaseAdmin
    .from("users")
    .select("public_widgets")
    .eq("id", user.id)
    .single();
  // Throw rather than fall back to the defaults: that would show widgets the
  // member hid, and the profile cache would keep them for hours.
  if (widgetsError) throw new Error("Public widgets unavailable");
  let publicWidgets: PublicWidgetKey[] = [
    "streak",
    "contributions",
    "opensource",
  ];
  if (Array.isArray(widgetsRow?.public_widgets)) {
    const valid: PublicWidgetKey[] = [
      "streak",
      "contributions",
      "languages",
      "prs",
      "opensource",
    ];
    publicWidgets = (widgetsRow.public_widgets as string[]).filter(
      (w): w is PublicWidgetKey => valid.includes(w as PublicWidgetKey)
    );
  }

  return {
    username: user.github_login,
    bio: user.bio ?? null,
    isSponsor: user.is_sponsor ?? false,
    hasSponsorsListing,
    publicGists,
    memberSince: user.created_at ?? null,
    repos,
    contributions,
    streak,
    topLanguages,
    pullRequests,
    achievements: achievementsCache.achievements,
    achievementsError: achievementsCache.error,
    spotlightRepos: spotlight,
    contributionMilestones: (streakMilestones ?? []).map((m) => ({
      label: `${m.streak_count}-Day Streak`,
      achievedAt: m.achieved_at ?? null,
    })),
    weeklyGoalProgress,
    publicWidgets,
  };
}
