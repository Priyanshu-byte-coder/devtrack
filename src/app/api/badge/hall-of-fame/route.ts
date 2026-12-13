import type { NextRequest } from "next/server";
import { svgBadgeResponse } from "@/lib/gamification/badge-response";
import { checkBadgeRateLimit, getBadgeClientIp } from "@/lib/badge-rate-limit";
import { logError } from "@/lib/error-handler";
import { normalizeGitHubUsername } from "@/lib/validate-github-username";
import { isValidGitHubUsername } from "@/lib/badge-validation";
import { getHallOfFameForLogin } from "@/lib/gamification/hall-of-fame";
import { avatarDataUris } from "@/lib/gamification/avatar-data-uri";
import {
  parseCardTheme,
  renderHallOfFameCard,
  renderHallOfFameMessage,
} from "@/lib/gamification/hall-of-fame-card";

export const dynamic = "force-dynamic";

// The numbers behind the card change once a day (the leaderboard cron), so
// the CDN keeps a card for six hours; the short max-age stops GitHub's image
// proxy from holding it much longer than that.
const CARD_CACHE_CONTROL =
  "public, max-age=3600, s-maxage=21600, stale-while-revalidate=86400";
const MISSING_CACHE_CONTROL = "public, max-age=300, s-maxage=300";

/** Logos drawn on the card; the rest are summed up in a "+N" tile. */
const LOGO_LIMIT = 14;

/**
 * GET /api/badge/hall-of-fame?user=<login>&theme=<arcade|daylight|terminal|synthwave>
 *
 * The README Hall of Fame card: tier, six medal tracks and the 1k+ star
 * projects the member has merged into. Built only from stored DevTrack data,
 * so it never calls the GitHub API (avatars come from the avatar CDN).
 */
export async function GET(req: NextRequest) {
  const theme = parseCardTheme(req.nextUrl.searchParams.get("theme"));

  const rateLimit = checkBadgeRateLimit(getBadgeClientIp(req));
  if (!rateLimit.allowed) {
    return svgBadgeResponse(
      renderHallOfFameMessage("Too many requests, try again soon", theme),
      req,
      {
        status: 429,
        cacheControl: "no-store",
        extraHeaders: {
          "Retry-After": String(
            Math.max(rateLimit.reset - Math.floor(Date.now() / 1000), 1)
          ),
        },
      }
    );
  }

  const username = normalizeGitHubUsername(
    req.nextUrl.searchParams.get("user")
  );
  if (!username || !isValidGitHubUsername(username)) {
    return svgBadgeResponse(
      renderHallOfFameMessage("Missing or invalid user", theme),
      req,
      { status: 400, cacheControl: "no-store" }
    );
  }

  try {
    const data = await getHallOfFameForLogin(username);
    if (!data) {
      // Same answer for unknown and private profiles.
      return svgBadgeResponse(
        renderHallOfFameMessage("No public DevTrack profile", theme),
        req,
        { status: 404, cacheControl: MISSING_CACHE_CONTROL }
      );
    }

    const logoOwners = data.orgs.slice(0, LOGO_LIMIT).map((o) => o.owner);
    const [avatars, logos] = await Promise.all([
      avatarDataUris([data.login], 96),
      avatarDataUris(logoOwners, 48),
    ]);

    const svg = renderHallOfFameCard(
      data,
      { avatar: avatars[data.login] ?? null, logos },
      theme
    );
    return svgBadgeResponse(svg, req, { cacheControl: CARD_CACHE_CONTROL });
  } catch (error) {
    logError(error, {
      endpoint: "/api/badge/hall-of-fame",
      operation: "generate_card",
      additionalContext: { username },
    });
    return svgBadgeResponse(
      renderHallOfFameMessage("Hall of Fame unavailable", theme),
      req,
      { status: 500, cacheControl: "public, max-age=60" }
    );
  }
}
