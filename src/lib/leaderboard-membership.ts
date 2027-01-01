import "server-only";
import { supabaseAdmin } from "@/lib/supabase";

/**
 * - `out`: private profile or not opted in, so no rank is coming.
 * - `new`: joined in the last day; their rank is being counted.
 * - `member`: joined earlier, so a missing rank isn't seconds away.
 */
export type LeaderboardMembership = "out" | "new" | "member";

const NEW_FOR_MS = 24 * 60 * 60 * 1000;

export async function leaderboardMembership(
  who: { id: string } | { login: string }
): Promise<LeaderboardMembership> {
  try {
    const users = supabaseAdmin
      .from("users")
      .select("is_public, leaderboard_opt_in, public_since");
    const { data } = await (
      "id" in who
        ? users.eq("id", who.id)
        : // `_` is a wildcard in ilike, and managed GitHub logins contain it.
          users.ilike("github_login", who.login.replace(/[\\%_]/g, "\\$&"))
    )
      .limit(1)
      .maybeSingle();
    if (data?.is_public !== true || data.leaderboard_opt_in !== true)
      return "out";
    const since = Date.parse(data.public_since ?? "");
    return Date.now() - since < NEW_FOR_MS ? "new" : "member";
  } catch {
    return "out";
  }
}
