import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { NextRequest } from "next/server";
import { renderCommitsBadge } from "@/lib/gamification/stat-badge";
import { svgBadgeResponse } from "@/lib/gamification/badge-response";
import {
  getLastGoodBadge,
  RATE_LIMITED_BADGE_CACHE_CONTROL,
  setLastGoodBadge,
} from "@/lib/gamification/badge-last-good";
import { checkBadgeRateLimit, getBadgeClientIp } from "@/lib/badge-rate-limit";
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
// Counts come from GitHub search, so the CDN keeps them for an hour; the
// short max-age stops GitHub's image proxy holding last month's number.
const COMMITS_CACHE_CONTROL =
  "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";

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

/** GitHub couldn't finish counting, so its total can't be shown. */
class IncompleteCountError extends Error {}

async function fetchCommitsThisMonth(
  username: string,
  now: Date,
  token?: string
): Promise<number> {
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const sinceStr = since.toISOString().slice(0, 10);

  const url = new URL(`${GITHUB_API}/search/commits`);
  url.searchParams.set("q", `author:${username} author-date:>=${sinceStr}`);
  url.searchParams.set("per_page", "1");

  const searchRes = await fetchGitHubWithToken(url.toString(), token);

  if (!searchRes.ok) {
    const errorBody = await searchRes.text();
    console.error(`GitHub API error fetching commits for ${username}:`, {
      status: searchRes.status,
      url: url.toString(),
      body: errorBody,
    });
    // A failed search is not a zero count; let the route show the error badge.
    throw new Error(`GitHub commit search failed with ${searchRes.status}`);
  }

  const data = (await searchRes.json()) as {
    total_count: number;
    incomplete_results?: boolean;
  };
  // Set when the search timed out, and for a login GitHub can't find, where
  // the total is everyone's commits.
  if (data.incomplete_results) {
    throw new IncompleteCountError("GitHub commit search was incomplete");
  }
  return data.total_count || 0;
}

export async function GET(req: NextRequest) {
  // ── 1. Rate limiting ────────────────────────────────────────────────────────
  const ip = getBadgeClientIp(req);
  const rateLimit = checkBadgeRateLimit(ip);

  if (!rateLimit.allowed) {
    // A 200, because GitHub's image proxy shows a broken icon for anything else.
    return svgBadgeResponse(
      renderCommitsBadge({ state: "rate-limited" }),
      req,
      {
        cacheControl: "no-store",
        extraHeaders: {
          "Retry-After": String(
            Math.max(rateLimit.reset - Math.floor(Date.now() / 1000), 1)
          ),
          "X-RateLimit-Limit": "20",
          "X-RateLimit-Remaining": "0",
          "X-RateLimit-Reset": String(rateLimit.reset),
        },
      }
    );
  }

  // ── 2. Input validation ─────────────────────────────────────────────────────
  const rawUser = req.nextUrl.searchParams.get("user");
  const username = normalizeGitHubUsername(rawUser);

  if (!username || !isValidGitHubUsername(username)) {
    return invalidUsernameBadgeResponse();
  }

  // ── 3. Visibility check & fetch ─────────────────────────────────────────────
  try {
    const isVisible = await isPublicBadgeWidgetEnabled(
      username,
      "contributions"
    );
    if (!isVisible) {
      return userNotFoundBadgeResponse();
    }

    const githubToken = process.env.GITHUB_TOKEN;
    const now = new Date();
    const commits = await fetchCommitsThisMonth(username, now, githubToken);
    const daysInMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)
    ).getUTCDate();
    const svg = renderCommitsBadge({
      state: "ok",
      commits,
      month: now.getUTCMonth(),
      year: now.getUTCFullYear(),
      monthProgress: now.getUTCDate() / daysInMonth,
    });
    await setLastGoodBadge("commits", username, svg);
    return svgBadgeResponse(svg, req, {
      cacheControl: COMMITS_CACHE_CONTROL,
      extraHeaders: {
        "X-RateLimit-Remaining": String(rateLimit.remaining),
        "X-RateLimit-Reset": String(rateLimit.reset),
        ...profileCacheTagHeaders([username]),
      },
    });
  } catch (error) {
    if (
      error instanceof GitHubRateLimitError ||
      error instanceof IncompleteCountError
    ) {
      // Still an image with a 200, so a README (through GitHub's image proxy)
      // shows the last count or a message instead of a broken icon.
      const lastGood = await getLastGoodBadge("commits", username);
      return svgBadgeResponse(
        lastGood ?? renderCommitsBadge({ state: "rate-limited" }),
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
      endpoint: "/api/badge/commits",
      operation: "generate_badge",
      additionalContext: { username },
    });

    return svgBadgeResponse(renderCommitsBadge({ state: "error" }), req, {
      status: 500,
      cacheControl: "public, max-age=60",
    });
  }
}
