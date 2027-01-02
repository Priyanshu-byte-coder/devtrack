import "server-only";
import { after, NextResponse } from "next/server";
import { addPlayerToBoards, clearLeaderboardCache } from "@/lib/leaderboard";
import { cacheDelete } from "@/lib/metrics-cache";
import { invalidatePublicProfile } from "@/lib/public-profile-tags";
import { isAdminId } from "./access";
import { getPlayer, moderate, type ModerationResult } from "./data";
import { withAdmin } from "./require-admin";

export const REASON_MIN = 5;
export const REASON_MAX = 500;

const fail = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

/**
 * The change is saved by now. A cache that can't be cleared is logged, not
 * returned as an error, or the admin would try again for nothing.
 */
async function refreshCaches(id: string, result: ModerationResult) {
  const { login, listed = false } = result;
  const steps = [
    () => cacheDelete(`settings:${id}`),
    () => clearLeaderboardCache({ remove: listed ? [] : [login] }),
    () => invalidatePublicProfile(login),
  ];
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      console.error("[admin] Could not clear a cache:", error);
    }
  }
  if (!listed) return;
  after(() =>
    addPlayerToBoards({
      id,
      github_login: login,
      is_sponsor: result.is_sponsor ?? false,
      timezone: result.timezone,
    })
      .then(() => invalidatePublicProfile(login))
      .catch((error) =>
        console.error("[admin] Could not add player to boards:", error)
      )
  );
}

/** POST /api/admin/players/[id]/hide and /restore, with a JSON `reason`. */
export function moderationRoute(action: "hide" | "restore") {
  return (
    request: Request,
    { params }: { params: Promise<{ id: string }> }
  ): Promise<Response> =>
    withAdmin(async (admin) => {
      const body: unknown = await request.json().catch(() => null);
      const given =
        body && typeof body === "object" && "reason" in body
          ? body.reason
          : null;
      const reason = typeof given === "string" ? given.trim() : "";
      if (reason.length < REASON_MIN || reason.length > REASON_MAX)
        return fail(
          `Give a reason of ${REASON_MIN} to ${REASON_MAX} characters.`,
          400
        );

      const { id } = await params;
      try {
        const player = await getPlayer(id);
        if (!player) return fail("This player no longer exists.", 404);
        if (isAdminId(player.github_id))
          return fail("Admins can't be hidden or restored here.", 403);

        const result = await moderate(action, id, reason, admin);
        if (!result) return fail("This player no longer exists.", 404);
        if (!result.changed)
          return fail(
            action === "hide"
              ? "This player is already hidden."
              : "This player isn't hidden.",
            409
          );
        await refreshCaches(id, result);
        return NextResponse.json({ listed: result.listed ?? false });
      } catch (error) {
        console.error(`[admin] Could not ${action} a player:`, error);
        return fail("Something went wrong. Nothing was changed.", 500);
      }
    });
}
