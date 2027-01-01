import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getLeaderboardData } from "@/lib/leaderboard";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";
import { getServerSession } from "@/lib/server-session";
import { supabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const PER_MINUTE = 30;
const limiter = createMemoryFixedWindowRateLimiter({ windowMs: 60_000 });

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * Whether the signed-in player is on a saved board yet. A new player's rank
 * takes a few seconds to count after sign-in; RankWatcher asks this until it
 * is there. It reads the board the pages show, so "ready" means a refresh
 * of the page has the rank.
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const githubId = session?.githubId;
  if (!githubId) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_STORE }
    );
  }

  const { allowed, reset } = limiter.check(String(githubId), PER_MINUTE);
  if (!allowed) {
    const wait = Math.max(1, reset - Math.floor(Date.now() / 1000));
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(wait) } }
    );
  }

  const period =
    req.nextUrl.searchParams.get("board") === "month" ? "month" : "all";
  const answer = (state: "ready" | "pending" | "private") =>
    NextResponse.json({ state }, { headers: NO_STORE });

  try {
    const { data: user, error } = await supabaseAdmin
      .from("users")
      .select("id, is_public, leaderboard_opt_in")
      .eq("github_id", githubId)
      .maybeSingle();
    if (error || !user) return answer("pending");
    if (!user.is_public || !user.leaderboard_opt_in) return answer("private");

    const board = await getLeaderboardData(false, { period });
    const onBoard = Object.values(board?.leaders ?? {}).some((rows) =>
      rows.some((row) => row.id === user.id)
    );
    return answer(onBoard ? "ready" : "pending");
  } catch {
    return answer("pending");
  }
}
