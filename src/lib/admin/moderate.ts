import "server-only";
import { after, NextResponse } from "next/server";
import { addPlayerToBoards, clearLeaderboardCache } from "@/lib/leaderboard";
import { cacheDelete } from "@/lib/metrics-cache";
import { invalidatePublicProfile } from "@/lib/public-profile-tags";
import { isAdminId } from "./access";
import { githubIds, moderate, type ModerationResult } from "./data";
import { MAX_BULK } from "./filters";
import { withAdmin } from "./require-admin";

export const REASON_MIN = 5;
export const REASON_MAX = 500;

export const fail = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

/** A request's JSON object, or an empty one when it isn't that. */
export async function readBody(
  request: Request
): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === "object" ? { ...body } : {};
}

/**
 * The change is saved by now. A cache that can't be cleared is logged, not
 * returned as an error, or the admin would try again for nothing.
 */
async function refreshCaches(results: readonly ModerationResult[]) {
  const logins = results.map(({ login }) => login);
  const listed = results.filter((result) => result.listed);
  const gone = results.filter((result) => !result.listed);
  const steps = [
    ...results.map(
      ({ id }) =>
        () =>
          cacheDelete(`settings:${id}`)
    ),
    // Once for everyone: each call rewrites all three boards.
    () => clearLeaderboardCache({ remove: gone.map(({ login }) => login) }),
    () => logins.forEach(invalidatePublicProfile),
  ];
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      console.error("[admin] Could not clear a cache:", error);
    }
  }
  if (listed.length === 0) return;
  // One at a time, for the same reason. The refresh job adds anyone missed.
  after(async () => {
    for (const { id, login, is_sponsor = false, timezone } of listed) {
      try {
        await addPlayerToBoards({
          id,
          github_login: login,
          is_sponsor,
          timezone,
        });
        invalidatePublicProfile(login);
      } catch (error) {
        console.error("[admin] Could not add player to boards:", error);
      }
    }
  });
}

/** Hides or restores players for a JSON body with a `reason`. */
export function moderatePlayers(
  request: Request,
  read: (body: Record<string, unknown>) => Promise<{
    action: unknown;
    ids: unknown;
  }>
): Promise<Response> {
  return withAdmin(async (admin) => {
    const body = await readBody(request);
    const { action, ids } = await read(body);
    if (action !== "hide" && action !== "restore")
      return fail("Choose to hide or restore.", 400);
    if (
      !Array.isArray(ids) ||
      !ids.every((id): id is string => typeof id === "string") ||
      ids.length < 1 ||
      ids.length > MAX_BULK
    )
      return fail(`Choose 1 to ${MAX_BULK} players.`, 400);
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (reason.length < REASON_MIN || reason.length > REASON_MAX)
      return fail(
        `Give a reason of ${REASON_MIN} to ${REASON_MAX} characters.`,
        400
      );

    const players = [...new Set(ids)];
    try {
      const accounts = await githubIds(players);
      if (accounts.length < players.length)
        return fail(
          players.length === 1
            ? "This player no longer exists."
            : "One of these players no longer exists. Reload and try again.",
          404
        );
      if (accounts.some(isAdminId))
        return fail("Admins can't be hidden or restored here.", 403);

      const results = await moderate(action, players, reason, admin);
      const changed = results.filter((result) => result.changed);
      if (changed.length === 0)
        return fail(
          action === "hide"
            ? "Already hidden. Nothing was changed."
            : "Not hidden. Nothing was changed.",
          409
        );
      await refreshCaches(changed);
      return NextResponse.json({ changed: changed.length });
    } catch (error) {
      console.error(`[admin] Could not ${action} players:`, error);
      return fail("Something went wrong. Nothing was changed.", 500);
    }
  });
}
