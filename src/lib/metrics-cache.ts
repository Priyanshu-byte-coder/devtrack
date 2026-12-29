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

type ActiveCacheOperation = {
  key: string;
  invalidated: boolean;
};

// Track only currently executing async operations and Redis deletions so
// steady-state memory usage is zero and warm reads perform zero extra Redis calls.
const activeOperations = new Set<ActiveCacheOperation>();
const pendingInvalidations = new Set<(key: string) => boolean>();

function isPendingInvalidation(key: string): boolean {
  for (const matches of pendingInvalidations) {
    if (matches(key)) return true;
  }
  return false;
}

function invalidateMemoryAndFlights(matches: (key: string) => boolean): void {
  for (const key of memoryCache.keys()) {
    if (matches(key)) {
      memoryCache.delete(key);
    }
  }
  for (const key of metricFlights.keys()) {
    if (matches(key)) {
      metricFlights.delete(key);
    }
  }
  for (const op of activeOperations) {
    if (matches(op.key)) {
      op.invalidated = true;
    }
  }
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
  if (isPendingInvalidation(key)) {
    return null;
  }

  const memoryValue = getMemoryCacheValue<T>(key);
  if (memoryValue !== null) {
    return memoryValue;
  }

  const redis = getRedisClient();

  if (redis) {
    const op: ActiveCacheOperation = { key, invalidated: false };
    activeOperations.add(op);
    try {
      const redisValue = await redis.get<T>(key);
      if (op.invalidated || isPendingInvalidation(key)) {
        return null;
      }
      if (redisValue !== null && ttlSeconds !== undefined) {
        setMemoryCacheValue(key, redisValue, ttlSeconds);
      }
      return redisValue;
    } catch (e) {
      return null;
    } finally {
      activeOperations.delete(op);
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
  if (!isValidTtl(ttlSeconds) || isPendingInvalidation(key)) {
    return;
  }

  const redis = getRedisClient();

  if (redis) {
    const op: ActiveCacheOperation = { key, invalidated: false };
    activeOperations.add(op);
    let redisWritten = false;
    try {
      await redis.set(key, value, { ex: ttlSeconds });
      redisWritten = true;
    } catch (e) {
      // Cache failures must not break dashboard metrics.
    } finally {
      activeOperations.delete(op);
    }

    if (op.invalidated || isPendingInvalidation(key)) {
      if (redisWritten) {
        const matchesKey = (candidate: string) => candidate === key;
        pendingInvalidations.add(matchesKey);
        try {
          await redis.del(key);
        } catch {
          // Best-effort cleanup of a racing write.
        } finally {
          pendingInvalidations.delete(matchesKey);
        }
      }
      return;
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
  if (!options.bypass) {
    const defaultTtl =
      typeof options.ttlSeconds === "number" ? options.ttlSeconds : undefined;
    const cached = await cacheGet<T>(options.key, defaultTtl);

    if (cached !== null) {
      return cached;
    }
  }

  const op: ActiveCacheOperation = { key: options.key, invalidated: false };
  activeOperations.add(op);
  let staleValue: T | null = null;

  try {
    if (!options.bypass && options.fallbackToStaleOnError) {
      staleValue = await cacheGet<T>(staleMetricsCacheKey(options.key));
    }

    try {
      const fresh = await loadFresh();
      if (op.invalidated) {
        return fresh;
      }

      const ttlSeconds =
        typeof options.ttlSeconds === "function"
          ? options.ttlSeconds(fresh)
          : options.ttlSeconds;

      await cacheSet(options.key, fresh, ttlSeconds);

      if (!op.invalidated && options.fallbackToStaleOnError) {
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
      if (
        !op.invalidated &&
        staleValue !== null &&
        options.fallbackToStaleOnError?.(error)
      ) {
        return staleValue;
      }

      throw error;
    }
  } finally {
    activeOperations.delete(op);
  }
}

// Coalesce both ordinary cache misses and explicit refreshes for one scope.
const metricFlights = new Map<string, Promise<unknown>>();
export async function withMetricsCache<T>(
  options: MetricsCacheOptions<T>,
  loadFresh: () => Promise<T>
): Promise<T> {
  const existing = metricFlights.get(options.key);
  if (existing) return existing as Promise<T>;
  const work = loadMetricsCache(options, loadFresh);
  metricFlights.set(options.key, work);
  try {
    return await work;
  } finally {
    if (metricFlights.get(options.key) === work)
      metricFlights.delete(options.key);
  }
}

async function runInvalidation(
  matches: (key: string) => boolean,
  invalidateRedis: (
    redis: NonNullable<ReturnType<typeof getRedisClient>>
  ) => Promise<void>
): Promise<void> {
  invalidateMemoryAndFlights(matches);

  const redis = getRedisClient();
  if (!redis) return;

  pendingInvalidations.add(matches);
  try {
    await invalidateRedis(redis);
  } catch {
    // Cache invalidation failures must not surface to callers.
  } finally {
    pendingInvalidations.delete(matches);
  }
}

/**
 * Removes a single cache key from both the in-process memory store and Redis.
 * Used to evict a specific entry (e.g. the shared leaderboard key) without
 * scanning all keys the way invalidateUserMetricsCache does for per-user data.
 */
export async function cacheDelete(key: string): Promise<void> {
  const staleKey = staleMetricsCacheKey(key);
  await runInvalidation(
    (candidate) => candidate === key || candidate === staleKey,
    async (redis) => {
      await redis.del(key, staleKey);
    }
  );
}

/**
 * Evicts all cached metric keys associated with a specific user from memory and Redis.
 * @param userId - The user's ID whose metrics should be invalidated.
 * @returns A promise that resolves when the invalidation is complete.
 */
export async function invalidateUserMetricsCache(
  userId: string
): Promise<void> {
  const prefix = `metrics:${userId}:`;
  await runInvalidation(
    (candidate) => candidate.startsWith(prefix),
    (redis) => deleteRedisKeysByPattern(redis, `${prefix}*`)
  );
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
async function deleteRedisKeysByPattern(
  redis: NonNullable<ReturnType<typeof getRedisClient>>,
  match: string
): Promise<void> {
  let cursor = 0;
  do {
    const [nextCursor, keys] = await redis.scan(cursor, {
      match,
      count: 100,
    });
    if (keys.length > 0) {
      await redis.del(...keys);
    }
    cursor = Number(nextCursor);
  } while (cursor !== 0);
}

/**
 * Drops cached leaderboard boards (and any in-flight build locks) while keeping
 * each player's last good stats (`leaderboard:player:last-good:*`) intact.
 *
 * When `period` is supplied, only cached boards/language subkeys and locks
 * for that period are removed so refreshing one period preserves the others.
 */
export async function invalidateLeaderboardCache(
  period?: string
): Promise<void> {
  const boardPattern = period
    ? `leaderboard:v1:${period}:*`
    : `leaderboard:v1:*`;
  const boardPrefix = period ? `leaderboard:v1:${period}:` : `leaderboard:v1:`;
  const lockPattern = period
    ? `leaderboard:build-lock:v1:leaderboard:v1:${period}*`
    : `leaderboard:build-lock:v1:*`;
  const lockPrefix = period
    ? `leaderboard:build-lock:v1:leaderboard:v1:${period}`
    : `leaderboard:build-lock:v1:`;

  await runInvalidation(
    (candidate) =>
      candidate.startsWith(boardPrefix) || candidate.startsWith(lockPrefix),
    async (redis) => {
      await deleteRedisKeysByPattern(redis, boardPattern);
      await deleteRedisKeysByPattern(redis, lockPattern);
    }
  );
}
