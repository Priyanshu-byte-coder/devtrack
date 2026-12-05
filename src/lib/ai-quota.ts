import "server-only";
import { getRedisClient } from "@/lib/metrics-cache";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";
const WINDOW_SECONDS = 60 * 60;
const USER_LIMIT = 10;
const GLOBAL_LIMIT = 500;
const local = createMemoryFixedWindowRateLimiter({
  windowMs: WINDOW_SECONDS * 1000,
});
// Admits a request only when every bucket has room, then charges all of them in
// the same step. A request refused by one bucket never uses up another's.
// KEYS: user, global. ARGV: window, user limit, global limit.
// Returns {1, 0} when admitted and {0, seconds to wait} when refused.
const script = `
local window = tonumber(ARGV[1])
local refused, retry = false, 0
for i = 1, #KEYS do
  if tonumber(redis.call('GET', KEYS[i]) or '0') >= tonumber(ARGV[i + 1]) then
    local ttl = redis.call('TTL', KEYS[i])
    if ttl < 0 then redis.call('EXPIRE', KEYS[i], window); ttl = window end
    refused = true
    if ttl > retry then retry = ttl end
  end
end
if refused then return {0, retry} end
for i = 1, #KEYS do
  if redis.call('INCR', KEYS[i]) == 1 or redis.call('TTL', KEYS[i]) < 0 then
    redis.call('EXPIRE', KEYS[i], window)
  end
end
return {1, 0}`;
function limited(retryAfter: number) {
  const wait = Number.isFinite(retryAfter)
    ? Math.max(1, retryAfter)
    : WINDOW_SECONDS;
  return Response.json(
    { error: "AI usage limit reached. Please try again later." },
    { status: 429, headers: { "Retry-After": String(wait) } }
  );
}
export async function checkAiQuota(userId: string): Promise<Response | null> {
  const redis = getRedisClient();
  if (!redis && process.env.NODE_ENV === "production")
    return Response.json(
      { error: "AI quota storage is unavailable" },
      { status: 503 }
    );
  const userKey = `ai:user:${userId}`;
  if (redis) {
    try {
      const [admitted, retryAfter] = (await redis.eval(
        script,
        [userKey, "ai:global"],
        [WINDOW_SECONDS, USER_LIMIT, GLOBAL_LIMIT]
      )) as [number, number];
      return admitted === 1 ? null : limited(retryAfter);
    } catch {
      return Response.json(
        { error: "AI quota storage is unavailable" },
        { status: 503 }
      );
    }
  }
  const now = Math.floor(Date.now() / 1000);
  const user = local.check(userKey, USER_LIMIT);
  if (!user.allowed) return limited(user.reset - now);
  const global = local.check("ai:global", GLOBAL_LIMIT);
  if (!global.allowed) {
    local.refund(userKey);
    return limited(global.reset - now);
  }
  return null;
}
