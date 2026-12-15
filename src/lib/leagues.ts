import "server-only";
import { supabaseAdmin } from "@/lib/supabase";
import { getLeaderboardData } from "@/lib/leaderboard";
import {
  rankEntriesByScoreV2,
  type RankedEntry,
} from "@/lib/gamification/ranking";

export interface LeagueSummary {
  id: string;
  name: string;
  owner_id: string;
  role: string;
  created_at: string;
}

export async function getMyLeagues(userId: string): Promise<LeagueSummary[]> {
  const { data: memberships } = await supabaseAdmin
    .from("league_members")
    .select("league_id, role")
    .eq("user_id", userId);
  if (!memberships?.length) return [];

  const { data: leagues } = await supabaseAdmin
    .from("leagues")
    .select("id, name, owner_id, created_at")
    .in(
      "id",
      memberships.map((m) => m.league_id)
    );
  if (!leagues) return [];

  const roleById = new Map(memberships.map((m) => [m.league_id, m.role]));
  return leagues.map((league) => ({
    ...league,
    role: roleById.get(league.id) ?? "member",
  }));
}

export interface LeagueBoard {
  league: {
    id: string;
    name: string;
    owner_id: string;
    created_at: string;
  };
  isOwner: boolean;
  memberCount: number;
  entries: RankedEntry[];
}

// Board rows come from the existing global leaderboard payload, filtered to
// league members and re-ranked locally. Scores stay cohort-comparable with
// the global board, and opted-out users never appear because the global
// build only includes opted-in users. Members outside the global top-N are
// absent too; the page surfaces "X of Y members ranked".
export async function getLeagueBoard(
  leagueId: string,
  userId: string
): Promise<LeagueBoard | null> {
  const { data: membership } = await supabaseAdmin
    .from("league_members")
    .select("role")
    .eq("league_id", leagueId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!membership) return null;

  const { data: league } = await supabaseAdmin
    .from("leagues")
    .select("id, name, owner_id, created_at")
    .eq("id", leagueId)
    .single();
  if (!league) return null;

  const { data: members } = await supabaseAdmin
    .from("league_members")
    .select("user_id")
    .eq("league_id", leagueId);
  const memberIds = new Set((members ?? []).map((m) => m.user_id));

  const payload = await getLeaderboardData(false, { period: "all" });
  const rows = payload ? Object.values(payload.leaders).flat() : [];
  const entries = rankEntriesByScoreV2(
    rows.filter((entry) => memberIds.has(entry.id))
  );

  return {
    league,
    isOwner: league.owner_id === userId,
    memberCount: memberIds.size,
    entries,
  };
}
