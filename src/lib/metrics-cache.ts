import { AsyncLocalStorage } from "node:async_hooks";
import { Redis } from "@upstash/redis";
import type { NextRequest } from "next/server";

export const METRICS_CACHE_TTL_SECONDS = {
  // Today's numbers: a fresh commit should show up within minutes.
  contributions: 5 * 60,
  streak: 2 * 60,
  streak_freeze: 2 * 60,
  activity: 10 * 60,
  // Slow-moving metrics. Every dashboard visit fans out to all of these, so
  // short TTLs spent each player's GitHub quota on numbers that hadn't
  // changed. The dashboard's refresh button still bypasses the cache.
  "productive-hours": 30 * 60,
  discussions: 30 * 60,
  repos: 30 * 60,
  "pinned-repos": 60 * 60,
  "inactive-repos": 60 * 60,
  prs: 30 * 60,
  "pr-review-time": 30 * 60,
  insights: 30 * 60,
  issues: 30 * 60,
  languages: 21600,
  "coding-activity-insights": 30 * 60,
  compare: 30 * 60,
  "weekly-summary": 30 * 60,
  "commit-times": 30 * 60,
  "diff-trend": 30 * 60,
  // 2 hours TTL for historical achievements because they do not require real-time updates
  "achievement-progress": 2 * 60 * 60,
  // Year in Code: the route picks a longer TTL for finished years.
  wrapped: 6 * 60 * 60,
} as const;

type MetricsCacheEndpoint = keyof typeof METRICS_CACHE_TTL_SECONDS;
type CacheParamValue = boolean | number | string | null | undefined;
type MemoryCacheEntry = { value: unknown; expiresAt: number };
export const DEFAULT_METRICS_STALE_GRACE_SECONDS = 24 * 60 * 60;

export type MetricsCacheOptions<T = unknown> = {
  bypass: boolean;
  key: string;
  ttlSeconds: number | ((fresh: T) => number);
  staleGraceSeconds?: number;
  reuseOnBypassSeconds?: number;
  maxSharedBytes?: number;
  fallbackToStaleOnError?: (error: unknown) => boolean;
};

function staleMetricsCacheKey(key: string): string {
  return `${key}:stale`;
}

let redisClient: Redis | null | undefined;
const MAX_MEMORY_CACHE_ENTRIES = 500;

/* ============================================================
   Persists across Next.js Fast Refresh in local development
   ============================================================ */
const globalForCache = globalThis as unknown as {
  metricsMemoryCache?: Map<string, MemoryCacheEntry>;
};

const memoryCache =
  globalForCache.metricsMemoryCache ?? new Map<string, MemoryCacheEntry>();

if (process.env.NODE_ENV !== "production") {
  globalForCache.metricsMemoryCache = memoryCache;
}

function ensureMemoryCacheCapacity(): void {
  while (memoryCache.size > MAX_MEMORY_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    memoryCache.delete(oldestKey);
  }
}

function isValidTtl(ttlSeconds: number): boolean {
  return Number.isFinite(ttlSeconds) && ttlSeconds > 0;
}

function getMemoryCacheValue<T>(key: string): T | null {
  const hit = memoryCache.get(key);
  if (!hit) {
    return null;
  }

  if (hit.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }

  memoryCache.delete(key);
  memoryCache.set(key, hit);
  return hit.value as T;
}

function setMemoryCacheValue<T>(
  key: string,
  value: T,
  ttlSeconds: number
): void {
  if (!isValidTtl(ttlSeconds)) {
    return;
  }

  memoryCache.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
  ensureMemoryCacheCapacity();
}

function isTruthyCacheBypass(value: string | null): boolean {
  if (!value) {
    return false;
  }
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

/**
 * Retrieves the singleton Redis client instance for caching metrics.
 * @returns The Upstash Redis client or null if not configured.
 */
export function getRedisClient(): Redis | null {
  if (redisClient !== undefined) {
    return redisClient;
  }

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    redisClient = null;
    return redisClient;
  }

  redisClient = new Redis({
    url,
    token,
    retry: { retries: 0 },
    signal: () => AbortSignal.timeout(2000),
  });
  return redisClient;
}

/**
 * Checks if the metrics cache should be bypassed based on request parameters or headers.
 * @param req - The Next.js request object.
 * @returns True if cache bypass is requested.
 */
export function isMetricsCacheBypassed(req: NextRequest): boolean {
  const bypassParam =
    req.nextUrl.searchParams.get("refresh") ??
    req.nextUrl.searchParams.get("bypassCache") ??
    req.nextUrl.searchParams.get("sync");
  const bypassHeader = req.headers.get("x-devtrack-cache-bypass");

  return isTruthyCacheBypass(bypassParam) || isTruthyCacheBypass(bypassHeader);
}

/**
 * Constructs a unique cache key for a given metrics endpoint, user, and arbitrary parameters.
 * @param userId - The ID of the user.
 * @param endpoint - The metrics endpoint key.
 * @param params - Additional parameters to uniquely identify the request.
 * @returns The constructed cache key string.
 */
export function metricsCacheKey(
  userId: string,
  endpoint: MetricsCacheEndpoint,
  params: Record<string, CacheParamValue> = {}
): string {
  const cacheParams = new URLSearchParams();

  Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .forEach(([key, value]) => cacheParams.set(key, String(value)));

  return `metrics:${userId}:${endpoint}:${cacheParams.toString() || "default"}`;
}

/**
 * Retrieves a cached value, checking in-memory first and falling back to Redis.
 * @param key - The cache key.
 * @param ttlSeconds - Optional TTL to refresh the in-memory cache if a Redis hit occurs.
 * @returns A promise resolving to the cached value, or null if a cache miss.
 */
export async function cacheGet<T>(
  key: string,
  ttlSeconds?: number
): Promise<T | null> {
  const memoryValue = getMemoryCacheValue<T>(key);
  if (memoryValue !== null) {
    return memoryValue;
  }

  const redis = getRedisClient();

  if (redis) {
    try {
      const redisValue = await redis.get<T>(key);
      if (redisValue !== null && ttlSeconds !== undefined) {
        setMemoryCacheValue(key, redisValue, ttlSeconds);
      }
      return redisValue;
    } catch (e) {
      return null;
    }
  }

  return null;
}

/**
 * Several values in one Redis command (MGET), in key order. Upstash bills per
 * command, so this is much cheaper than a cacheGet per key. Null for misses;
 * throws when Redis fails, so callers can tell a miss from an outage.
 */
export async function cacheGetMany<T>(keys: string[]): Promise<(T | null)[]> {
  if (keys.length === 0) return [];
  const redis = getRedisClient();
  if (!redis) return keys.map(() => null);
  return redis.mget<(T | null)[]>(...keys);
}

/**
 * Stores a value in both the in-memory cache and Redis with a specific TTL.
 * @param key - The cache key.
 * @param value - The value to store.
 * @param ttlSeconds - The time-to-live in seconds.
 * @returns A promise that resolves when caching completes.
 */
export async function cacheSet<T>(
  key: string,
  value: T,
  ttlSeconds: number
): Promise<void> {
  if (!isValidTtl(ttlSeconds)) {
    return;
  }

  const redis = getRedisClient();

  if (redis) {
    try {
      await redis.set(key, value, { ex: ttlSeconds });
    } catch (e) {
      // Cache failures must not break dashboard metrics.
    }
  }

  setMemoryCacheValue(key, value, ttlSeconds);
}

/**
 * Helper to fetch fresh data and cache it, or return cached data if available and not bypassed.
 * @param options - Bypassing, key, and TTL options.
 * @param loadFresh - A callback to load fresh data on a cache miss.
 * @returns A promise resolving to the data.
 */
async function loadMetricsCache<T>(
  options: MetricsCacheOptions<T>,
  loadFresh: () => Promise<T>
): Promise<T> {
  let staleValue: T | null = null;

  if (!options.bypass) {
    const defaultTtl =
      typeof options.ttlSeconds === "number" ? options.ttlSeconds : undefined;
    const cached = await cacheGet<T>(options.key, defaultTtl);

    if (cached !== null) {
      return cached;
    }

    if (options.fallbackToStaleOnError) {
      staleValue = await cacheGet<T>(staleMetricsCacheKey(options.key));
    }
  }

  try {
    const fresh = await loadFresh();
    const ttlSeconds =
      typeof options.ttlSeconds === "function"
        ? options.ttlSeconds(fresh)
        : options.ttlSeconds;

    await cacheSet(options.key, fresh, ttlSeconds);

    if (options.fallbackToStaleOnError) {
      const staleGraceSeconds =
        options.staleGraceSeconds ?? DEFAULT_METRICS_STALE_GRACE_SECONDS;

      if (Number.isFinite(staleGraceSeconds) && staleGraceSeconds > 0) {
        await cacheSet(
          staleMetricsCacheKey(options.key),
          fresh,
          ttlSeconds + staleGraceSeconds
        );
      }
    }

    return fresh;
  } catch (error) {
    if (staleValue !== null && options.fallbackToStaleOnError?.(error)) {
      return staleValue;
    }

    throw error;
  }
}

// Every scoped request verifies its generation before joining a local flight.
// Match the longest scoped dataset (past-year Wrapped).
const GENERATION_TTL = 7 * 24 * 60 * 60;
const LEASE_TTL = 25;
const WAIT_MS = 8_000;
const MAX_DEGRADED_LOADS = 8;
// EVAL is write-capable, so generation checks use the primary command path.
const GENERATION = `-- metrics-generation
local current = redis.call("GET", KEYS[1])
if current then return current end
redis.call("SET", KEYS[1], ARGV[1], "EX", ARGV[2])
return ARGV[1]`;
const ACQUIRE = `-- metrics-acquire
if redis.call("GET", KEYS[1]) ~= ARGV[1] then return {-1} end
local entry = redis.call("GET", KEYS[3])
if entry then
  local metadata = cjson.decode(entry)
  if metadata.expiresAt > tonumber(ARGV[5]) and
      (ARGV[4] == "read" or metadata.writtenBy ~= ARGV[4]) then
    return {2, entry}
  end
end
if redis.call("SET", KEYS[2], ARGV[2], "NX", "EX", ARGV[3]) then return {1} end
return {0}`;
const RELEASE = `-- metrics-release
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0`;
const VALIDATE = `-- metrics-validate
if redis.call("GET", KEYS[1]) == ARGV[1] and redis.call("GET", KEYS[2]) == ARGV[2] then
  return 1
end
return 0`;
const PUBLISH = `-- metrics-publish
if redis.call("GET", KEYS[1]) ~= ARGV[1] or redis.call("GET", KEYS[2]) ~= ARGV[2] then
  return 0
end
redis.call("SET", KEYS[3], ARGV[3], "EX", ARGV[4])
if tonumber(ARGV[6]) > 0 then
  redis.call("SET", KEYS[4], ARGV[5], "EX", ARGV[6])
end
redis.call("DEL", KEYS[2])
return 1`;

const PUBLISH_SOURCE = `-- metrics-source
if redis.call("GET", KEYS[1]) ~= ARGV[1] or redis.call("GET", KEYS[2]) ~= ARGV[2] then
  return 0
end
redis.call("SET", KEYS[3], ARGV[3], "EX", ARGV[4])
return 1`;

type SourceContext = {
  namespace: string;
  cacheable: boolean;
  fence?: { generationKey: string; generation: string; lease: string; owner: string };
};
const sourceContext = new AsyncLocalStorage<SourceContext>();
const localGenerations = new Map<string, string>();
const metricFlights = new Map<string, Promise<unknown>>();
let degradedLoads = 0;

export function metricsSourceContext(): SourceContext | undefined {
  return sourceContext.getStore();
}

/** HTTP cache entries used by a scoped fill must obey the same publication fence. */
export async function cacheMetricsSource<T>(key: string, value: T, ttl: number) {
  const context = metricsSourceContext();
  if (context?.cacheable === false) return;
  const fence = context?.fence;
  const redis = fence && getRedisClient();
  if (!fence || !redis) return cacheSet(key, value, ttl);

  try {
    const accepted = await redis.eval(
      PUBLISH_SOURCE,
      [fence.generationKey, fence.lease, key],
      [fence.generation, fence.owner, JSON.stringify(value), ttl]
    );
    if (accepted === 1) setMemoryCacheValue(key, value, ttl);
    else cacheEvents.rejected++;
  } catch {
    // The enclosing fill still has to validate its own publication.
  }
}

export function resetLocalTimelineCache() {
  for (const key of memoryCache.keys())
    if (key.includes(":metrics-timeline:")) memoryCache.delete(key);
}

function generationKey(scope: string) {
  return `metrics-generation:v1:${scope.toLowerCase()}`;
}

function localGeneration(scope: string, advance = false): string {
  scope = scope.toLowerCase();
  const previous = localGenerations.get(scope);
  if (previous && !advance) return previous;
  const generation = crypto.randomUUID();
  localGenerations.set(scope, generation);
  if (localGenerations.size > MAX_MEMORY_CACHE_ENTRIES) {
    const oldest = localGenerations.keys().next();
    if (!oldest.done) localGenerations.delete(oldest.value);
  }
  return generation;
}

async function readGeneration(redis: Redis, key: string): Promise<string> {
  const value = await redis.eval(
    GENERATION, [key], [crypto.randomUUID(), GENERATION_TTL]
  ).catch(() => null);
  if (typeof value !== "string")
    throw new Error("Metric cache generation unavailable");
  return value;
}

// Only bounded, aggregate counters are recorded. Keys and credentials stay out of logs.
const cacheEvents = {
  l1: 0,
  l2: 0,
  miss: 0,
  invalidation: 0,
  rejected: 0,
  contention: 0,
  acquired: 0,
  coalesced: 0,
  fallback: 0,
};
export function metricsCacheStats() {
  return { ...cacheEvents };
}

type ScopedEntry<T> = {
  value: T;
  expiresAt: number;
  savedAt: number;
  writtenBy: string;
};

async function readScoped<T>(
  redis: Redis | null,
  key: string,
  maxAgeSeconds = Infinity
): Promise<T | null> {
  const usable = (entry: ScopedEntry<T>) =>
    entry.expiresAt > Date.now() && Date.now() - entry.savedAt < maxAgeSeconds * 1000;
  const memory = getMemoryCacheValue<ScopedEntry<T>>(key);
  if (memory && usable(memory)) {
    cacheEvents.l1++;
    return memory.value;
  }
  const entry = await redis?.get<ScopedEntry<T>>(key);
  if (!entry || !usable(entry)) return null;
  cacheEvents.l2++;
  setMemoryCacheValue(key, entry, (entry.expiresAt - Date.now()) / 1000);
  return entry.value;
}

async function degraded<T>(loadFresh: () => Promise<T>): Promise<T> {
  if (degradedLoads >= MAX_DEGRADED_LOADS)
    throw new Error("Metric cache temporarily unavailable");
  cacheEvents.fallback++;
  degradedLoads++;
  try {
    return await sourceContext.run(
      { namespace: crypto.randomUUID(), cacheable: false },
      loadFresh
    );
  } finally {
    degradedLoads--;
  }
}

function ttlFor<T>(options: MetricsCacheOptions<T>, value: T) {
  const ttl = typeof options.ttlSeconds === "function"
    ? options.ttlSeconds(value)
    : options.ttlSeconds;
  return isValidTtl(ttl) ? Math.ceil(ttl) : 0;
}

function staleTtlFor<T>(options: MetricsCacheOptions<T>, ttl: number) {
  const grace = options.staleGraceSeconds ?? DEFAULT_METRICS_STALE_GRACE_SECONDS;
  return options.fallbackToStaleOnError && ttl && isValidTtl(grace)
    ? ttl + Math.ceil(grace)
    : 0;
}

async function loadScoped<T>(
  scope: string,
  options: MetricsCacheOptions<T>,
  loadFresh: () => Promise<T>,
  initialGeneration: string
): Promise<T> {
  const redis = getRedisClient();
  const versionKey = generationKey(scope);
  const deadline = Date.now() + WAIT_MS;
  for (let attempt = 0; attempt < 3; attempt++) {
    let generation: string;
    try {
      generation = initialGeneration;
      if (attempt > 0)
        generation = redis
          ? await readGeneration(redis, versionKey)
          : localGeneration(scope);
    } catch {
      return degraded(loadFresh);
    }
    const key = `metrics-value:v1:${generation}:${options.key}`;
    const staleKey = staleMetricsCacheKey(key);
    const lease = `${key}:lease`;
    const owner = crypto.randomUUID();
    let stale: T | null = null;
    let acquired = false;

    try {
      const maxAge = options.bypass && attempt === 0
        ? options.reuseOnBypassSeconds ?? 0
        : Infinity;
      if (maxAge > 0) {
        // Ordinary shared misses read the value and claim ownership in one command.
        const cached = await readScoped<T>(options.bypass ? redis : null, key, maxAge);
        if (cached !== null) return cached;
      }
      cacheEvents.miss++;
      if (redis) {
        const previous = options.bypass && attempt === 0
          ? (await redis.get<ScopedEntry<T>>(key))?.writtenBy ?? "missing"
          : "read";
        let delay = 8;
        do {
          const result = await redis.eval(
            ACQUIRE,
            [versionKey, lease, key],
            [generation, owner, LEASE_TTL, previous, Date.now()]
          );
          if (!Array.isArray(result)) throw new Error("Invalid cache claim response");
          const [status, payload] = result;
          if (status === 2) {
            const entry = (typeof payload === "string"
              ? JSON.parse(payload)
              : payload) as ScopedEntry<T>;
            cacheEvents.l2++;
            setMemoryCacheValue(key, entry, (entry.expiresAt - Date.now()) / 1000);
            return entry.value;
          }
          if (status === -1) break;
          if (status === 1) {
            acquired = true;
            cacheEvents.acquired++;
            break;
          }
          cacheEvents.contention++;
          const remaining = deadline - Date.now();
          if (remaining <= 0) break;
          await new Promise(resolve =>
            setTimeout(resolve, Math.min(remaining, delay * (1 + Math.random())))
          );
          delay = Math.min(delay * 2, 40);
        } while (Date.now() < deadline);
      }
      if ((!redis || acquired) && !options.bypass && options.fallbackToStaleOnError)
        stale = await readScoped<T>(redis, staleKey);
    } catch {
      if (redis && acquired) await redis.eval(RELEASE, [lease], [owner]).catch(() => {});
      return degraded(loadFresh);
    }

    if (redis && !acquired) {
      if (Date.now() >= deadline) throw new Error("Metric cache fill timed out");
      continue;
    }

    let published = false;
    let releasedByPublish = false;
    try {
      const context = {
        // Partition raw responses by lease domain so two distinct metric
        // owners cannot race to overwrite the same HTTP cache entry.
        namespace: `${generation}:${options.key}`,
        cacheable: true,
        ...(redis ? { fence: { generationKey: versionKey, generation, lease, owner } } : {}),
      };
      const value = await sourceContext.run(context, loadFresh);
      const ttl = ttlFor(options, value);
      const staleTtl = staleTtlFor(options, ttl);
      const savedAt = Date.now();
      const entry = { value, expiresAt: savedAt + ttl * 1000, savedAt, writtenBy: owner };
      const staleEntry = { ...entry, expiresAt: savedAt + staleTtl * 1000 };
      const payload = redis && ttl ? JSON.stringify(entry) : "";
      const share = payload && (!options.maxSharedBytes ||
        Buffer.byteLength(payload) <= options.maxSharedBytes);
      if (redis && share) {
        published = (await redis.eval(
          PUBLISH,
          [versionKey, lease, key, staleKey],
          [
            generation, owner, payload, ttl,
            staleTtl ? JSON.stringify(staleEntry) : "", staleTtl,
          ]
        ).catch(() => {
          throw new Error("Metric cache publication unavailable");
        })) === 1;
        releasedByPublish = published;
      } else {
        published = redis
          ? (await redis.eval(VALIDATE, [versionKey, lease], [generation, owner]).catch(() => {
              throw new Error("Metric cache publication unavailable");
            })) === 1
          : localGeneration(scope) === generation;
      }
      if (published) {
        setMemoryCacheValue(key, entry, ttl);
        setMemoryCacheValue(staleKey, staleEntry, staleTtl);
        return value;
      }
      cacheEvents.rejected++;
    } catch (error) {
      if (stale !== null && options.fallbackToStaleOnError?.(error) &&
          (redis ? await readGeneration(redis, versionKey) : localGeneration(scope)) === generation)
        return stale;
      throw error;
    } finally {
      if (redis && !releasedByPublish)
        await redis.eval(RELEASE, [lease], [owner]).catch(() => {});
    }
  }
  throw new Error("Metric cache changed during refresh");
}

async function coalesce<T>(key: string, load: () => Promise<T>): Promise<T> {
  const existing = metricFlights.get(key);
  if (existing) {
    cacheEvents.coalesced++;
    return existing as Promise<T>;
  }
  const work = load();
  metricFlights.set(key, work);
  try {
    return await work;
  } finally {
    if (metricFlights.get(key) === work) metricFlights.delete(key);
  }
}

export async function withMetricsCache<T>(
  options: MetricsCacheOptions<T>,
  loadFresh: () => Promise<T>
): Promise<T> {
  const scope = /^(?:metrics|metrics-timeline):([^:]+):/.exec(options.key)?.[1];
  if (!scope) return coalesce(options.key, () => loadMetricsCache(options, loadFresh));
  // Nested loads share the outer outage budget and remain uncached even
  // if Redis recovers partway through the request.
  if (metricsSourceContext()?.cacheable === false) return loadFresh();

  const redis = getRedisClient();
  let generation: string;
  try {
    generation = redis
      ? await readGeneration(redis, generationKey(scope))
      : localGeneration(scope);
  } catch {
    return coalesce(`degraded:${options.key}`, () => degraded(loadFresh));
  }
  const flightKey = `${generation}:${options.key}:${Boolean(redis && options.bypass)}`;
  return coalesce(flightKey, () => loadScoped(scope, options, loadFresh, generation));
}

/**
 * Removes a single cache key from both the in-process memory store and Redis.
 * Used by callers with an unscoped cache key. Account metrics are invalidated
 * by changing their generation.
 */
export async function cacheDelete(key: string): Promise<void> {
  const keys = [key, staleMetricsCacheKey(key)];

  for (const cacheKey of keys) {
    memoryCache.delete(cacheKey);
  }

  const redis = getRedisClient();
  if (!redis) return;

  try {
    await redis.del(...keys);
  } catch {
    // Cache invalidation failures must not surface to callers.
  }
}

const INVALIDATE = `-- metrics-invalidate
local entries = {}
for index, key in ipairs(KEYS) do
  entries[#entries + 1] = key
  entries[#entries + 1] = ARGV[index]
end
redis.call("MSET", unpack(entries))
for _, key in ipairs(KEYS) do
  redis.call("EXPIRE", key, ARGV[#ARGV])
end
return #KEYS`;

/** Advance even when no cached values exist. Old generation keys expire on their own. */
export async function invalidateUserMetricsCache(...userIds: string[]): Promise<void> {
  const scopes = [...new Set(userIds.filter(Boolean).map(id => id.toLowerCase()))];
  if (!scopes.length) return;
  for (const scope of scopes) localGeneration(scope, true);
  const redis = getRedisClient();
  if (redis) {
    await redis.eval(
      INVALIDATE,
      scopes.map(generationKey),
      [...scopes.map(() => crypto.randomUUID()), GENERATION_TTL]
    );
  }
  cacheEvents.invalidation++;
}

/**
 * Drops the cached leaderboards (`leaderboard:v1:<period>`) so the next
 * request rebuilds them with current eligibility.
 *
 * Only the boards: each player's last good stats
 * (`leaderboard:player:last-good:*`) stay. This used to match every
 * `leaderboard:` key, so every sign-up, settings change and account deletion
 * also wiped ~230 players' saved stats for all three periods, and the next
 * build refetched everyone from GitHub: slow pages, a burst of Active CPU,
 * and the rate-limit failures that zero players out.
 */
export async function invalidateLeaderboardCache(): Promise<void> {
  const prefix = `leaderboard:v1:`;

  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }

  const redis = getRedisClient();
  if (!redis) return;

  try {
    let cursor = 0;
    do {
      const [nextCursor, keys] = await redis.scan(cursor, {
        match: `${prefix}*`,
        count: 100,
      });
      if (keys.length > 0) {
        await redis.del(...keys);
      }
      cursor = Number(nextCursor);
    } while (cursor !== 0);
  } catch (e) {
    // Invalidation failures must not break the settings/webhook response.
  }
}
