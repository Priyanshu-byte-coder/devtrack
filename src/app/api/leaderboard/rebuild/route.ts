import { toDatabaseJson } from "@/lib/database-json";
import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import {
  buildLeaderboard,
  getLeaderboardCacheKey,
  LEADERBOARD_KEEP_SECONDS,
  LEADERBOARD_PERIODS,
  setMemoryCachedLeaderboard,
} from "@/lib/leaderboard";
import { cacheSet, invalidateLeaderboardCache } from "@/lib/metrics-cache";
import { supabaseAdmin, isSupabaseAdminAvailable } from "@/lib/supabase";
import { safeCompare } from "@/lib/crypto";

export async function POST(req: NextRequest) {
  // Header only. A `?token=` fallback would write the secret into access logs,
  // proxy logs and Referer headers.
  const token = req.headers.get("x-devtrack-rebuild-token");
  const expected = process.env.LEADERBOARD_REBUILD_TOKEN;
  if (!expected || !safeCompare(token ?? "", expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    let latestGeneratedAt = new Date().toISOString();

    for (const period of LEADERBOARD_PERIODS) {
      const payload = await buildLeaderboard({ period });
      const cacheKey = getLeaderboardCacheKey(period);
      await invalidateLeaderboardCache(period);
      await cacheSet(cacheKey, payload, LEADERBOARD_KEEP_SECONDS);
      setMemoryCachedLeaderboard(payload, period);
      latestGeneratedAt = payload.generatedAt;

      if (isSupabaseAdminAvailable) {
        try {
          const now = new Date().toISOString();
          const expiresAt = new Date(
            Date.now() + LEADERBOARD_KEEP_SECONDS * 1000
          ).toISOString();
          await supabaseAdmin.from("leaderboard_cache").upsert(
            {
              key: cacheKey,
              payload: toDatabaseJson(payload),
              generated_at: now,
              expires_at: expiresAt,
              building_until: null,
              updated_at: now,
            },
            { onConflict: "key" }
          );
        } catch (err) {
          console.warn(
            "[Leaderboard] Failed to persist cache to Supabase during rebuild:",
            err
          );
        }
      }
    }

    revalidateTag("leaderboard", { expire: 0 });

    return NextResponse.json({ ok: true, generatedAt: latestGeneratedAt });
  } catch (err) {
    console.error("[Leaderboard] Rebuild failed:", err);
    return NextResponse.json({ error: "Rebuild failed" }, { status: 500 });
  }
}
