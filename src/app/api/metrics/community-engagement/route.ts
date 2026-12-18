import { githubRequest } from "@/lib/github-request";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { resolveAppUser } from "@/lib/resolve-user";
import { supabaseAdmin } from "@/lib/supabase";
import { calculateStreakFromDates } from "@/lib/streak";
import {
  fetchStreakDays,
  loadStreakSettings,
  type StreakSettings,
} from "@/lib/streak-data";
import {
  isMetricsCacheBypassed,
  METRICS_CACHE_TTL_SECONDS,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";

export const dynamic = "force-dynamic";

export interface DevTrackBadge {
  id: string;
  title: string;
  description: string;
  emoji: string;
  earned: boolean;
  earnedAt: string | null;
}

interface BadgeDefinition {
  id: string;
  title: string;
  description: string;
  emoji: string;
  check: (stats: UserStats) => boolean;
}

interface UserStats {
  currentStreak: number;
  longestStreak: number;
  totalCommits: number;
  totalPrs: number;
  totalReviews: number;
  openSourcePrs: number;
  issuesClosed: number;
}

type BadgeCacheResult = {
  badges: DevTrackBadge[];
  partial: boolean;
};

const PARTIAL_BADGE_CACHE_TTL_SECONDS = 60;

const BADGE_DEFINITIONS: BadgeDefinition[] = [
  {
    id: "streak-7",
    title: "Week Warrior",
    description: "Maintained a 7-day streak",
    emoji: "🔥",
    check: (s) => s.currentStreak >= 7 || s.longestStreak >= 7,
  },
  {
    id: "streak-30",
    title: "Month Master",
    description: "Maintained a 30-day streak",
    emoji: "🌟",
    check: (s) => s.currentStreak >= 30 || s.longestStreak >= 30,
  },
  {
    id: "streak-100",
    title: "Century Coder",
    description: "Maintained a 100-day streak",
    emoji: "💯",
    check: (s) => s.currentStreak >= 100 || s.longestStreak >= 100,
  },
  {
    id: "commits-100",
    title: "100 Commits",
    description: "Made 100 total commits",
    emoji: "⚡",
    check: (s) => s.totalCommits >= 100,
  },
  {
    id: "commits-500",
    title: "500 Commits",
    description: "Made 500 total commits",
    emoji: "🚀",
    check: (s) => s.totalCommits >= 500,
  },
  {
    id: "first-open-source-pr",
    title: "Open Source Hero",
    description: "Merged your first PR to someone else's repository",
    emoji: "🌐",
    check: (s) => s.openSourcePrs >= 1,
  },
  {
    id: "open-source-10",
    title: "Community Contributor",
    description: "Merged 10 open source PRs",
    emoji: "🤝",
    check: (s) => s.openSourcePrs >= 10,
  },
  {
    id: "review-master",
    title: "Review Master",
    description: "Submitted 50 code reviews",
    emoji: "🔍",
    check: (s) => s.totalReviews >= 50,
  },
  {
    id: "issue-closer-25",
    title: "Bug Squasher",
    description: "Closed 25 issues",
    emoji: "🐛",
    check: (s) => s.issuesClosed >= 25,
  },
  {
    id: "pr-10",
    title: "PR Pro",
    description: "Merged 10 pull requests",
    emoji: "🎯",
    check: (s) => s.totalPrs >= 10,
  },
];

async function fetchAuthoritativeStreak(
  userId: string,
  githubId: string,
  githubLogin: string,
  token: string,
  streakSettings: StreakSettings,
  bypass: boolean
): Promise<{ currentStreak: number; longestStreak: number; partial: boolean }> {
  const [{ data: streakMilestones }, activeDates] = await Promise.all([
    supabaseAdmin
      .from("streak_milestones")
      .select("streak_count")
      .eq("user_id", userId)
      .order("streak_count", { ascending: false })
      .limit(1),
    fetchStreakDays(
      githubLogin,
      token,
      { bypass, userId: githubId },
      streakSettings.timeZone
    ).catch(() => null),
  ]);

  const milestoneLongest = streakMilestones?.[0]?.streak_count ?? 0;
  if (!activeDates?.complete) {
    return {
      currentStreak: 0,
      longestStreak: milestoneLongest,
      partial: true,
    };
  }

  const streakData = calculateStreakFromDates(
    activeDates,
    streakSettings.freezeDates,
    streakSettings.timeZone
  );

  return {
    currentStreak: streakData.current,
    longestStreak: Math.max(streakData.longest, milestoneLongest),
    partial: false,
  };
}

async function fetchUserStats(
  userId: string,
  githubId: string,
  githubLogin: string,
  token: string,
  streakSettings: StreakSettings,
  bypass: boolean
): Promise<UserStats & { partial: boolean }> {
  const GITHUB_API = "https://api.github.com";
  // Parallel streak + GitHub queries
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
  };

  const [
    streakStats,
    [commitsRes, prsRes, reviewsRes, openSourceRes, issuesRes],
  ] = await Promise.all([
    fetchAuthoritativeStreak(
      userId,
      githubId,
      githubLogin,
      token,
      streakSettings,
      bypass
    ),
    Promise.allSettled([
      githubRequest(
        `${GITHUB_API}/search/commits?q=author:${githubLogin}&per_page=1`,
        { headers, cache: "no-store" }
      ),
      githubRequest(
        `${GITHUB_API}/search/issues?q=author:${githubLogin}+type:pr+is:merged&per_page=1`,
        { headers, cache: "no-store" }
      ),
      githubRequest(
        `${GITHUB_API}/search/issues?q=reviewed-by:${githubLogin}+type:pr&per_page=1`,
        { headers, cache: "no-store" }
      ),
      githubRequest(
        `${GITHUB_API}/search/issues?q=author:${githubLogin}+type:pr+is:merged+-user:${githubLogin}&per_page=1`,
        { headers, cache: "no-store" }
      ),
      githubRequest(
        `${GITHUB_API}/search/issues?q=assignee:${githubLogin}+type:issue+state:closed&per_page=1`,
        { headers, cache: "no-store" }
      ),
    ]),
  ]);

  const getCount = async (
    result: PromiseSettledResult<Response>
  ): Promise<number | null> => {
    if (result.status !== "fulfilled" || !result.value.ok) return null;
    try {
      const data = (await result.value.json()) as {
        total_count?: unknown;
        incomplete_results?: boolean;
      } | null;
      const count = data?.total_count;
      if (
        data?.incomplete_results ||
        typeof count !== "number" ||
        !Number.isSafeInteger(count) ||
        count < 0
      ) {
        return null;
      }
      return count;
    } catch {
      // A malformed response is unavailable data, not a real zero count.
      return null;
    }
  };

  const [totalCommits, totalPrs, totalReviews, openSourcePrs, issuesClosed] =
    await Promise.all([
      getCount(commitsRes),
      getCount(prsRes),
      getCount(reviewsRes),
      getCount(openSourceRes),
      getCount(issuesRes),
    ]);

  return {
    currentStreak: streakStats.currentStreak,
    longestStreak: streakStats.longestStreak,
    totalCommits: totalCommits ?? 0,
    totalPrs: totalPrs ?? 0,
    totalReviews: totalReviews ?? 0,
    openSourcePrs: openSourcePrs ?? 0,
    issuesClosed: issuesClosed ?? 0,
    partial:
      streakStats.partial ||
      [totalCommits, totalPrs, totalReviews, openSourcePrs, issuesClosed].some(
        (count) => count === null
      ),
  };
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubId || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) return Response.json({ error: "User not found" }, { status: 404 });

  const streakSettings = await loadStreakSettings(
    user.id,
    req.nextUrl.searchParams.get("timezone")
  );
  if (!streakSettings) {
    return Response.json({ error: "Invalid timezone" }, { status: 400 });
  }

  const bypass = isMetricsCacheBypassed(req);
  const key = metricsCacheKey(user.id, "devtrack-badges", {
    timeZone: streakSettings.timeZone,
    // Do not reuse old cached arrays that lack completeness metadata.
    version: 2,
  });

  const { badges } = await withMetricsCache<BadgeCacheResult>(
    {
      bypass,
      key,
      ttlSeconds: (fresh) =>
        fresh.partial
          ? PARTIAL_BADGE_CACHE_TTL_SECONDS
          : METRICS_CACHE_TTL_SECONDS["devtrack-badges"],
    },
    async () => {
      const stats = await fetchUserStats(
        user.id,
        session.githubId!,
        session.githubLogin!,
        session.accessToken!,
        streakSettings,
        bypass
      );

      // Fetch previously-earned badge timestamps from DB
      const { data: earnedRows } = await supabaseAdmin
        .from("devtrack_badges")
        .select("badge_id, earned_at")
        .eq("user_id", user.id);

      const earnedMap = new Map<string, string>(
        (earnedRows ?? []).map((r: { badge_id: string; earned_at: string }) => [
          r.badge_id,
          r.earned_at,
        ])
      );

      const now = new Date().toISOString();
      const results: DevTrackBadge[] = [];
      const newlyEarned: string[] = [];

      for (const def of BADGE_DEFINITIONS) {
        const earned =
          def.check(stats) || (stats.partial && earnedMap.has(def.id));
        if (earned && !earnedMap.has(def.id)) {
          newlyEarned.push(def.id);
          earnedMap.set(def.id, now);
        }
        results.push({
          id: def.id,
          title: def.title,
          description: def.description,
          emoji: def.emoji,
          earned,
          earnedAt: earned ? (earnedMap.get(def.id) ?? now) : null,
        });
      }

      // Persist newly earned badges
      if (newlyEarned.length > 0) {
        await supabaseAdmin.from("devtrack_badges").upsert(
          newlyEarned.map((badge_id) => ({
            user_id: user.id,
            badge_id,
            earned_at: now,
          })),
          { onConflict: "user_id,badge_id" }
        );
      }

      return { badges: results, partial: stats.partial };
    }
  );

  return Response.json({ badges });
}
