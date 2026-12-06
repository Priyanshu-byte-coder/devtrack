import { NextResponse } from "next/server";
import { refreshLeaderboardCache } from "@/lib/leaderboard";
import { validateCronRequest } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  // Same fail-closed guard as the other cron routes, in every environment.
  const denied = validateCronRequest(req);
  if (denied) return denied;

  try {
    const payload = await refreshLeaderboardCache();
    return NextResponse.json({
      success: true,
      generatedAt: payload.generatedAt,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to refresh leaderboard cache" },
      { status: 500 }
    );
  }
}
