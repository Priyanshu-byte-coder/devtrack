import { fetchPublicContributionDays } from "@/lib/contribution-days";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { NextRequest } from "next/server";
import {
  lastSevenDays,
  renderStreakBadge,
} from "@/lib/gamification/stat-badge";
import { svgBadgeResponse } from "@/lib/gamification/badge-response";
import {
  getLastGoodBadge,
  RATE_LIMITED_BADGE_CACHE_CONTROL,
  setLastGoodBadge,
} from "@/lib/gamification/badge-last-good";
import { checkBadgeRateLimit, getBadgeClientIp } from "@/lib/badge-rate-limit";
import { calculateStreakFromDates } from "@/lib/streak";
import { resolveStreakTimeZone } from "@/lib/streak-timezone";
import { logError } from "@/lib/error-handler";
import { profileCacheTagHeaders } from "@/lib/public-profile-tags";
import { normalizeGitHubUsername } from "@/lib/validate-github-username";
import {
  isValidGitHubUsername,
  isPublicBadgeWidgetEnabled,
  invalidUsernameBadgeResponse,
  userNotFoundBadgeResponse,
} from "@/lib/badge-validation";

export const dynamic = "force-dynamic";

const GITHUB_API = "https://api.github.com";
// The CDN keeps a streak for an hour; the short max-age stops GitHub's image
// proxy holding a stale day count.
const STREAK_CACHE_CONTROL =
  "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";

interface StreakData {
  current: number;
  longest: number;
  lastCommitDate: string | null;
  totalActiveDays: number;
  stale?: boolean;
}

async function fetchGitHubWithToken(
  url: string,
  token?: string
): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return githubRequest(url, { headers, cache: "no-store" });
}

/**
 * The member's streak as the profile and leaderboard count it: contribution
 * days (shared with fetchPublicStreak), their freezes and their timezone.
 */
async function fetchStreak(
  username: string
): Promise<StreakData & { complete: boolean; lastWeek: boolean[] }> {
  const { data: user, error } = await supabaseAdmin
    .from("users")
    .select("id,timezone")
    .ilike("github_login", username)
    .single();
  if (error || !user) throw new Error("Badge user unavailable");
  const { data: freezes, error: freezeError } = await supabaseAdmin
    .from("streak_freezes")
    .select("freeze_date")
    .eq("user_id", user.id);
  if (freezeError) throw new Error("Badge freezes unavailable");
  const dates = await fetchPublicContributionDays(username);
  const timeZone = resolveStreakTimeZone(user.timezone, null);
  const freezeDates = new Set((freezes ?? []).map((row) => row.freeze_date));
  const streak = calculateStreakFromDates(dates, freezeDates, timeZone);
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return {
    ...streak,
    complete: dates.complete,
    lastWeek: lastSevenDays(today).map(
      (day) => dates.has(day) || freezeDates.has(day)
    ),
  };
}

export async function GET(req: NextRequest) {
  // ── 1. Rate limiting ────────────────────────────────────────────────────────
  const ip = getBadgeClientIp(req);
  const rateLimit = checkBadgeRateLimit(ip);

  if (!rateLimit.allowed) {
    // A 200, because GitHub's image proxy shows a broken icon for anything else.
    return svgBadgeResponse(renderStreakBadge({ state: "rate-limited" }), req, {
      cacheControl: "no-store",
      extraHeaders: {
        "Retry-After": String(
          Math.max(rateLimit.reset - Math.floor(Date.now() / 1000), 1)
        ),
        "X-RateLimit-Limit": "20",
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(rateLimit.reset),
      },
    });
  }

  // ── 2. Input validation ─────────────────────────────────────────────────────
  const rawUser = req.nextUrl.searchParams.get("user");
  const username = normalizeGitHubUsername(rawUser);

  if (!username || !isValidGitHubUsername(username)) {
    return invalidUsernameBadgeResponse();
  }

  // ── 3. Visibility check & fetch ─────────────────────────────────────────────
  try {
    const isVisible = await isPublicBadgeWidgetEnabled(username, "streak");
    if (!isVisible) {
      return userNotFoundBadgeResponse();
    }

    const streak = await fetchStreak(username);

    if (!streak.complete) {
      // No contribution data to count from (no server GitHub token); show a
      // neutral badge and let caches retry soon rather than publish a 0.
      return svgBadgeResponse(renderStreakBadge({ state: "syncing" }), req, {
        cacheControl: "public, max-age=300, s-maxage=300",
        extraHeaders: profileCacheTagHeaders([username]),
      });
    }

    const svg = renderStreakBadge({
      state: "ok",
      current: streak.current,
      longest: streak.longest,
      lastWeek: streak.lastWeek,
    });
    await setLastGoodBadge("streak", username, svg);
    return svgBadgeResponse(svg, req, {
      cacheControl: STREAK_CACHE_CONTROL,
      extraHeaders: {
        "X-RateLimit-Remaining": String(rateLimit.remaining),
        "X-RateLimit-Reset": String(rateLimit.reset),
        ...profileCacheTagHeaders([username]),
      },
    });
  } catch (error) {
    if (error instanceof GitHubRateLimitError) {
      // Still an image with a 200, so a README (through GitHub's image proxy)
      // shows the last streak or a message instead of a broken icon.
      const lastGood = await getLastGoodBadge("streak", username);
      return svgBadgeResponse(
        lastGood ?? renderStreakBadge({ state: "rate-limited" }),
        req,
        {
          cacheControl: RATE_LIMITED_BADGE_CACHE_CONTROL,
          extraHeaders: {
            "X-DevTrack-Badge": lastGood ? "stale" : "rate-limited",
            ...profileCacheTagHeaders([username]),
          },
        }
      );
    }

    logError(error, {
      endpoint: "/api/badge/streak-shield",
      operation: "generate_badge",
      additionalContext: { username },
    });

    return svgBadgeResponse(renderStreakBadge({ state: "error" }), req, {
      status: 500,
      cacheControl: "public, max-age=60",
    });
  }
}
