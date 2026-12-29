import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  metricsCacheKey,
  isMetricsCacheBypassed,
  cacheDelete,
  cacheGet,
  cacheGetMany,
  cacheSet,
  invalidateLeaderboardCache,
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
const mockRedisDel = vi.fn();
const mockRedisScan = vi.fn();

vi.mock("@upstash/redis", () => {
  return {
    Redis: vi.fn(function () {
      return {
        get: mockRedisGet,
        set: mockRedisSet,
        mget: mockRedisMget,
        del: mockRedisDel,
        scan: mockRedisScan,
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

  describe("in-flight invalidation races", () => {
    function deferred<T>() {
      let resolve!: (value: T | PromiseLike<T>) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    it("does not cache stale result or :stale backup when invalidateUserMetricsCache runs mid-flight", async () => {
      const key = metricsCacheKey("u-race-1", "activity", { range: "90d" });
      const gate = deferred<string>();
      const loader = vi
        .fn()
        .mockImplementationOnce(() => gate.promise)
        .mockResolvedValueOnce("post-webhook");

      const inflight = withMetricsCache(
        {
          bypass: false,
          key,
          ttlSeconds: 600,
          staleGraceSeconds: 3600,
          fallbackToStaleOnError: () => true,
        },
        loader
      );

      // Flush microtasks so cacheGet settles and loadFresh has started.
      await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(1));
      await invalidateUserMetricsCache("u-race-1");

      gate.resolve("pre-webhook");
      await expect(inflight).resolves.toBe("pre-webhook");

      // Neither primary nor :stale should have been repopulated.
      expect(await cacheGet(key)).toBeNull();
      expect(await cacheGet(`${key}:stale`)).toBeNull();

      await expect(
        withMetricsCache({ bypass: false, key, ttlSeconds: 600 }, loader)
      ).resolves.toBe("post-webhook");
      expect(loader).toHaveBeenCalledTimes(2);
    });

    it("detaches metricFlights on invalidation so later requests do not coalesce onto stale work or get overwritten", async () => {
      const key = metricsCacheKey("u-race-2", "repos", { scope: "all" });
      const gateA = deferred<string>();
      const gateB = deferred<string>();
      const loader = vi
        .fn()
        .mockImplementationOnce(() => gateA.promise)
        .mockImplementationOnce(() => gateB.promise);

      const reqA = withMetricsCache(
        { bypass: false, key, ttlSeconds: 600 },
        loader
      );
      await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(1));

      await invalidateUserMetricsCache("u-race-2");

      // Request B arrives after invalidation while A is still running.
      const reqB = withMetricsCache(
        { bypass: false, key, ttlSeconds: 600 },
        loader
      );
      const reqC = withMetricsCache(
        { bypass: true, key, ttlSeconds: 600 },
        loader
      );
      await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(2));

      // B finishes first and caches fresh data; A finishes later and must not overwrite B.
      gateB.resolve("fresh-b");
      await expect(reqB).resolves.toBe("fresh-b");
      await expect(reqC).resolves.toBe("fresh-b");

      gateA.resolve("stale-a");
      await expect(reqA).resolves.toBe("stale-a");

      expect(await cacheGet(key)).toBe("fresh-b");
    });

    it("does not serve invalidated stale fallback if loadFresh fails after cacheDelete", async () => {
      vi.useFakeTimers();
      try {
        const rateLimitError = new Error("GitHub rate limit exceeded");
        rateLimitError.name = "GitHubRateLimitError";
        const key = metricsCacheKey("u-race-3", "streak", {});

        const options = {
          bypass: false,
          key,
          ttlSeconds: 60,
          staleGraceSeconds: 3600,
          fallbackToStaleOnError: (err: unknown) =>
            err instanceof Error && err.name === "GitHubRateLimitError",
        };

        await withMetricsCache(
          options,
          vi.fn().mockResolvedValue("old-streak")
        );
        // Expire only the primary key while keeping :stale warm.
        vi.advanceTimersByTime(61_000);

        const gate = deferred<string>();
        const failingLoader = vi
          .fn()
          .mockImplementationOnce(() => gate.promise);
        const refresh = withMetricsCache(options, failingLoader);
        const expectation = expect(refresh).rejects.toThrow(
          "GitHub rate limit exceeded"
        );
        await vi.waitFor(() => expect(failingLoader).toHaveBeenCalledTimes(1));

        await cacheDelete(key);
        gate.reject(rateLimitError);

        await expectation;
      } finally {
        vi.useRealTimers();
      }
    });

    it("invalidates matching leaderboard flights without affecting other periods", async () => {
      const weeklyKey = "leaderboard:v1:weekly:all";
      const monthlyKey = "leaderboard:v1:monthly:all";
      const weeklyGate = deferred<string>();
      const monthlyGate = deferred<string>();
      const weeklyLoader = vi.fn(() => weeklyGate.promise);
      const monthlyLoader = vi.fn(() => monthlyGate.promise);

      const weeklyReq = withMetricsCache(
        { bypass: false, key: weeklyKey, ttlSeconds: 60 },
        weeklyLoader
      );
      const monthlyReq = withMetricsCache(
        { bypass: false, key: monthlyKey, ttlSeconds: 60 },
        monthlyLoader
      );
      await vi.waitFor(() => {
        expect(weeklyLoader).toHaveBeenCalledTimes(1);
        expect(monthlyLoader).toHaveBeenCalledTimes(1);
      });

      await invalidateLeaderboardCache("weekly");

      weeklyGate.resolve("stale-weekly");
      monthlyGate.resolve("valid-monthly");

      await expect(weeklyReq).resolves.toBe("stale-weekly");
      await expect(monthlyReq).resolves.toBe("valid-monthly");

      expect(await cacheGet(weeklyKey)).toBeNull();
      expect(await cacheGet(monthlyKey)).toBe("valid-monthly");
    });

    it("prevents Redis writes, mid-get repopulation, and racing sets without adding warm-read Redis calls", async () => {
      process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
      process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
      vi.resetModules();

      const mod = await import("../src/lib/metrics-cache");
      const key = mod.metricsCacheKey("u-redis-1", "prs", {});

      // 1. Warm read path: 1 redis.get populates memory, second read makes 0 Redis calls.
      mockRedisGet.mockResolvedValueOnce({ open: 2 });
      await expect(mod.cacheGet(key, 60)).resolves.toEqual({ open: 2 });
      await expect(mod.cacheGet(key, 60)).resolves.toEqual({ open: 2 });
      expect(mockRedisGet).toHaveBeenCalledTimes(1);
      expect(mockRedisSet).not.toHaveBeenCalled();

      // 2. Invalidation mid-loadFresh never calls redis.set.
      mockRedisScan.mockResolvedValue([0, []]);
      mockRedisGet.mockResolvedValueOnce(null);
      const freshGate = deferred<string>();
      const freshLoader = vi.fn(() => freshGate.promise);
      const flight = mod.withMetricsCache(
        {
          bypass: false,
          key: mod.metricsCacheKey("u-redis-1", "issues", {}),
          ttlSeconds: 60,
        },
        freshLoader
      );
      await vi.waitFor(() => expect(freshLoader).toHaveBeenCalledTimes(1));
      await mod.invalidateUserMetricsCache("u-redis-1");
      freshGate.resolve("stale-issues");
      await expect(flight).resolves.toBe("stale-issues");
      expect(mockRedisSet).not.toHaveBeenCalled();

      // 3. Invalidation mid-redis.get returns null and does not populate memoryCache.
      const getGate = deferred<string | null>();
      const getRaceKey = "settings:u-redis-get";
      mockRedisGet.mockImplementationOnce(() => getGate.promise);
      mockRedisDel.mockResolvedValue(1);
      const getPromise = mod.cacheGet<string>(getRaceKey, 60);
      await mod.cacheDelete(getRaceKey);
      getGate.resolve("stale-from-redis");
      await expect(getPromise).resolves.toBeNull();
      expect(globalThis.metricsMemoryCache?.has(getRaceKey)).toBe(false);

      // 4. cacheGet during an in-flight cacheDelete returns null without calling redis.get.
      const delGate = deferred<number>();
      mockRedisDel.mockImplementationOnce(() => delGate.promise);
      const pendingDelKey = "settings:u-redis-del";
      const delPromise = mod.cacheDelete(pendingDelKey);
      const callsBefore = mockRedisGet.mock.calls.length;
      await expect(mod.cacheGet(pendingDelKey, 60)).resolves.toBeNull();
      expect(mockRedisGet.mock.calls.length).toBe(callsBefore);
      delGate.resolve(1);
      await delPromise;

      // 5. Invalidation mid-redis.set skips memoryCache and cleans up via redis.del.
      const setGate = deferred<string>();
      const setRaceKey = "settings:u-redis-set";
      mockRedisSet.mockImplementationOnce(() => setGate.promise);
      mockRedisDel.mockResolvedValue(1);
      const setPromise = mod.cacheSet(setRaceKey, "stale-write", 60);
      await mod.cacheDelete(setRaceKey);
      const delsBefore = mockRedisDel.mock.calls.length;
      setGate.resolve("OK");
      await setPromise;
      expect(globalThis.metricsMemoryCache?.has(setRaceKey)).toBe(false);
      expect(mockRedisDel.mock.calls.length).toBe(delsBefore + 1);
      expect(mockRedisDel).toHaveBeenLastCalledWith(setRaceKey);
    });
  });
});
