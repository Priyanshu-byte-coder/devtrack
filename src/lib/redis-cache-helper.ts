import { Redis } from "@upstash/redis";

function initializeRedis(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (!url || !token) {
    return null;
  }

  if (
    url === "your_upstash_redis_rest_url" ||
    token === "your_upstash_redis_rest_token"
  ) {
    return null;
  }

  try {
    const parsedUrl = new URL(url);

    if (parsedUrl.protocol !== "https:") {
      return null;
    }

    return new Redis({
      url,
      token,
    });
  } catch {
    console.warn(
      "Redis cache initialization failed. Continuing without Redis caching."
    );
    return null;
  }
}

const redis = initializeRedis();

export async function getCachedData<T>(key: string): Promise<T | null> {
  if (!redis) return null;

  try {
    return await redis.get<T>(key);
  } catch (e) {
    console.error("Cache read error:", e);
    return null;
  }
}

export async function setCachedData<T>(
  key: string,
  value: T,
  ttlSeconds = 300
): Promise<void> {
  if (!redis) return;

  try {
    await redis.set(key, value, { ex: ttlSeconds });
  } catch (e) {
    console.error("Cache write error:", e);
  }
}
