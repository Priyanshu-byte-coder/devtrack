import "server-only";
import {
  LEADERBOARD_PERIODS,
  savedLeaderboard,
  type LeaderboardPeriod,
} from "@/lib/leaderboard";
import { supabaseAdmin } from "@/lib/supabase-admin";
import type { Database } from "@/types/supabase";
import { demoAdmin, isAdminDemo } from "./demo";
import {
  cleanQuery,
  INSIGHT_RANGES,
  PAGE_SIZE,
  toQuery,
  type InsightFilters,
  type PlacesFilters,
  type PlayerFilters,
} from "./filters";
import type { LinkInput } from "./links";
import type {
  ActionList,
  AdminActionName,
  AdminLink,
  AdminPlayer,
  CreateLinkResult,
  Flag,
  Growth,
  Insights,
  JobRow,
  Overview,
  PlaceList,
  PlaceOptions,
  PlayerDetail,
  PlayerList,
  SavedView,
} from "./types";
import type { Admin } from "./require-admin";

/**
 * Everything /admin reads and changes. Callers check for an admin first
 * (requireAdminPage, withAdmin). No email, token, webhook address or IP
 * address comes back from any of these.
 */
type Functions = Database["public"]["Functions"];

/** A spreadsheet of more players than this needs narrower filters. */
export const EXPORT_LIMIT = 5000;

async function call<Name extends keyof Functions>(
  name: Name,
  args?: Functions[Name]["Args"]
): Promise<unknown> {
  const { data, error } = await supabaseAdmin.rpc(name, args as never);
  if (error) throw new Error(`${name} failed: ${error.message}`);
  return data;
}

export async function listPlayers(
  filters: PlayerFilters,
  limit?: number
): Promise<PlayerList> {
  const query = toQuery(filters, { limit });
  if (isAdminDemo()) return demoAdmin.listPlayers(query);
  // undefined values drop out of the JSON the database gets.
  return (await call("admin_list_players", { p: query })) as PlayerList;
}

/** The player with exactly this username; the newest one if it was reused. */
export async function findPlayer(
  username: string
): Promise<AdminPlayer | null> {
  const login = cleanQuery(username);
  if (!login) return null;
  if (isAdminDemo()) return demoAdmin.findPlayer(login);
  const { rows } = (await call("admin_list_players", {
    p: { login, limit: 1 },
  })) as PlayerList;
  return rows[0] ?? null;
}

export async function getPlayer(id: string): Promise<PlayerDetail | null> {
  // Postgres refuses a null character instead of finding nobody.
  if (id.includes("\0")) return null;
  if (isAdminDemo()) return demoAdmin.getPlayer(id);
  return (await call("admin_get_player", {
    p_user_id: id,
  })) as PlayerDetail | null;
}

export async function listPlaceOptions(): Promise<PlaceOptions> {
  if (isAdminDemo()) return demoAdmin.placeOptions();
  return (await call("admin_place_options")) as PlaceOptions;
}

export async function listPlaces(
  { page, ...filters }: PlacesFilters,
  limit = PAGE_SIZE
): Promise<PlaceList> {
  const query = { ...filters, limit, offset: (page - 1) * limit };
  if (isAdminDemo()) return demoAdmin.listPlaces(query);
  return (await call("admin_places", { p: query })) as PlaceList;
}

export async function getInsights(filters: InsightFilters): Promise<Insights> {
  const step = INSIGHT_RANGES.find(({ days }) => days === filters.days)!.step;
  const query = { ...filters, step };
  if (isAdminDemo()) return demoAdmin.insights(query);
  return (await call("admin_insights", { p: query })) as Insights;
}

export async function listViews(): Promise<SavedView[]> {
  if (isAdminDemo()) return demoAdmin.listViews();
  return (await call("admin_list_views")) as SavedView[];
}

/** False when the name is taken, or there are too many views. */
export async function saveView(
  name: string,
  query: string,
  admin: Admin
): Promise<boolean> {
  if (isAdminDemo()) return demoAdmin.saveView(name, query, admin);
  return (await call("admin_save_view", {
    p_name: name,
    p_query: query,
    p_actor_id: admin.githubId,
    p_actor_login: admin.login,
  })) as boolean;
}

export async function deleteView(id: string, admin: Admin): Promise<boolean> {
  if (isAdminDemo()) return demoAdmin.deleteView(id, admin);
  return (await call("admin_delete_view", {
    p_id: id,
    p_actor_id: admin.githubId,
    p_actor_login: admin.login,
  })) as boolean;
}

export async function getOverview(): Promise<Overview> {
  if (isAdminDemo()) return demoAdmin.overview();
  return (await call("admin_overview")) as Overview;
}

export async function listJobs(): Promise<JobRow[]> {
  if (isAdminDemo()) return demoAdmin.jobs();
  return (await call("admin_list_jobs")) as JobRow[];
}

export async function listActions(
  page: number,
  limit: number,
  action?: AdminActionName
): Promise<ActionList> {
  const offset = (page - 1) * limit;
  if (isAdminDemo()) return demoAdmin.listActions(limit, offset, action);
  return (await call("admin_list_actions", {
    p_limit: limit,
    p_offset: offset,
    p_action: action ?? null,
  })) as ActionList;
}

export interface SavedBoard {
  period: LeaderboardPeriod;
  /** Null when no board is saved. */
  generatedAt: string | null;
  players: number;
  outdated: boolean;
}

export async function listSavedBoards(): Promise<SavedBoard[]> {
  if (isAdminDemo()) return demoAdmin.boards();
  return Promise.all(
    LEADERBOARD_PERIODS.map(async (period) => {
      const board = await savedLeaderboard(period, { allowStale: true });
      return {
        period,
        generatedAt: board?.generatedAt ?? null,
        players: board?.leaders.commits.length ?? 0,
        outdated: board?.outdated === true,
      };
    })
  );
}

export async function logExport(admin: Admin, note: string): Promise<void> {
  if (isAdminDemo()) return demoAdmin.logExport(admin, note);
  await call("admin_log_export", {
    p_actor_id: admin.githubId,
    p_actor_login: admin.login,
    p_note: note,
  });
}

export interface ModerationResult {
  id: string;
  /** False when the player was already hidden, or already restored. */
  changed: boolean;
  login: string;
  /** Restored, and back on the leaderboard. */
  listed?: boolean;
  is_sponsor?: boolean;
  timezone?: string | null;
}

/** The GitHub ids of these players, to tell admins among them. */
export async function githubIds(ids: readonly string[]): Promise<string[]> {
  if (isAdminDemo()) return demoAdmin.githubIds(ids);
  const { data, error } = await supabaseAdmin
    .from("users")
    .select("github_id")
    .in("id", [...ids]);
  if (error) throw new Error(`Could not look up players: ${error.message}`);
  return data.map((row) => row.github_id);
}

/** Hides or restores players: all of them, or none when one fails. */
export async function moderate(
  action: "hide" | "restore",
  ids: readonly string[],
  reason: string,
  admin: Admin
): Promise<ModerationResult[]> {
  if (isAdminDemo()) return demoAdmin.moderate(action, ids, reason, admin);
  return (await call("admin_moderate_players", {
    p_action: action,
    p_user_ids: [...ids],
    p_reason: reason,
    p_actor_id: admin.githubId,
    p_actor_login: admin.login,
  })) as ModerationResult[];
}

/**
 * Marks a player as checked, or takes the mark back. `seen` has the flags the
 * admin was shown: nothing changes when there is a new one. Null for an unknown
 * player.
 */
export async function review(
  id: string,
  checked: boolean,
  seen: Flag[] | null,
  note: string | null,
  admin: Admin
): Promise<{ changed: boolean } | null> {
  if (isAdminDemo()) return demoAdmin.review(id, checked, seen, note, admin);
  return (await call("admin_review_player", {
    p_user_id: id,
    p_checked: checked,
    p_flags: seen,
    p_note: note,
    p_actor_id: admin.githubId,
    p_actor_login: admin.login,
  })) as { changed: boolean } | null;
}

/** `days` is how far back the period-bound numbers look, 1 to 365. */
export async function getGrowth(days: number): Promise<Growth> {
  if (isAdminDemo()) return demoAdmin.growth(days);
  return (await call("admin_growth", { p_days: days })) as Growth;
}

/** Links in use first, then archived ones, each newest first. */
export async function listLinks(): Promise<AdminLink[]> {
  if (isAdminDemo()) return demoAdmin.listLinks();
  return (await call("admin_list_links")) as AdminLink[];
}

/** `link` comes from parseLinkInput(), which checks every field. */
export async function createLink(
  link: LinkInput,
  admin: Admin
): Promise<CreateLinkResult> {
  if (isAdminDemo()) return demoAdmin.createLink(link, admin);
  return (await call("admin_create_link", {
    p: link,
    p_actor_id: admin.githubId,
    p_actor_login: admin.login,
  })) as CreateLinkResult;
}

/** Archives or restores a link. Null for an unknown code. */
export async function setLinkArchived(
  code: string,
  archived: boolean,
  admin: Admin
): Promise<AdminLink | null> {
  if (isAdminDemo()) return demoAdmin.setLinkArchived(code, archived, admin);
  return (await call("admin_archive_link", {
    p_code: code,
    p_archived: archived,
    p_actor_id: admin.githubId,
    p_actor_login: admin.login,
  })) as AdminLink | null;
}
