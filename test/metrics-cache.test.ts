import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  metricsCacheKey,
  isMetricsCacheBypassed,
  cacheDelete,
  cacheGet,
  cacheGetMany,
  cacheSet,
  invalidateUserMetricsCache,
  withMetricsCache,
} from "../src/lib/metrics-cache";

declare global {
  // eslint-disable-next-line no-var
  var metricsMemoryCache:
    Map<string, { value: unknown; expiresAt: number }> | undefined;
}

// Mock Redis
const mockRedisGet = vi.fn();
const mockRedisSet = vi.fn();
const mockRedisMget = vi.fn();

vi.mock("@upstash/redis", () => {
  return {
    Redis: vi.fn(function () {
      return {
        get: mockRedisGet,
        set: mockRedisSet,
        del: vi.fn(),
        scan: vi.fn().mockResolvedValue(["0", []]),
        mget: mockRedisMget,
      };
    }),
  };
});

describe("metrics-cache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete globalThis.metricsMemoryCache;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });

  describe("metricsCacheKey", () => {
    it("verify key format includes userId, endpoint, and params", () => {
      const key = metricsCacheKey("user123", "activity", { year: 2023 });
      expect(key).toBe("metrics:user123:activity:year=2023");
    });

    it("verify params are sorted and serialized", () => {
      const key1 = metricsCacheKey("user123", "activity", { b: 2, a: 1 });
      const key2 = metricsCacheKey("user123", "activity", { a: 1, b: 2 });

      expect(key1).toBe("metrics:user123:activity:a=1&b=2");
      expect(key2).toBe("metrics:user123:activity:a=1&b=2");
    });
  });

  describe("isMetricsCacheBypassed", () => {
    it("verify refresh, bypassCache, and sync params", () => {
      expect(
        isMetricsCacheBypassed(new NextRequest("http://localhost?refresh=true"))
      ).toBe(true);
      expect(
        isMetricsCacheBypassed(
          new NextRequest("http://localhost?bypassCache=1")
        )
      ).toBe(true);
      expect(
        isMetricsCacheBypassed(new NextRequest("http://localhost?sync=yes"))
      ).toBe(true);
      expect(
        isMetricsCacheBypassed(
          new NextRequest("http://localhost?refresh=false")
        )
      ).toBe(false);
    });

    it("verify x-devtrack-cache-bypass header", () => {
      const req = new NextRequest("http://localhost", {
        headers: new Headers({ "x-devtrack-cache-bypass": "on" }),
      });
      expect(isMetricsCacheBypassed(req)).toBe(true);
    });

    it("verify non-bypass values are rejected", () => {
      expect(
        isMetricsCacheBypassed(
          new NextRequest("http://localhost?refresh=false")
        )
      ).toBe(false);
      expect(
        isMetricsCacheBypassed(new NextRequest("http://localhost?refresh=0"))
      ).toBe(false);
      expect(
        isMetricsCacheBypassed(new NextRequest("http://localhost?refresh=no"))
      ).toBe(false);
      expect(
        isMetricsCacheBypassed(
          new NextRequest("http://localhost?bypassCache=off")
        )
      ).toBe(false);
    });

    it("verify missing parameters do not bypass", () => {
      expect(isMetricsCacheBypassed(new NextRequest("http://localhost"))).toBe(
        false
      );
      expect(
        isMetricsCacheBypassed(new NextRequest("http://localhost?other=value"))
      ).toBe(false);
    });

    it("verify case insensitive bypass values", () => {
      expect(
        isMetricsCacheBypassed(new NextRequest("http://localhost?refresh=TRUE"))
      ).toBe(true);
      expect(
        isMetricsCacheBypassed(new NextRequest("http://localhost?refresh=YES"))
      ).toBe(true);
      expect(
        isMetricsCacheBypassed(new NextRequest("http://localhost?refresh=ON"))
      ).toBe(true);
    });

    it("verify combination of query param and header bypass", () => {
      const req = new NextRequest("http://localhost?refresh=true", {
        headers: new Headers({ "x-devtrack-cache-bypass": "1" }),
      });
      expect(isMetricsCacheBypassed(req)).toBe(true);
    });
  });

  describe("cacheGet/cacheSet", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("verify TTL expiration logic", async () => {
      await cacheSet("test-ttl-key", "data", 10);
      expect(await cacheGet("test-ttl-key")).toBe("data");

      vi.advanceTimersByTime(11000);

      expect(await cacheGet("test-ttl-key")).toBeNull();
    });

    it("verify MAX_CACHE_ENTRIES bound", async () => {
      for (let i = 0; i < 505; i++) {
        await cacheSet(`key-${i}`, `val-${i}`, 60);
      }

      expect(await cacheGet("key-0")).toBeNull();
      expect(await cacheGet("key-504")).toBe("val-504");
    });

    it("verify invalid TTL values are handled", async () => {
      await cacheSet("invalid-1", "data", -5);
      expect(await cacheGet("invalid-1")).toBeNull();

      await cacheSet("invalid-2", "data", NaN);
      expect(await cacheGet("invalid-2")).toBeNull();

      await cacheSet("invalid-3", "data", 0);
      expect(await cacheGet("invalid-3")).toBeNull();
    });
    it("deletes both fresh and stale cache entries", async () => {
      const key = "delete-with-stale-key";
      const staleKey = `${key}:stale`;

      await cacheSet(key, "fresh-data", 60);
      await cacheSet(staleKey, "stale-data", 3600);

      expect(await cacheGet(key)).toBe("fresh-data");
      expect(await cacheGet(staleKey)).toBe("stale-data");

      await cacheDelete(key);

      expect(await cacheGet(key)).toBeNull();
      expect(await cacheGet(staleKey)).toBeNull();
    });
  });

  describe("withMetricsCache", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("verify bypass skips cache", async () => {
      let loadCount = 0;
      const loadFresh = async () => {
        loadCount++;
        return "fresh-data";
      };

      const options = { bypass: true, key: "bypass-key", ttlSeconds: 60 };

      await withMetricsCache(options, loadFresh);
      expect(loadCount).toBe(1);

      await withMetricsCache(options, loadFresh);
      expect(loadCount).toBe(2);

      options.bypass = false;
      const val = await withMetricsCache(options, loadFresh);
      expect(val).toBe("fresh-data");
      expect(loadCount).toBe(2);
    });

    it("does not join a pre-webhook load or let it replace newer data", async () => {
      const key = metricsCacheKey("hook", "prs");
      const options = {
        key,
        bypass: false,
        ttlSeconds: 1800,
        fallbackToStaleOnError: () => true,
      };
      const old = Promise.withResolvers<string>();
      const started = Promise.withResolvers<void>();
      const first = withMetricsCache(options, () => {
        started.resolve();
        return old.promise;
      });
      await started.promise;
      await invalidateUserMetricsCache("hook");
      const second = withMetricsCache(options, async () => "after");
      old.resolve("before");

      expect(await first).toBe("before");
      expect(await second).toBe("after");
      expect(await cacheGet(key)).toBe("after");
      expect(await cacheGet(`${key}:stale`)).toBe("after");
    });

    it("discards a late refresh only for the invalidated user", async () => {
      const key = metricsCacheKey("42", "streak");
      const peer = metricsCacheKey("420", "streak");
      const options = { bypass: true, ttlSeconds: 60 };
      const old = Promise.withResolvers<string>();
      const load = () => old.promise;
      const first = withMetricsCache({ ...options, key }, load);
      const other = withMetricsCache({ ...options, key: peer }, load);
      await invalidateUserMetricsCache("42");
      old.resolve("previous");
      await Promise.all([first, other]);

      expect(await cacheGet(key)).toBeNull();
      expect(await cacheGet(peer)).toBe("previous");
    });

    it("verify fallback to loadFresh on cache miss", async () => {
      const loadFresh = vi.fn().mockResolvedValue("new-data");
      const options = { bypass: false, key: "miss-key", ttlSeconds: 60 };

      const val1 = await withMetricsCache(options, loadFresh);
      expect(val1).toBe("new-data");
      expect(loadFresh).toHaveBeenCalledTimes(1);

      const val2 = await withMetricsCache(options, loadFresh);
      expect(val2).toBe("new-data");
      expect(loadFresh).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(61000);
      const val3 = await withMetricsCache(options, loadFresh);
      expect(val3).toBe("new-data");
      expect(loadFresh).toHaveBeenCalledTimes(2);
    });
    it("returns stale data when refresh fails with an approved error", async () => {
      const rateLimitError = new Error("GitHub rate limit exceeded");
      rateLimitError.name = "GitHubRateLimitError";

      const options = {
        bypass: false,
        key: "stale-rate-limit-key",
        ttlSeconds: 60,
        staleGraceSeconds: 3600,
        fallbackToStaleOnError: (error: unknown) =>
          error instanceof Error && error.name === "GitHubRateLimitError",
      };

      const firstLoader = vi.fn().mockResolvedValue("cached-data");

      await expect(withMetricsCache(options, firstLoader)).resolves.toBe(
        "cached-data"
      );

      vi.advanceTimersByTime(61_000);

      const failingLoader = vi.fn().mockRejectedValue(rateLimitError);

      await expect(withMetricsCache(options, failingLoader)).resolves.toBe(
        "cached-data"
      );

      expect(failingLoader).toHaveBeenCalledTimes(1);
    });

    it("does not return stale data for unrelated errors", async () => {
      const options = {
        bypass: false,
        key: "stale-unrelated-error-key",
        ttlSeconds: 60,
        staleGraceSeconds: 3600,
        fallbackToStaleOnError: (error: unknown) =>
          error instanceof Error && error.name === "GitHubRateLimitError",
      };

      await withMetricsCache(options, vi.fn().mockResolvedValue("cached-data"));

      vi.advanceTimersByTime(61_000);

      await expect(
        withMetricsCache(
          options,
          vi.fn().mockRejectedValue(new Error("database unavailable"))
        )
      ).rejects.toThrow("database unavailable");
    });

    it("does not use stale data when cache bypass is requested", async () => {
      const rateLimitError = new Error("GitHub rate limit exceeded");
      rateLimitError.name = "GitHubRateLimitError";

      const options = {
        bypass: false,
        key: "stale-bypass-key",
        ttlSeconds: 60,
        staleGraceSeconds: 3600,
        fallbackToStaleOnError: (error: unknown) =>
          error instanceof Error && error.name === "GitHubRateLimitError",
      };

      await withMetricsCache(options, vi.fn().mockResolvedValue("cached-data"));

      vi.advanceTimersByTime(61_000);

      await expect(
        withMetricsCache(
          { ...options, bypass: true },
          vi.fn().mockRejectedValue(rateLimitError)
        )
      ).rejects.toThrow("GitHub rate limit exceeded");
    });
  });

  describe("invalidation during Redis calls", () => {
    beforeEach(() => {
      process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
      process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
      vi.resetModules();
    });

    it("does not promote a Redis hit that crossed a webhook into memory", async () => {
      const cache = await import("../src/lib/metrics-cache");
      const key = metricsCacheKey("reader", "prs");
      const read = Promise.withResolvers<string>();
      mockRedisGet
        .mockReturnValueOnce(read.promise)
        .mockResolvedValueOnce(null);
      const result = cache.withMetricsCache(
        { key, bypass: false, ttlSeconds: 1800 },
        async () => "unexpected"
      );
      await cache.invalidateUserMetricsCache("reader");
      read.resolve("before");

      expect(await result).toBe("before");
      expect(await cache.cacheGet(key)).toBeNull();
      expect(mockRedisGet).toHaveBeenCalledTimes(2);
    });

    it("does not refill memory or write the stale copy after a pending SET", async () => {
      const cache = await import("../src/lib/metrics-cache");
      const key = metricsCacheKey("writer", "prs");
      const started = Promise.withResolvers<void>();
      const write = Promise.withResolvers<void>();
      mockRedisSet.mockImplementationOnce(() => {
        started.resolve();
        return write.promise;
      });
      const result = cache.withMetricsCache(
        {
          key,
          bypass: true,
          ttlSeconds: 1800,
          fallbackToStaleOnError: () => true,
        },
        async () => "before"
      );
      await started.promise;
      await cache.cacheDelete(key);
      write.resolve();
      expect(await result).toBe("before");
      mockRedisGet.mockResolvedValueOnce(null);
      expect(await cache.cacheGet(key)).toBeNull();
      expect(mockRedisSet).toHaveBeenCalledTimes(1);
    });
  });

  describe("cacheGetMany", () => {
    const loadCacheGetManyWithRedis = async () => {
      process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
      process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
      vi.resetModules();
      const mod = await import("../src/lib/metrics-cache");
      return mod.cacheGetMany;
    };

    const loadCacheGetManyWithoutRedis = async () => {
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      vi.resetModules();
      const mod = await import("../src/lib/metrics-cache");
      return mod.cacheGetMany;
    };

    it("returns an empty array for an empty keys array", async () => {
      await expect(cacheGetMany([])).resolves.toEqual([]);
      expect(mockRedisMget).not.toHaveBeenCalled();

      const freshCacheGetMany = await loadCacheGetManyWithRedis();
      await expect(freshCacheGetMany([])).resolves.toEqual([]);
      expect(mockRedisMget).not.toHaveBeenCalled();
    });

    it("returns an array of null values matching input length when Redis is unavailable", async () => {
      const freshCacheGetMany = await loadCacheGetManyWithoutRedis();
      const keys = ["cooldown:primary", "cooldown:secondary", "cooldown:extra"];

      await expect(freshCacheGetMany<number>(keys)).resolves.toEqual([
        null,
        null,
        null,
      ]);
      expect(mockRedisMget).not.toHaveBeenCalled();
    });

    it("fetches multiple keys using a single Redis MGET call", async () => {
      const freshCacheGetMany = await loadCacheGetManyWithRedis();
      const keys = ["key-1", "key-2", "key-3"];
      mockRedisMget.mockResolvedValue(["val-1", "val-2", "val-3"]);

      const result = await freshCacheGetMany<string>(keys);

      expect(result).toEqual(["val-1", "val-2", "val-3"]);
      expect(mockRedisMget).toHaveBeenCalledTimes(1);
      expect(mockRedisMget).toHaveBeenCalledWith("key-1", "key-2", "key-3");
    });

    it("preserves the order of input keys in returned values", async () => {
      const freshCacheGetMany = await loadCacheGetManyWithRedis();
      const keys = ["zeta", "alpha", "mu"];
      mockRedisMget.mockResolvedValue([300, 100, 200]);

      const result = await freshCacheGetMany<number>(keys);

      expect(mockRedisMget).toHaveBeenCalledWith("zeta", "alpha", "mu");
      expect(result).toEqual([300, 100, 200]);
      expect(result[0]).toBe(300);
      expect(result[1]).toBe(100);
      expect(result[2]).toBe(200);
    });

    it("represents cache misses as null", async () => {
      const freshCacheGetMany = await loadCacheGetManyWithRedis();
      mockRedisMget.mockResolvedValueOnce(["hit-1", null, "hit-3"]);

      await expect(
        freshCacheGetMany<string>(["k1", "k2", "k3"])
      ).resolves.toEqual(["hit-1", null, "hit-3"]);

      mockRedisMget.mockResolvedValueOnce([null, null]);

      await expect(
        freshCacheGetMany<number>(["miss-1", "miss-2"])
      ).resolves.toEqual([null, null]);
    });

    it("propagates Redis MGET errors to the caller", async () => {
      const freshCacheGetMany = await loadCacheGetManyWithRedis();
      mockRedisMget.mockRejectedValue(new Error("Redis MGET failed"));

      await expect(
        freshCacheGetMany<number>(["cooldown:primary", "cooldown:secondary"])
      ).rejects.toThrow("Redis MGET failed");
    });
  });
});
