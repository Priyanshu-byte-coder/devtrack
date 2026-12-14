import "server-only";
import { getRedisClient } from "@/lib/metrics-cache";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";
const WINDOW_SECONDS = 60 * 60;
const USER_LIMIT = 10;
const GLOBAL_LIMIT = 500;
const local = createMemoryFixedWindowRateLimiter({
  windowMs: WINDOW_SECONDS * 1000,
});
// Admits a request only when every bucket has room for `cost` calls, then
// charges all of them in the same step. A request refused by one bucket never
// uses up another's.
// KEYS: user, global. ARGV: window, user limit, global limit, [cost=1].
// Returns {1, 0} when admitted and {0, seconds to wait} when refused.
const script = `
local window = tonumber(ARGV[1])
local cost = tonumber(ARGV[4]) or 1
local refused, retry = false, 0
for i = 1, #KEYS do
  if tonumber(redis.call('GET', KEYS[i]) or '0') + cost > tonumber(ARGV[i + 1]) then
    local ttl = redis.call('TTL', KEYS[i])
    if ttl < 0 then redis.call('EXPIRE', KEYS[i], window); ttl = window end
    refused = true
    if ttl > retry then retry = ttl end
  end
end
if refused then return {0, retry} end
for i = 1, #KEYS do
  local next = redis.call('INCRBY', KEYS[i], cost)
  if next == cost or redis.call('TTL', KEYS[i]) < 0 then
    redis.call('EXPIRE', KEYS[i], window)
  end
end
return {1, 0}`;
// Gives back up to `cost` units to every bucket, never below zero. DECRBY
// keeps the key's TTL, so the window still ends when it would have; a key
// whose window already ended is gone and is left alone.
// KEYS: user, global. ARGV: cost.
const refundScript = `
local cost = tonumber(ARGV[1]) or 1
for i = 1, #KEYS do
  local current = tonumber(redis.call('GET', KEYS[i]) or '0')
  if current > 0 then
    redis.call('DECRBY', KEYS[i], math.min(cost, current))
  end
end
return 1`;
function limited(retryAfter: number) {
  const wait = Number.isFinite(retryAfter)
    ? Math.max(1, retryAfter)
    : WINDOW_SECONDS;
  return Response.json(
    { error: "AI usage limit reached. Please try again later." },
    { status: 429, headers: { "Retry-After": String(wait) } }
  );
}
export async function checkAiQuota(
  userId: string,
  cost = 1
): Promise<Response | null> {
  const units = Number.isFinite(cost) ? Math.max(1, Math.floor(cost)) : 1;
  const redis = getRedisClient();
  if (!redis && process.env.NODE_ENV === "production")
    return Response.json(
      { error: "AI quota storage is unavailable" },
      { status: 503 }
    );
  const userKey = `ai:user:${userId}`;
  if (redis) {
    try {
      const args =
        units === 1
          ? [WINDOW_SECONDS, USER_LIMIT, GLOBAL_LIMIT]
          : [WINDOW_SECONDS, USER_LIMIT, GLOBAL_LIMIT, units];
      const [admitted, retryAfter] = (await redis.eval(
        script,
        [userKey, "ai:global"],
        args
      )) as [number, number];
      return admitted === 1 ? null : limited(retryAfter);
    } catch {
      return Response.json(
        { error: "AI quota storage is unavailable" },
        { status: 503 }
      );
    }
  }
  const nowMs = Date.now();
  const now = Math.floor(nowMs / 1000);
  const user = local.check(userKey, USER_LIMIT, nowMs, units);
  if (!user.allowed) return limited(user.reset - now);
  const global = local.check("ai:global", GLOBAL_LIMIT, nowMs, units);
  if (!global.allowed) {
    local.refund(userKey, units);
    return limited(global.reset - now);
  }
  return null;
}

/**
 * Gives back what checkAiQuota(userId, cost) charged, for a request that was
 * admitted but produced no AI result (the provider failed, timed out or
 * returned nothing). Call it only after checkAiQuota returned null for the
 * same request. Best effort: if Redis is unreachable the unit stays spent,
 * which is the old behaviour, and the window still resets on its own.
 */
export async function refundAiQuota(userId: string, cost = 1): Promise<void> {
  const units = Number.isFinite(cost) ? Math.max(1, Math.floor(cost)) : 1;
  const userKey = `ai:user:${userId}`;
  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.eval(refundScript, [userKey, "ai:global"], [units]);
    } catch (error) {
      console.warn("[ai-quota] refund failed", error);
    }
    return;
  }
  local.refund(userKey, units);
  local.refund("ai:global", units);
}
