import { NextRequest, NextResponse } from "next/server";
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
  type LeaderboardPayload,
  type LeaderboardPeriod,
  filterLeaderboardByLanguage,
} from "@/lib/leaderboard";
import {
  createMemoryFixedWindowRateLimiter,
  getClientIp,
} from "@/lib/rate-limit";
import {
  getUpstashConfig,
  upstashRateLimitFixedWindow,
  upstashReleaseLock,
  upstashTryAcquireLock,
} from "@/lib/upstash-rest";

export const dynamic = "force-dynamic";

const RATE_LIMIT_REQUESTS = 20;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

const memoryRateLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: RATE_LIMIT_WINDOW_MS,
});

type RateLimitResult = { allowed: boolean; retryAfter?: number };

function getRateLimitKey(req: NextRequest): string {
  return getClientIp(req);
}

function checkMemoryRateLimit(ip: string): RateLimitResult {
  const result = memoryRateLimiter.check(
    `leaderboard-rate-limit:${ip}`,
    RATE_LIMIT_REQUESTS
  );
  if (result.allowed) return { allowed: true };
  return {
    allowed: false,
    retryAfter: Math.max(result.reset - Math.floor(Date.now() / 1000), 1),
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

function normalizeLanguage(value: string | null): string | undefined {
  if (!value) {
    return undefined;
  }

  const normalized = value.trim().toLowerCase();
  return normalized || undefined;
}

function normalizePeriod(value: string | null): LeaderboardPeriod {
  if (value === "week" || value === "month" || value === "all") {
    return value;
  }

  return "all";
}

function getLanguageCacheKey(filters: {
  language: string;
  period: LeaderboardPeriod;
}): string {
  return `${getBaseLeaderboardCacheKey(filters.period)}:${filters.language}`;
}

function getLeaderboardBuildLockCacheKey(cacheKey: string): string {
  return `${LEADERBOARD_BUILD_LOCK_KEY}:${cacheKey}`;
}

export async function GET(req: NextRequest) {
  const ip = getRateLimitKey(req);
  const rateLimit = await checkRateLimit(ip);
  const language = normalizeLanguage(req.nextUrl.searchParams.get("lang"));
  const period = normalizePeriod(req.nextUrl.searchParams.get("period"));
  const cacheKey = language
    ? getLanguageCacheKey({ language, period })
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

  const bypass = isMetricsCacheBypassed(req);
  let lockKey: string | null = null;
  let lockToken: string | null = null;

  if (!bypass) {
    const cached = await cacheGet<LeaderboardPayload>(cacheKey);
    if (cached && isFresh(cached)) {
      return NextResponse.json(cached, {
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

      if (!locked) {
        if (cached) {
          return NextResponse.json(cached, {
            headers: { "x-devtrack-leaderboard-cache": "stale" },
          });
        }

        return NextResponse.json(
          { error: "Leaderboard is rebuilding. Please retry shortly." },
          { status: 503, headers: { "Retry-After": "5" } }
        );
      }

      lockKey = candidateKey;
      lockToken = candidateToken;
    }
  }

  try {
    const baseLeaderboard = await getLeaderboardData(bypass, { period });

    if (!baseLeaderboard) {
      const stale = await cacheGet<LeaderboardPayload>(cacheKey);
      if (stale) {
        return NextResponse.json(stale, {
          headers: { "x-devtrack-leaderboard-cache": "error-stale" },
        });
      }

      return NextResponse.json(
        { error: "Failed to build leaderboard" },
        { status: 500 }
      );
    }

    const payload = language
      ? await filterLeaderboardByLanguage(baseLeaderboard, language)
      : baseLeaderboard;

    // A board missing players GitHub couldn't check isn't kept for 6 hours.
    if (!bypass && !payload.uncheckedPlayers) {
      await cacheSet(cacheKey, payload, CACHE_STALE_SECONDS);
    }

    return NextResponse.json(payload);
  } catch (error) {
    console.error("Leaderboard API Error:", error);
    console.error("Stack:", error instanceof Error ? error.stack : error);

    const cached = await cacheGet<LeaderboardPayload>(cacheKey);
    if (cached) {
      return NextResponse.json(cached, {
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
