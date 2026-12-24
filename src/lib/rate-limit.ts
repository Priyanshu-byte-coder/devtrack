import type { NextRequest } from "next/server";

export type MemoryRateLimitResult = {
  allowed: boolean;
  remaining: number;
  reset: number;
};

function normalizeIp(value: string | null | undefined): string | null {
  const ip = typeof value === "string" ? value.trim() : "";
  return ip.length > 0 ? ip : null;
}

/**
 * Which proxy infrastructure is in front of this deployment.
 *
 * - "vercel"     — Vercel Edge terminates the connection; x-real-ip and
 *                  x-forwarded-for are set by Vercel itself and cannot be
 *                  spoofed by the client. Safe to trust when VERCEL=1.
 * - "cloudflare" — cf-connecting-ip is set by Cloudflare. Safe to trust
 *                  when the request actually comes through Cloudflare.
 * - "netlify"    — x-nf-client-connection-ip is set by Netlify's edge.
 * - "none"       — No trusted proxy. All forwarding headers are ignored;
 *                  falls back to "unknown" to avoid spoofing.
 *
 * Set TRUSTED_PROXY in your environment. Defaults to "vercel" when the
 * VERCEL env var is present (set automatically by Vercel), otherwise "none".
 */
function getTrustedProxy(): "vercel" | "cloudflare" | "netlify" | "none" {
  const raw = process.env.TRUSTED_PROXY;
  if (
    raw === "vercel" ||
    raw === "cloudflare" ||
    raw === "netlify" ||
    raw === "none"
  )
    return raw;
  // Auto-detect: if running on Vercel infra, trust Vercel's headers
  if (process.env.VERCEL === "1") return "vercel";
  return "none";
}

let warnedConfiguration = false;

export function warnRateLimitConfiguration(): void {
  if (warnedConfiguration || process.env.NODE_ENV !== "production") return;
  warnedConfiguration = true;

  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    console.warn(
      "[rate-limit] Upstash is incomplete. In-memory counters are local to each instance and reset on cold starts."
    );
  }
  if (getTrustedProxy() === "none") {
    console.warn(
      "[rate-limit] No trusted proxy. Unresolved clients share anonymous quotas. Configure TRUSTED_PROXY for your deployment."
    );
  } else if (!process.env.TRUSTED_PROXY) {
    console.warn("[rate-limit] TRUSTED_PROXY is unset. Using Vercel auto-detection.");
  }
}

/**
 * Returns the real client IP, taking into account which proxy is trusted.
 *
 * SECURITY: Never trust forwarding headers from an untrusted source.
 * An attacker can set x-forwarded-for / x-real-ip / cf-connecting-ip to
 * any value they want on a direct request, defeating IP-based rate limiting.
 * This function only reads those headers when the deployment is configured
 * to trust the proxy that sets them.
 */
export function getClientIp(req: Pick<NextRequest, "headers">): string {
  const proxy = getTrustedProxy();

  if (proxy === "vercel") {
    // Vercel sets x-real-ip to the actual client IP at the edge.
    // x-forwarded-for is also set by Vercel but may contain multiple hops.
    return (
      normalizeIp(req.headers.get("x-real-ip")) ??
      normalizeIp(req.headers.get("x-forwarded-for")?.split(",")[0]) ??
      "unknown"
    );
  }

  if (proxy === "cloudflare") {
    // cf-connecting-ip is set by Cloudflare to the original client IP.
    return (
      normalizeIp(req.headers.get("cf-connecting-ip")) ??
      normalizeIp(req.headers.get("x-real-ip")) ??
      "unknown"
    );
  }

  if (proxy === "netlify") {
    // Netlify sets x-nf-client-connection-ip to the original client IP.
    return (
      normalizeIp(req.headers.get("x-nf-client-connection-ip")) ?? "unknown"
    );
  }

  // proxy === "none": no trusted proxy configured.
  // Do NOT read any forwarding headers — they are client-controlled.
  // Log a warning so misconfigured deployments are caught early.
  warnRateLimitConfiguration();
  if (process.env.NODE_ENV === "development") {
    const hasForwardingHeader =
      req.headers.get("x-forwarded-for") ||
      req.headers.get("x-real-ip") ||
      req.headers.get("cf-connecting-ip");
    if (hasForwardingHeader) {
      console.warn(
        "[rate-limit] Forwarding header present but TRUSTED_PROXY is not set. " +
          "Set TRUSTED_PROXY=vercel or TRUSTED_PROXY=cloudflare in your environment. " +
          "Falling back to 'unknown' to prevent IP spoofing."
      );
    }
  }

  return "unknown";
}

type Bucket = { count: number; resetAt: number };

export function createMemoryFixedWindowRateLimiter(options: {
  windowMs: number;
  pruneIntervalMs?: number;
  maxEntries?: number;
}) {
  const windowMs = options.windowMs;
  const pruneIntervalMs = options.pruneIntervalMs ?? windowMs;
  const maxEntries = options.maxEntries ?? 10_000;

  const buckets = new Map<string, Bucket>();
  let lastPruneAt = 0;

  function prune(now: number) {
    if (now - lastPruneAt < pruneIntervalMs) return;
    lastPruneAt = now;

    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }

    if (buckets.size <= maxEntries) return;

    const overflow = buckets.size - maxEntries;
    let removed = 0;
    for (const key of buckets.keys()) {
      buckets.delete(key);
      removed += 1;
      if (removed >= overflow) break;
    }
  }

  function check(
    key: string,
    limit: number,
    now = Date.now(),
    cost = 1
  ): MemoryRateLimitResult {
    prune(now);
    const units = Number.isFinite(cost) ? Math.max(1, Math.floor(cost)) : 1;

    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      if (units > limit) {
        return {
          allowed: false,
          remaining: 0,
          reset: Math.ceil((now + windowMs) / 1000),
        };
      }
      buckets.set(key, { count: units, resetAt: now + windowMs });
      return {
        allowed: true,
        remaining: Math.max(limit - units, 0),
        reset: Math.ceil((now + windowMs) / 1000),
      };
    }

    if (existing.count + units > limit) {
      return {
        allowed: false,
        remaining: 0,
        reset: Math.ceil(existing.resetAt / 1000),
      };
    }

    existing.count += units;
    return {
      allowed: true,
      remaining: Math.max(limit - existing.count, 0),
      reset: Math.ceil(existing.resetAt / 1000),
    };
  }

  /** Gives back slots taken by `check`, for a request that was never served. */
  function refund(key: string, cost = 1) {
    const units = Number.isFinite(cost) ? Math.max(1, Math.floor(cost)) : 1;
    const bucket = buckets.get(key);
    if (bucket && bucket.count > 0) {
      bucket.count = Math.max(0, bucket.count - units);
    }
  }

  return { check, refund, _unsafeBuckets: buckets };
}
