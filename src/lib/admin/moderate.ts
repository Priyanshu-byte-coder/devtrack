import "server-only";
import { revalidateTag } from "next/cache";
import { after, NextResponse } from "next/server";
import { addPlayerToBoards, clearLeaderboardCache } from "@/lib/leaderboard";
import { LEADERBOARD_PLACES_TAG } from "@/lib/leaderboard-places";
import { cacheDelete } from "@/lib/metrics-cache";
import {
  invalidateBoardPages,
  invalidatePublicProfile,
} from "@/lib/public-profile-tags";
import { isAdminId } from "./access";
import { githubIds, moderate, type ModerationResult } from "./data";
import { MAX_BULK } from "./filters";
import { withAdmin } from "./require-admin";
import { fail, readBody } from "./respond";

export const REASON_MIN = 5;
export const REASON_MAX = 500;

/**
 * The change is saved by now. A cache that can't be cleared is logged, not
 * returned as an error, or the admin would try again for nothing.
 */
async function attempt(what: string, step: () => unknown) {
  try {
    await step();
  } catch (error) {
    console.error(`[admin] Could not ${what}:`, error);
  }
}

async function refreshCaches(changed: readonly ModerationResult[]) {
  const listed = changed.filter((player) => player.listed);
  const gone = changed.filter((player) => !player.listed);
  const steps = [
    ...changed.map(
      ({ id }) =>
        () =>
          cacheDelete(`settings:${id}`)
    ),
    // Once for everyone: each call rewrites all three boards. By id too: the
    // boards keep the old name of someone who renamed.
    () =>
      clearLeaderboardCache({
        remove: gone.map(({ login }) => login),
        removeIds: gone.map(({ id }) => id),
      }),
    () => revalidateTag(LEADERBOARD_PLACES_TAG, { expire: 0 }),
    ...changed.map(
      ({ login }) =>
        () =>
          invalidatePublicProfile(login)
    ),
    // Last, so the pages are rendered again from what was cleared above.
    invalidateBoardPages,
  ];
  for (const step of steps) await attempt("clear a cache", step);

  if (listed.length === 0) return;
  after(async () => {
    // One at a time: each one reads and rewrites the same boards. The refresh
    // job adds anyone who is missed.
    for (const { id, login, is_sponsor = false, timezone } of listed)
      await attempt("add a player to the boards", async () => {
        await addPlayerToBoards({
          id,
          github_login: login,
          is_sponsor,
          timezone,
        });
        invalidatePublicProfile(login);
      });
    await attempt("clear a cache", invalidateBoardPages);
  });
}

/**
 * Hides or restores players, all or none, for a JSON body with a `reason`.
 * `read` says what to do with whom.
 */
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
    const one = players.length === 1;
    try {
      const accounts = await githubIds(players);
      if (accounts.length < players.length)
        return fail(
          one
            ? "This player no longer exists."
            : "One of these players no longer exists. Reload and try again.",
          404
        );
      if (action === "hide" && accounts.some(isAdminId))
        return fail("Admins can't be hidden.", 403);
      // Hidden first, made an admin later: another admin has to decide.
      if (action === "restore" && accounts.includes(admin.githubId))
        return fail("You can't restore yourself. Ask another admin.", 403);

      const results = await moderate(action, players, reason, admin);
      const changed = results.filter((result) => result.changed);
      if (changed.length === 0)
        return fail(
          action === "hide"
            ? `${one ? "This player is" : "These players are"} already hidden.`
            : `${one ? "This player isn't" : "These players aren't"} hidden.`,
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
