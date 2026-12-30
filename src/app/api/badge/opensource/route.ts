import { NextRequest } from "next/server";
import { svgBadgeResponse } from "@/lib/gamification/badge-response";
import { renderOpenSourceBadge } from "@/lib/gamification/stat-badge";
import { checkBadgeRateLimit, getBadgeClientIp } from "@/lib/badge-rate-limit";
import { logError } from "@/lib/error-handler";
import { profileCacheTagHeaders } from "@/lib/public-profile-tags";
import { normalizeGitHubUsername } from "@/lib/validate-github-username";
import {
  isValidGitHubUsername,
  invalidUsernameBadgeResponse,
  userNotFoundBadgeResponse,
} from "@/lib/badge-validation";
import { getOpenSourceContributionsForUser } from "@/lib/open-source-contributions";

export const dynamic = "force-dynamic";

const CACHE_CONTROL =
  "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";

export async function GET(req: NextRequest) {
  const ip = getBadgeClientIp(req);
  const rl = checkBadgeRateLimit(ip);
  if (!rl.allowed) {
    // Still an image, so a README shows a badge rather than a broken icon.
    return svgBadgeResponse(
      renderOpenSourceBadge({ state: "rate-limited" }),
      req,
      {
        status: 429,
        cacheControl: "no-store",
        extraHeaders: {
          "Retry-After": String(
            Math.max(rl.reset - Math.floor(Date.now() / 1000), 1)
          ),
          "X-RateLimit-Limit": "20",
          "X-RateLimit-Remaining": "0",
          "X-RateLimit-Reset": String(rl.reset),
        },
      }
    );
  }

  const rawUser = req.nextUrl.searchParams.get("user") ?? "";
  const username = normalizeGitHubUsername(rawUser);
  if (!username || !isValidGitHubUsername(username)) {
    return invalidUsernameBadgeResponse();
  }

  try {
    const { isMember, hidden, owners } =
      await getOpenSourceContributionsForUser(username);
    if (!isMember || hidden) {
      return userNotFoundBadgeResponse();
    }

    const svg = renderOpenSourceBadge({
      state: "ok",
      orgs: owners.length,
      mergedPrs: owners.reduce((sum, o) => sum + o.totalMergedPrs, 0),
    });
    return svgBadgeResponse(svg, req, {
      cacheControl: CACHE_CONTROL,
      extraHeaders: profileCacheTagHeaders([username]),
    });
  } catch (error) {
    logError(error, {
      endpoint: "/api/badge/opensource",
      operation: "generate_badge",
      additionalContext: { username },
    });
    return svgBadgeResponse(renderOpenSourceBadge({ state: "error" }), req, {
      status: 500,
      cacheControl: "public, max-age=60",
    });
  }
}
