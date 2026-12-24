type UpstashConfig = { url: string; token: string };

export function getUpstashConfig(): UpstashConfig | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    return null;
  }
  return { url, token };
}

export async function upstashPipeline(
  commands: Array<Array<string | number>>
): Promise<Array<{ result?: unknown; error?: string }>> {
  const config = getUpstashConfig();
  if (!config) {
    return [];
  }

  try {
    const res = await fetch(`${config.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(commands),
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });

    if (!res.ok) {
      return [];
    }

    return (await res.json()) as Array<{ result?: unknown; error?: string }>;
  } catch {
    return [];
  }
}

const FIXED_WINDOW_RATE_LIMIT_LUA =
  "local c = redis.call('INCR', KEYS[1]); local ttl = redis.call('TTL', KEYS[1]); if c == 1 or ttl < 0 then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1])); ttl = tonumber(ARGV[1]); end; return {c, ttl}";

type LocalBucket = { count: number; resetAtMs: number };

const FALLBACK_MAX_ENTRIES = 10_000;
const fallbackBuckets = new Map<string, LocalBucket>();

function pruneFallbackBuckets(nowMs: number) {
  if (fallbackBuckets.size < FALLBACK_MAX_ENTRIES) return;
  for (const [k, b] of fallbackBuckets) {
    if (b.resetAtMs <= nowMs) fallbackBuckets.delete(k);
  }
  while (fallbackBuckets.size >= FALLBACK_MAX_ENTRIES) {
    const oldest = fallbackBuckets.keys().next().value;
    if (oldest === undefined) break;
    fallbackBuckets.delete(oldest);
  }
}

function checkLocalFallback(options: {
  key: string;
  limit: number;
  windowSeconds: number;
}): { allowed: boolean; retryAfter?: number } {
  const nowMs = Date.now();
  pruneFallbackBuckets(nowMs);

  const windowMs = Math.max(options.windowSeconds, 1) * 1000;
  const scopedKey = `${options.windowSeconds}:${options.key}`;
  const existing = fallbackBuckets.get(scopedKey);

  if (!existing || existing.resetAtMs <= nowMs) {
    fallbackBuckets.set(scopedKey, { count: 1, resetAtMs: nowMs + windowMs });
    return { allowed: true };
  }

  if (existing.count >= options.limit) {
    return {
      allowed: false,
      retryAfter: Math.max(Math.ceil((existing.resetAtMs - nowMs) / 1000), 1),
    };
  }

  existing.count += 1;
  return { allowed: true };
}

export async function upstashRateLimitFixedWindow(options: {
  key: string;
  limit: number;
  windowSeconds: number;
}): Promise<{ allowed: boolean; retryAfter?: number }> {
  const window = await incrementUpstashWindow(options);
  if (!window) return checkLocalFallback(options);
  return window.count > options.limit
    ? { allowed: false, retryAfter: window.retryAfter }
    : { allowed: true };
}

export async function incrementUpstashWindow(options: {
  key: string;
  windowSeconds: number;
}) {
  if (!getUpstashConfig()) return null;
  const results = await upstashPipeline([
    [
      "EVAL",
      FIXED_WINDOW_RATE_LIMIT_LUA,
      1,
      options.key,
      options.windowSeconds,
    ],
  ]);

  const result = results?.[0]?.result;
  if (
    !Array.isArray(result) ||
    !Number.isSafeInteger(result[0]) ||
    result[0] < 1 ||
    !Number.isSafeInteger(result[1]) ||
    result[1] < 0
  ) {
    console.warn("[rate-limit] Redis fixed-window check failed, using memory.");
    return null;
  }

  const [count, ttl] = result as [number, number];
  return { count, retryAfter: Math.max(1, ttl) };
}

const FIXED_WINDOW_REFUND_LUA =
  "local c = tonumber(redis.call('GET', KEYS[1]) or '0'); if c > 0 then return redis.call('DECR', KEYS[1]) end; return 0";

/**
 * Gives back one unit that upstashRateLimitFixedWindow charged for `key`,
 * never below zero. DECR keeps the key's TTL, so the window is unchanged.
 * When Redis can't be reached the in-memory fallback bucket is refunded
 * instead, matching where the charge most likely went.
 */
export async function upstashRateLimitRefund(options: {
  key: string;
  windowSeconds: number;
}): Promise<void> {
  const results = await upstashPipeline([
    ["EVAL", FIXED_WINDOW_REFUND_LUA, 1, options.key],
  ]);
  if (results[0] && !results[0].error) return;

  const bucket = fallbackBuckets.get(`${options.windowSeconds}:${options.key}`);
  if (bucket && bucket.count > 0) bucket.count -= 1;
}

export async function upstashTryAcquireLock(options: {
  key: string;
  ttlSeconds: number;
  value?: string;
}): Promise<boolean | null> {
  // The lock value is an ownership token — whoever holds it may release the
  // lock, so it must not be guessable from the clock. Math.random() is not.
  // Web Crypto rather than node:crypto so this stays usable from the edge runtime.
  const value =
    options.value ?? `${Date.now()}:${globalThis.crypto.randomUUID()}`;
  const results = await upstashPipeline([
    ["SET", options.key, value, "NX", "EX", options.ttlSeconds],
  ]);

  // Upstash returns "OK" when set and null when someone else holds it. No
  // answer at all (Redis down, or over its request quota) is not "held":
  // null tells the caller to carry on as if there were no Redis.
  const reply = results[0];
  if (!reply || reply.error !== undefined) return null;
  return reply.result === "OK";
}

const RELEASE_LOCK_LUA =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

/**
 * Releases an Upstash distributed lock. When `value` is provided, only deletes
 * the key if the stored token still matches so an expired lock cannot evict a
 * newer holder.
 */
export async function upstashReleaseLock(options: {
  key: string;
  value?: string;
}): Promise<boolean> {
  try {
    const command: Array<string | number> = options.value
      ? ["EVAL", RELEASE_LOCK_LUA, 1, options.key, options.value]
      : ["DEL", options.key];
    const results = await upstashPipeline([command]);
    return Number(results[0]?.result ?? 0) === 1;
  } catch {
    return false;
  }
}
