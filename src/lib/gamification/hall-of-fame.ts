import "server-only";
import { unstable_cache } from "next/cache";
import { isSupabaseAdminAvailable, supabaseAdmin } from "@/lib/supabase-admin";
import { groupContributionsByOwner } from "@/lib/open-source-contributions";
import { GAMIFICATION_CACHE_TAG } from "@/lib/gamification/queries";
import {
  isStatPublic,
  publicWidgetsFrom,
} from "@/lib/gamification/stat-visibility";
import type { Tier } from "@/lib/gamification/scoring";
import {
  ACHIEVEMENT_TRACKS,
  type HallOfFameStats,
} from "@/lib/gamification/achievements";
import { publicProfileTag } from "@/lib/public-profile-tags";
import { getSavedPlayerStats } from "@/lib/leaderboard";
import type { HallOfFameData } from "@/lib/gamification/hall-of-fame-types";

export type {
  HallOfFameData,
  HallOfFameOrg,
} from "@/lib/gamification/hall-of-fame-types";

const TTL_SECONDS = 600;

const PLAYWRIGHT_STATS: HallOfFameStats = {
  commits: 1284,
  prs: 96,
  reviews: 31,
  bestStreak: 42,
  openSourcePrs: 7,
  bestRank: 1,
  activeDays: 212,
  repos: 23,
  openSourceOwners: 3,
  topRepoStars: 130000,
  level: 54,
};

const PLAYWRIGHT_FIXTURE: HallOfFameData = {
  login: "playwright-user",
  ranked: true,
  rank: 1,
  total: 5,
  tier: "legend",
  bestTier: "legend",
  score: 929,
  level: 54,
  stats: PLAYWRIGHT_STATS,
  orgs: [
    { owner: "vercel", mergedPrs: 4, maxStars: 130000 },
    { owner: "microsoft", mergedPrs: 2, maxStars: 98000 },
    { owner: "supabase", mergedPrs: 1, maxStars: 76000 },
  ],
};

/** The highest known value, or null when there is none. */
function highest(...values: (number | null | undefined)[]): number | null {
  const known = values.filter((v) => typeof v === "number");
  return known.length > 0 ? Math.max(...known) : null;
}

/**
 * Every badge number DevTrack has stored for a member, hidden ones included:
 * callers decide who may see them. Without `readBoard`, leaderboard records
 * are left alone and their numbers come back null.
 */
async function readRecords(
  member: { id: string; github_login: string },
  readBoard: boolean
) {
  const peak = (column: "streak" | "active_days" | "repos") =>
    supabaseAdmin
      .from("leaderboard_snapshots")
      .select("streak, active_days, repos")
      .eq("user_id", member.id)
      .order(column, { ascending: false })
      .limit(1)
      .maybeSingle();

  const [
    snapshot,
    peakStreak,
    peakDays,
    peakRepos,
    progress,
    milestones,
    contributions,
  ] = await Promise.all([
    readBoard
      ? supabaseAdmin
          .from("leaderboard_snapshots")
          .select(
            "captured_on, rank, tier, score_v2, commits, prs, reviews, streak"
          )
          .eq("user_id", member.id)
          .eq("period", "all")
          .order("captured_on", { ascending: false })
          .limit(1)
          .maybeSingle()
      : null,
    readBoard ? peak("streak") : null,
    readBoard ? peak("active_days") : null,
    readBoard ? peak("repos") : null,
    readBoard
      ? supabaseAdmin
          .from("user_progress")
          .select("level, best_tier, best_rank")
          .eq("user_id", member.id)
          .maybeSingle()
      : null,
    supabaseAdmin
      .from("streak_milestones")
      .select("streak_count")
      .eq("user_id", member.id)
      .order("streak_count", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("open_source_contributions")
      .select(
        "owner, owner_type, repo, stars, merged_prs, first_merged_at, last_merged_at"
      )
      .eq("user_id", member.id),
  ]);

  for (const result of [
    snapshot,
    peakStreak,
    peakDays,
    peakRepos,
    progress,
    milestones,
    contributions,
  ]) {
    if (result?.error) throw result.error;
  }

  const snap = snapshot?.data ?? null;
  // Snapshots are written nightly. Until the first one, someone who joined
  // today gets the totals saved when they were added to the boards.
  const saved =
    readBoard && !snap
      ? await getSavedPlayerStats(member.github_login, "all")
      : null;
  const totals = snap ?? saved;
  const owners = groupContributionsByOwner(contributions.data ?? []);

  const stats: HallOfFameStats = {
    commits: totals?.commits ?? null,
    prs: totals?.prs ?? null,
    reviews: totals?.reviews ?? null,
    bestStreak: highest(
      totals?.streak,
      peakStreak?.data?.streak,
      milestones.data?.streak_count
    ),
    openSourcePrs: owners.reduce((sum, o) => sum + o.totalMergedPrs, 0),
    // Season board only: that is what best_rank records.
    bestRank: progress?.data?.best_rank ?? null,
    // Both cover the last 365 days, so the highest one on record counts.
    activeDays: highest(saved?.activeDays, peakDays?.data?.active_days),
    repos: highest(saved?.repos, peakRepos?.data?.repos),
    openSourceOwners: owners.length,
    topRepoStars: owners[0]?.maxStars ?? 0,
    level: progress?.data?.level ?? null,
  };
  return { snap, progress: progress?.data ?? null, owners, stats };
}

/**
 * Everything the Hall of Fame shows for one login, read from what DevTrack
 * already stores. Null for unknown or private profiles, so the card never
 * reveals whether a private account exists.
 *
 * Commits, PRs and reviews are lifetime totals from the all-time leaderboard.
 * Stats covered by a widget the member hides never leave this function.
 */
export const getHallOfFameForLogin = (login: string) =>
  unstable_cache(
    async (): Promise<HallOfFameData | null> => {
      if (process.env.PLAYWRIGHT_TEST === "true") {
        return login.toLowerCase() === "playwright-user"
          ? PLAYWRIGHT_FIXTURE
          : null;
      }
      if (!isSupabaseAdminAvailable) return null;

      const { data: user, error: userError } = await supabaseAdmin
        .from("users")
        .select("id, github_login, leaderboard_opt_in, public_widgets")
        .ilike("github_login", login)
        .eq("is_public", true)
        .maybeSingle();
      if (userError) throw userError;
      if (!user) return null;

      const ranked = user.leaderboard_opt_in === true;

      const { snap, progress, owners, stats } = await readRecords(user, ranked);

      let total: number | null = null;
      if (snap) {
        const { count, error } = await supabaseAdmin
          .from("leaderboard_snapshots")
          .select("user_id", { count: "exact", head: true })
          .eq("period", "all")
          .eq("captured_on", snap.captured_on);
        if (error) throw error;
        total = count ?? snap.rank;
      }

      const widgets = publicWidgetsFrom(user.public_widgets);
      const showOpenSource = isStatPublic("opensource", widgets);

      return {
        login: user.github_login,
        showOpenSource,
        ranked: snap !== null,
        rank: snap?.rank ?? null,
        total,
        tier: (snap?.tier as Tier | undefined) ?? null,
        bestTier: (progress?.best_tier as Tier | undefined) ?? null,
        score: snap?.score_v2 ?? null,
        level: isStatPublic("level", widgets)
          ? (progress?.level ?? null)
          : null,
        stats: Object.fromEntries(
          ACHIEVEMENT_TRACKS.filter(({ id }) => isStatPublic(id, widgets)).map(
            ({ stat }) => [stat, stats[stat]]
          )
        ),
        orgs: (showOpenSource ? owners : []).map((o) => ({
          owner: o.owner,
          mergedPrs: o.totalMergedPrs,
          maxStars: o.maxStars,
        })),
      };
    },
    ["hall-of-fame-v4", login.toLowerCase()],
    {
      revalidate: TTL_SECONDS,
      tags: [GAMIFICATION_CACHE_TAG, publicProfileTag(login)],
    }
  )();

export interface OwnerBadges {
  login: string;
  isPublic: boolean;
  /** On the leaderboard, which is what keeps most of the numbers growing. */
  onBoard: boolean;
  stats: HallOfFameStats;
}

/**
 * A member's own badges, for their dashboard only. Works for private profiles
 * and includes stats they hide from others, so never call this from a public
 * page, image or API route. Cached by user id, apart from the public copy.
 *
 * `login` only names the cache tag, so changing settings refreshes this too.
 */
export const getHallOfFameForOwner = (userId: string, login: string) =>
  unstable_cache(
    async (): Promise<OwnerBadges | null> => {
      if (process.env.PLAYWRIGHT_TEST === "true") {
        return {
          login: PLAYWRIGHT_FIXTURE.login,
          isPublic: true,
          onBoard: true,
          stats: PLAYWRIGHT_STATS,
        };
      }
      if (!isSupabaseAdminAvailable) return null;

      const { data: user, error } = await supabaseAdmin
        .from("users")
        .select("id, github_login, is_public, leaderboard_opt_in")
        .eq("id", userId)
        .maybeSingle();
      if (error) throw error;
      if (!user) return null;

      const isPublic = user.is_public === true;
      const { stats } = await readRecords(user, true);
      return {
        login: user.github_login,
        isPublic,
        onBoard: isPublic && user.leaderboard_opt_in === true,
        stats,
      };
    },
    ["hall-of-fame-owner-v1", userId],
    {
      revalidate: TTL_SECONDS,
      tags: [GAMIFICATION_CACHE_TAG, publicProfileTag(login)],
    }
  )();
