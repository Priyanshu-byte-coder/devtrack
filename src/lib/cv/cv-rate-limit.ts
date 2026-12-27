import {
  upstashRateLimitFixedWindow,
  upstashRateLimitRefund,
  getUpstashConfig,
} from "@/lib/upstash-rest";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";

export const CV_RATE_LIMIT_WINDOW_SECONDS = 60 * 60; // 1 hour

// In-memory fallback used only when Upstash Redis is not configured.
const memoryLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: CV_RATE_LIMIT_WINDOW_SECONDS * 1000,
  pruneIntervalMs: CV_RATE_LIMIT_WINDOW_SECONDS * 1000,
  maxEntries: 10_000,
});

/**
 * Counts one request against `key` in a 1-hour fixed window.
 * Returns null when allowed, or the seconds until the window resets when denied.
 */
export async function checkCvRateLimit(
  key: string,
  limit: number
): Promise<number | null> {
  if (getUpstashConfig()) {
    const result = await upstashRateLimitFixedWindow({
      key,
      limit,
      windowSeconds: CV_RATE_LIMIT_WINDOW_SECONDS,
    });
    return result.allowed
      ? null
      : (result.retryAfter ?? CV_RATE_LIMIT_WINDOW_SECONDS);
  }

  const result = memoryLimiter.check(key, limit);
  return result.allowed
    ? null
    : Math.max(result.reset - Math.floor(Date.now() / 1000), 1);
}

/**
 * Gives back one slot previously charged by `checkCvRateLimit`.
 * Best effort: call only after `checkCvRateLimit` returned null for the request.
 */
export async function refundCvRateLimit(key: string): Promise<void> {
  if (getUpstashConfig()) {
    await upstashRateLimitRefund({
      key,
      windowSeconds: CV_RATE_LIMIT_WINDOW_SECONDS,
    });
    return;
  }

  memoryLimiter.refund(key);
}
