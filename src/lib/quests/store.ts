import "server-only";
import { getRedisClient } from "@/lib/metrics-cache";

/**
 * Quest boards live in Redis (next to the AI quota), so the feature needs no
 * migration. Without Redis (local dev) they fall back to this process.
 */
const memory = new Map<string, { value: unknown; expiresAt: number }>();

function readMemory<T>(key: string): T | null {
  const hit = memory.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    memory.delete(key);
    return null;
  }
  return hit.value as T;
}

export async function storeGet<T>(key: string): Promise<T | null> {
  const redis = getRedisClient();
  if (!redis) return readMemory<T>(key);
  return ((await redis.get<T>(key)) ?? null) as T | null;
}

export async function storeSet<T>(
  key: string,
  value: T,
  ttlSeconds: number
): Promise<void> {
  const redis = getRedisClient();
  if (!redis) {
    memory.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    return;
  }
  await redis.set(key, value, { ex: ttlSeconds });
}

/** Sets only if absent. True when this caller got it (a lock). */
export async function storeClaim(
  key: string,
  ttlSeconds: number
): Promise<boolean> {
  const redis = getRedisClient();
  if (!redis) {
    if (readMemory(key) !== null) return false;
    memory.set(key, { value: 1, expiresAt: Date.now() + ttlSeconds * 1000 });
    return true;
  }
  return (await redis.set(key, 1, { nx: true, ex: ttlSeconds })) === "OK";
}

export async function storeRelease(key: string): Promise<void> {
  const redis = getRedisClient();
  if (!redis) {
    memory.delete(key);
    return;
  }
  await redis.del(key);
}

/** Adds to counters in a hash. Never throws: stats must not break the board. */
export async function storeCount(
  key: string,
  fields: Record<string, number>,
  ttlSeconds: number
): Promise<void> {
  try {
    const redis = getRedisClient();
    if (!redis) {
      const hash = readMemory<Record<string, number>>(key) ?? {};
      for (const [field, by] of Object.entries(fields))
        hash[field] = (hash[field] ?? 0) + by;
      memory.set(key, {
        value: hash,
        expiresAt: Date.now() + ttlSeconds * 1000,
      });
      return;
    }
    const pipeline = redis.pipeline();
    for (const [field, by] of Object.entries(fields))
      pipeline.hincrby(key, field, by);
    pipeline.expire(key, ttlSeconds);
    await pipeline.exec();
  } catch (error) {
    console.warn("[quests] failed to record stats", error);
  }
}

/** Test helper. */
export function resetQuestMemoryStore() {
  memory.clear();
}
