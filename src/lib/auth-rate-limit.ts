/**
 * Authentication rate limiter.
 *
 * Applies a strict per-IP fixed-window limit to authentication-sensitive
 * endpoints (OAuth initiation and callback routes) to prevent brute-force
 * and credential-stuffing attacks.
 *
 * Uses the shared createMemoryFixedWindowRateLimiter factory so behaviour
 * is consistent with the rest of the project's rate-limiting infrastructure.
 * The auth namespace ("auth:<ip>") is intentionally separate from the metrics
 * and contact namespaces so the counters never interfere with each other.
 *
 * Protected paths (see AUTH_SENSITIVE_PREFIXES):
 *   GET  /api/auth/callback/*    — OAuth callback / code exchange
 *   GET  /api/auth/link-github/* — Secondary account link callback
 *
 * OAuth initiation is intentionally excluded. It does not exchange credentials,
 * and counting it means a cancelled browser redirect can exhaust the limit
 * before the user gets a chance to retry.
 *
 * Deliberately NOT rate-limited by this module:
 *   GET /api/auth/session        — called on every page render
 *   GET /api/auth/csrf           — CSRF token fetch, not an attack surface
 *   GET /api/auth/signout        — termination, not initiation
 */

import {
  createMemoryFixedWindowRateLimiter,
  type MemoryRateLimitResult,
} from "@/lib/rate-limit";

// 15-minute rolling window as specified in issue #1303.
export const AUTH_WINDOW_MS = 15 * 60 * 1000;

// Maximum requests per IP per window in production. One sign-in is one
// request (the callback), and a classroom, office or hackathon shares one
// address: 60 lets a whole room join in the same quarter of an hour. Guessing
// an OAuth code stays hopeless at that rate.
export const AUTH_LIMIT = 60;

/**
 * Path prefixes whose requests count toward the authentication rate limit.
 * Callback routes remain protected; initiation, session, and CSRF endpoints
 * are excluded so retries and normal page renders cannot lock users out.
 */
export const AUTH_SENSITIVE_PREFIXES = [
  "/api/auth/callback",
  "/api/auth/link-github/callback",
] as const;

const authLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: AUTH_WINDOW_MS,
  // Prune stale entries once per window so memory does not grow unbounded.
  pruneIntervalMs: AUTH_WINDOW_MS,
  maxEntries: 5_000,
});

/**
 * Check whether the given IP has exceeded the authentication rate limit.
 *
 * @param ip     - The client IP address (typically from getClientIp()).
 * @param limit  - Override the production limit (used in tests / dev).
 */
export function checkAuthRateLimit(
  ip: string,
  limit: number = AUTH_LIMIT
): MemoryRateLimitResult {
  // Without a trusted proxy every client resolves to "unknown". Counting them
  // in one bucket would let a few people lock everyone out of signing in,
  // so skip the limit instead (set TRUSTED_PROXY to enable it).
  if (ip === "unknown") {
    return {
      allowed: true,
      remaining: limit,
      reset: Math.ceil((Date.now() + AUTH_WINDOW_MS) / 1000),
    };
  }
  return authLimiter.check(`auth:${ip}`, limit);
}

/**
 * Returns true when the pathname belongs to an authentication-sensitive route
 * that should be subject to auth rate limiting.
 */
export function isAuthSensitivePath(pathname: string): boolean {
  return AUTH_SENSITIVE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}
