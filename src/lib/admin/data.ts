import "server-only";
import {
  LEADERBOARD_PERIODS,
  savedLeaderboard,
  type LeaderboardPeriod,
} from "@/lib/leaderboard";
import { supabaseAdmin } from "@/lib/supabase-admin";
import type { Database } from "@/types/supabase";
import { demoAdmin, isAdminDemo } from "./demo";
import { toQuery, type PlayerFilters } from "./filters";
import type { LinkInput } from "./links";
import type {
  ActionList,
  AdminActionName,
  AdminLink,
  CreateLinkResult,
  Growth,
  JobRow,
  Overview,
  PlayerDetail,
  PlayerList,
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

export async function getPlayer(id: string): Promise<PlayerDetail | null> {
  if (isAdminDemo()) return demoAdmin.getPlayer(id);
  return (await call("admin_get_player", {
    p_user_id: id,
  })) as PlayerDetail | null;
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
  /** False when the player was already hidden, or already restored. */
  changed: boolean;
  login: string;
  /** Restored, and back on the leaderboard. */
  listed?: boolean;
  is_sponsor?: boolean;
  timezone?: string | null;
}

export async function moderate(
  action: "hide" | "restore",
  id: string,
  reason: string,
  admin: Admin
): Promise<ModerationResult | null> {
  if (isAdminDemo()) return demoAdmin.moderate(action, id, reason, admin);
  return (await call(
    action === "hide" ? "admin_hide_player" : "admin_restore_player",
    {
      p_user_id: id,
      p_reason: reason,
      p_actor_id: admin.githubId,
      p_actor_login: admin.login,
    }
  )) as ModerationResult | null;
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
