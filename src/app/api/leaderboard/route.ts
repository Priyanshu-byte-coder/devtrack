import { NextRequest, NextResponse } from "next/server";
import { getClientIp } from "@/lib/rate-limit";
import { validateCronRequest } from "@/lib/cron-auth";
import { parseLeaderboardLanguage } from "@/lib/leaderboard-languages";
import {
  cacheGet,
  cacheSet,
  isMetricsCacheBypassed,
} from "@/lib/metrics-cache";
import {
  CACHE_STALE_SECONDS,
  getLeaderboardCacheKey as getBaseLeaderboardCacheKey,
  getLeaderboardData,
  isFresh,
  LEADERBOARD_BUILD_LOCK_KEY,
  readSavedBoard,
  type LeaderboardPayload,
  type LeaderboardPeriod,
  filterLeaderboardByLanguage,
} from "@/lib/leaderboard";
import {
  pruneExpiredRateLimits,
  type RateLimitEntry,
} from "@/lib/leaderboard-cache";
import {
  filterLeaderboardByPlace,
  hasPlaceFilter,
  parsePlaceFilter,
  placeFilterKey,
  type PlaceFilter,
} from "@/lib/leaderboard-places";
import {
  getUpstashConfig,
  upstashRateLimitFixedWindow,
  upstashReleaseLock,
  upstashTryAcquireLock,
} from "@/lib/upstash-rest";

export const dynamic = "force-dynamic";

const RATE_LIMIT_REQUESTS = 20;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

const memoryRateLimits = new Map<string, RateLimitEntry>();

type RateLimitResult = { allowed: boolean; retryAfter?: number };

// Keyed on the address set by the trusted proxy, not on client-supplied
// headers such as cf-connecting-ip, which anyone can send.
function getRateLimitKey(req: NextRequest): string {
  return getClientIp(req);
}

function checkMemoryRateLimit(ip: string): RateLimitResult {
  const now = Date.now();
  pruneExpiredRateLimits(memoryRateLimits, now);
  const record = memoryRateLimits.get(ip);

  if (!record || now > record.resetAt) {
    memoryRateLimits.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true };
  }

  if (record.count < RATE_LIMIT_REQUESTS) {
    record.count += 1;
    return { allowed: true };
  }

  return {
    allowed: false,
    retryAfter: Math.ceil((record.resetAt - now) / 1000),
  };
}

async function checkRateLimit(ip: string): Promise<RateLimitResult> {
  if (getUpstashConfig()) {
    return upstashRateLimitFixedWindow({
      key: `leaderboard-rate-limit:${ip}`,
      limit: RATE_LIMIT_REQUESTS,
      windowSeconds: Math.ceil(RATE_LIMIT_WINDOW_MS / 1000),
    });
  }

  return checkMemoryRateLimit(ip);
}

function normalizePeriod(value: string | null): LeaderboardPeriod {
  if (value === "week" || value === "month" || value === "all") {
    return value;
  }

  return "all";
}

function getFilteredCacheKey(filters: {
  language?: string;
  place: PlaceFilter;
  period: LeaderboardPeriod;
}): string {
  // "public": language boards built before they were public-only are ignored.
  let key = getBaseLeaderboardCacheKey(filters.period);
  if (filters.language) key += `:public:${filters.language}`;
  if (hasPlaceFilter(filters.place)) {
    key += `:place:${placeFilterKey(filters.place)}`;
  }
  return key;
}

function getLeaderboardBuildLockCacheKey(cacheKey: string): string {
  return `${LEADERBOARD_BUILD_LOCK_KEY}:${cacheKey}`;
}

/** The board as visitors get it: without players' internal user ids. */
function boardResponse(
  board: LeaderboardPayload,
  init?: { headers: Record<string, string> }
): NextResponse {
  const leaders = Object.fromEntries(
    Object.entries(board.leaders).map(([metric, entries]) => [
      metric,
      entries.map(({ id: _id, ...entry }) => entry),
    ])
  );
  return NextResponse.json({ ...board, leaders }, init);
}

export async function GET(req: NextRequest) {
  const ip = getRateLimitKey(req);
  const rateLimit =
    !ip || ip === "unknown" ? { allowed: true } : await checkRateLimit(ip);
  const rawLanguage = req.nextUrl.searchParams.get("lang")?.trim();
  const language = parseLeaderboardLanguage(rawLanguage) ?? undefined;
  if (rawLanguage && !language) {
    return NextResponse.json(
      { error: "Unsupported language" },
      { status: 400 }
    );
  }
  const searchParams = req.nextUrl.searchParams;
  const place = parsePlaceFilter({
    country: searchParams.get("country")?.trim(),
    region: searchParams.get("region")?.trim(),
    city: searchParams.get("city")?.trim(),
    college: searchParams.get("college")?.trim(),
  });
  if (!place) {
    return NextResponse.json(
      { error: "Unsupported country, region, city or college" },
      { status: 400 }
    );
  }
  const filtered = Boolean(language) || hasPlaceFilter(place);
  const period = normalizePeriod(searchParams.get("period"));
  const cacheKey = filtered
    ? getFilteredCacheKey({ language, place, period })
    : getBaseLeaderboardCacheKey(period);

  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded" },
      {
        status: 429,
        headers: { "Retry-After": String(rateLimit.retryAfter) },
      }
    );
  }

  // A bypass rebuilds the board with players' stored tokens, so only the
  // cron job (CRON_SECRET) may ask for one.
  const bypass =
    isMetricsCacheBypassed(req) && validateCronRequest(req) === null;
  let lockKey: string | null = null;
  let lockToken: string | null = null;

  if (!bypass && !hasPlaceFilter(place)) {
    const cached = await readSavedBoard(cacheKey);
    if (cached && isFresh(cached)) {
      return boardResponse(cached, {
        headers: { "x-devtrack-leaderboard-cache": "memory" },
      });
    }

    if (getUpstashConfig()) {
      const candidateKey = getLeaderboardBuildLockCacheKey(cacheKey);
      const candidateToken = globalThis.crypto.randomUUID();
      const locked = await upstashTryAcquireLock({
        key: candidateKey,
        ttlSeconds: 5 * 60,
        value: candidateToken,
      });

      if (locked === false) {
        if (cached) {
          return boardResponse(cached, {
            headers: { "x-devtrack-leaderboard-cache": "stale" },
          });
        }

        return NextResponse.json(
          { error: "Leaderboard is rebuilding. Please retry shortly." },
          { status: 503, headers: { "Retry-After": "5" } }
        );
      }

      // null: Redis didn't answer (down, or over its request quota). A lock
      // nobody can see would turn every request into a 503, so serve the
      // board the way the page does (its saved copy, or a build), unlocked.
      if (locked) {
        lockKey = candidateKey;
        lockToken = candidateToken;
      }
    }
  }

  try {
    const baseLeaderboard = await getLeaderboardData(bypass, { period });

    if (!baseLeaderboard) {
      const stale = await cacheGet<LeaderboardPayload>(cacheKey);
      if (stale) {
        return boardResponse(stale, {
          headers: { "x-devtrack-leaderboard-cache": "error-stale" },
        });
      }

      return NextResponse.json(
        { error: "Failed to build leaderboard" },
        { status: 500 }
      );
    }

    const byLanguage = language
      ? await filterLeaderboardByLanguage(baseLeaderboard, language)
      : baseLeaderboard;
    const payload = hasPlaceFilter(place)
      ? await filterLeaderboardByPlace(byLanguage, place)
      : byLanguage;

    // The base board is saved by getLeaderboardData and the refresh job, for
    // two days; writing it again here cut that to 6 hours, so a missed
    // refresh left no board at all. Only language boards are saved here, and
    // not when GitHub left players unchecked. Place boards aren't: their
    // players are cached for 10 minutes (leaderboard-places), so someone who
    // just set their state shows up soon, not hours later.
    if (
      !bypass &&
      language &&
      !hasPlaceFilter(place) &&
      !payload.uncheckedPlayers
    ) {
      await cacheSet(cacheKey, payload, CACHE_STALE_SECONDS);
    }

    return boardResponse(payload);
  } catch (error) {
    console.error("Leaderboard API Error:", error);
    console.error("Stack:", error instanceof Error ? error.stack : error);

    const cached = await cacheGet<LeaderboardPayload>(cacheKey);
    if (cached) {
      return boardResponse(cached, {
        headers: { "x-devtrack-leaderboard-cache": "error-stale" },
      });
    }

    return NextResponse.json(
      { error: "Failed to build leaderboard" },
      { status: 500 }
    );
  } finally {
    if (lockKey && lockToken) {
      await upstashReleaseLock({ key: lockKey, value: lockToken });
    }
  }
}
