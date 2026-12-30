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
import { getSavedPlayerStats } from "@/lib/leaderboard";
import type { HallOfFameData } from "@/lib/gamification/hall-of-fame-types";

export type {
  HallOfFameData,
  HallOfFameOrg,
} from "@/lib/gamification/hall-of-fame-types";

const TTL_SECONDS = 600;

const PLAYWRIGHT_FIXTURE: HallOfFameData = {
  login: "playwright-user",
  ranked: true,
  rank: 1,
  total: 5,
  tier: "legend",
  bestTier: "legend",
  score: 929,
  level: 54,
  stats: {
    commits: 1284,
    prs: 96,
    reviews: 31,
    bestStreak: 42,
    openSourcePrs: 7,
    bestRank: 1,
  },
  orgs: [
    { owner: "vercel", mergedPrs: 4, maxStars: 130000 },
    { owner: "microsoft", mergedPrs: 2, maxStars: 98000 },
    { owner: "supabase", mergedPrs: 1, maxStars: 76000 },
  ],
};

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

      const [snapshot, peakStreak, progress, milestones, contributions] =
        await Promise.all([
          ranked
            ? supabaseAdmin
                .from("leaderboard_snapshots")
                .select(
                  "captured_on, rank, tier, score_v2, commits, prs, reviews, streak"
                )
                .eq("user_id", user.id)
                .eq("period", "all")
                .order("captured_on", { ascending: false })
                .limit(1)
                .maybeSingle()
            : null,
          ranked
            ? supabaseAdmin
                .from("leaderboard_snapshots")
                .select("streak")
                .eq("user_id", user.id)
                .order("streak", { ascending: false })
                .limit(1)
                .maybeSingle()
            : null,
          ranked
            ? supabaseAdmin
                .from("user_progress")
                .select("level, best_tier, best_rank")
                .eq("user_id", user.id)
                .maybeSingle()
            : null,
          supabaseAdmin
            .from("streak_milestones")
            .select("streak_count")
            .eq("user_id", user.id)
            .order("streak_count", { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabaseAdmin
            .from("open_source_contributions")
            .select(
              "owner, owner_type, repo, stars, merged_prs, first_merged_at, last_merged_at"
            )
            .eq("user_id", user.id),
        ]);

      for (const result of [
        snapshot,
        peakStreak,
        progress,
        milestones,
        contributions,
      ]) {
        if (result?.error) throw result.error;
      }

      const snap = snapshot?.data ?? null;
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

      // Snapshots are written nightly. Until the first one, someone who joined
      // today gets the totals saved when they were added to the boards.
      const totals =
        snap ??
        (ranked ? await getSavedPlayerStats(user.github_login, "all") : null);

      const owners = groupContributionsByOwner(contributions.data ?? []);
      const openSourcePrs = owners.reduce(
        (sum, o) => sum + o.totalMergedPrs,
        0
      );

      const widgets = publicWidgetsFrom(user.public_widgets);
      const showOpenSource = isStatPublic("opensource", widgets);

      return {
        login: user.github_login,
        showOpenSource,
        ranked: snap !== null,
        rank: snap?.rank ?? null,
        total,
        tier: (snap?.tier as Tier | undefined) ?? null,
        bestTier: (progress?.data?.best_tier as Tier | undefined) ?? null,
        score: snap?.score_v2 ?? null,
        level: progress?.data?.level ?? null,
        stats: {
          ...(isStatPublic("commits", widgets) && {
            commits: totals?.commits ?? 0,
          }),
          prs: totals?.prs ?? 0,
          reviews: totals?.reviews ?? 0,
          ...(isStatPublic("streak", widgets) && {
            bestStreak: Math.max(
              totals?.streak ?? 0,
              peakStreak?.data?.streak ?? 0,
              milestones.data?.streak_count ?? 0
            ),
          }),
          ...(showOpenSource && { openSourcePrs }),
          // Season board only: that is what best_rank records.
          bestRank: progress?.data?.best_rank ?? null,
        },
        orgs: (showOpenSource ? owners : []).map((o) => ({
          owner: o.owner,
          mergedPrs: o.totalMergedPrs,
          maxStars: o.maxStars,
        })),
      };
    },
    ["hall-of-fame-v3", login.toLowerCase()],
    {
      revalidate: TTL_SECONDS,
      tags: [GAMIFICATION_CACHE_TAG, `public-profile:${login.toLowerCase()}`],
    }
  )();
