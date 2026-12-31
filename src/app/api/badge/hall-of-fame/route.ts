import type { NextRequest } from "next/server";
import { svgBadgeResponse } from "@/lib/gamification/badge-response";
import { checkBadgeRateLimit, getBadgeClientIp } from "@/lib/badge-rate-limit";
import { profileCacheTagHeaders } from "@/lib/public-profile-tags";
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
import {
  parseClassicTheme,
  renderHallOfFameClassic,
  renderHallOfFameClassicMessage,
} from "@/lib/gamification/hall-of-fame-classic";
import type { HallOfFameData } from "@/lib/gamification/hall-of-fame-types";
import type { CardImages } from "@/lib/gamification/hall-of-fame-card";

export const dynamic = "force-dynamic";

// The numbers behind the card change once a day (the leaderboard cron), so
// the CDN keeps a card for six hours; the short max-age stops GitHub's image
// proxy from holding it much longer than that.
const CARD_CACHE_CONTROL =
  "public, max-age=3600, s-maxage=21600, stale-while-revalidate=86400";
const MISSING_CACHE_CONTROL = "public, max-age=300, s-maxage=300";
// A card drawn while an avatar or logo fetch timed out or hit a GitHub error
// shows lettered tiles in their place. That fallback is temporary, so it is
// cached for minutes rather than hours: the card is drawn again with the
// images soon, but a slow avatar host doesn't make every README view
// re-render the card and refetch its images.
const INCOMPLETE_CACHE_CONTROL = "public, max-age=60, s-maxage=300";

/** Logos each style draws; the rest are summed up as "+N". */
const LOGO_LIMIT = { arcade: 14, classic: 12 } as const;

/**
 * `style=classic` is the quiet, GitHub-panel version (themes light / dark);
 * anything else is the arcade trophy shelf (themes arcade / daylight /
 * terminal / synthwave).
 */
function cardRenderer(params: URLSearchParams) {
  if (params.get("style") === "classic") {
    const theme = parseClassicTheme(params.get("theme"));
    return {
      logoLimit: LOGO_LIMIT.classic,
      card: (data: HallOfFameData, images: CardImages) =>
        renderHallOfFameClassic(data, images, theme),
      message: (text: string) => renderHallOfFameClassicMessage(text, theme),
    };
  }
  const theme = parseCardTheme(params.get("theme"));
  return {
    logoLimit: LOGO_LIMIT.arcade,
    card: (data: HallOfFameData, images: CardImages) =>
      renderHallOfFameCard(data, images, theme),
    message: (text: string) => renderHallOfFameMessage(text, theme),
  };
}

/**
 * GET /api/badge/hall-of-fame?user=<login>[&style=classic][&theme=<theme>]
 *
 * The README Hall of Fame card: tier, six medal tracks and the 1k+ star
 * projects the member has merged into. Built only from stored DevTrack data,
 * so it never calls the GitHub API (avatars come from the avatar CDN).
 */
export async function GET(req: NextRequest) {
  const render = cardRenderer(req.nextUrl.searchParams);

  const rateLimit = checkBadgeRateLimit(getBadgeClientIp(req), "stored");
  if (!rateLimit.allowed) {
    // A 200, because GitHub's image proxy shows a broken icon for anything else.
    return svgBadgeResponse(
      render.message("Too many requests, try again soon"),
      req,
      {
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
    return svgBadgeResponse(render.message("Missing or invalid user"), req, {
      status: 400,
      cacheControl: "no-store",
    });
  }

  try {
    const data = await getHallOfFameForLogin(username);
    if (!data) {
      // Same answer for unknown and private profiles.
      return svgBadgeResponse(
        render.message("No public DevTrack profile"),
        req,
        { status: 404, cacheControl: MISSING_CACHE_CONTROL }
      );
    }

    const logoOwners =
      data.showOpenSource === false
        ? []
        : data.orgs.slice(0, render.logoLimit).map((o) => o.owner);
    const [avatars, logos] = await Promise.all([
      avatarDataUris([data.login], 96),
      logoOwners.length
        ? avatarDataUris(logoOwners, 48)
        : Promise.resolve({ uris: {}, incomplete: false }),
    ]);

    const svg = render.card(data, {
      avatar: avatars.uris[data.login] ?? null,
      logos: logos.uris,
    });
    return svgBadgeResponse(svg, req, {
      cacheControl:
        avatars.incomplete || logos.incomplete
          ? INCOMPLETE_CACHE_CONTROL
          : CARD_CACHE_CONTROL,
      extraHeaders: profileCacheTagHeaders([username]),
    });
  } catch (error) {
    logError(error, {
      endpoint: "/api/badge/hall-of-fame",
      operation: "generate_card",
      additionalContext: { username },
    });
    return svgBadgeResponse(render.message("Hall of Fame unavailable"), req, {
      status: 500,
      cacheControl: "public, max-age=60",
    });
  }
}
