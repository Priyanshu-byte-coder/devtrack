import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  redisGet: vi.fn(),
  redisSet: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@upstash/redis", () => ({
  Redis: vi.fn(function () {
    return {
      get: mocks.redisGet,
      set: mocks.redisSet,
    };
  }),
}));

import * as metricsCache from "@/lib/metrics-cache";
import { getFollowing } from "@/lib/github-following";

const SIX_HOURS_SECONDS = 6 * 60 * 60;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeUsers(count: number, prefix = "user"): Array<{ login: string }> {
  return Array.from({ length: count }, (_, idx) => ({
    login: `${prefix}-${idx + 1}`,
  }));
}

describe("getFollowing", () => {
  const originalPlaywright = process.env.PLAYWRIGHT_TEST;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.PLAYWRIGHT_TEST;
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.test";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
    mocks.redisGet.mockResolvedValue(null);
    mocks.redisSet.mockResolvedValue("OK");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalPlaywright === undefined) {
      delete process.env.PLAYWRIGHT_TEST;
    } else {
      process.env.PLAYWRIGHT_TEST = originalPlaywright;
    }
  });

  it("pages through /users/{login}/following at 100 per page and stops on a short page", async () => {
    mocks.githubRequest
      .mockResolvedValueOnce(jsonResponse(makeUsers(100, "p1")))
      .mockResolvedValueOnce(jsonResponse(makeUsers(2, "p2")));

    const result = await getFollowing("PagerUser", "ghp_secret");

    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
    expect(mocks.githubRequest).toHaveBeenNthCalledWith(
      1,
      "https://api.github.com/users/PagerUser/following?per_page=100&page=1",
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: "Bearer ghp_secret",
        },
        cache: "no-store",
      }
    );
    expect(mocks.githubRequest).toHaveBeenNthCalledWith(
      2,
      "https://api.github.com/users/PagerUser/following?per_page=100&page=2",
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: "Bearer ghp_secret",
        },
        cache: "no-store",
      }
    );
    expect(result.size).toBe(102);
    expect(result.has("p1-1")).toBe(true);
    expect(result.has("p2-2")).toBe(true);
  });

  it("stops fetching at the 10-page cap (1,000 accounts)", async () => {
    mocks.githubRequest.mockImplementation((url: string) => {
      const page = new URL(url).searchParams.get("page");
      return Promise.resolve(jsonResponse(makeUsers(100, `pg${page}`)));
    });

    const result = await getFollowing("CapUser");

    expect(mocks.githubRequest).toHaveBeenCalledTimes(10);
    expect(result.size).toBe(1000);
    expect(mocks.redisSet).toHaveBeenCalledWith(
      "github:following:v1:capuser",
      expect.any(Array),
      { ex: SIX_HOURS_SECONDS }
    );
  });

  it("caches in Redis under github:following:v1:<login> with a 6h TTL and returns the cached set on the next call", async () => {
    const cacheSetSpy = vi.spyOn(metricsCache, "cacheSet");
    mocks.githubRequest.mockResolvedValueOnce(
      jsonResponse([{ login: "alice" }, { login: "bob" }])
    );

    const first = await getFollowing("CacheWriter");
    expect(first).toEqual(new Set(["alice", "bob"]));
    expect(cacheSetSpy).toHaveBeenCalledWith(
      "github:following:v1:cachewriter",
      ["alice", "bob"],
      SIX_HOURS_SECONDS
    );
    expect(mocks.redisSet).toHaveBeenCalledWith(
      "github:following:v1:cachewriter",
      ["alice", "bob"],
      { ex: SIX_HOURS_SECONDS }
    );

    const second = await getFollowing("CacheWriter");
    expect(second).toEqual(new Set(["alice", "bob"]));
    expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
  });

  it("returns the cached set from Redis without calling GitHub when cold in memory", async () => {
    mocks.redisGet.mockResolvedValueOnce(["carol", "dave"]);

    const result = await getFollowing("RedisReader");

    expect(mocks.redisGet).toHaveBeenCalledWith(
      "github:following:v1:redisreader"
    );
    expect(mocks.githubRequest).not.toHaveBeenCalled();
    expect(result).toEqual(new Set(["carol", "dave"]));
  });

  it("does not cache when GitHub returns an error status or rejects", async () => {
    const cacheSetSpy = vi.spyOn(metricsCache, "cacheSet");

    mocks.githubRequest.mockResolvedValueOnce(
      jsonResponse({ message: "rate limit" }, 500)
    );
    const errStatusResult = await getFollowing("ErrorUser1");
    expect(errStatusResult.size).toBe(0);

    // Partial page 1 success followed by page 2 failure must not cache partial results.
    mocks.githubRequest
      .mockResolvedValueOnce(jsonResponse(makeUsers(100, "ok")))
      .mockResolvedValueOnce(jsonResponse({ message: "bad gateway" }, 502));
    const partialErrResult = await getFollowing("ErrorUser2");
    expect(partialErrResult.size).toBe(0);

    // Network failure / throw.
    mocks.githubRequest.mockRejectedValueOnce(new Error("network down"));
    const networkErrResult = await getFollowing("ErrorUser3");
    expect(networkErrResult.size).toBe(0);

    // Non-array response body.
    mocks.githubRequest.mockResolvedValueOnce(
      jsonResponse({ unexpected: true })
    );
    const nonArrayResult = await getFollowing("ErrorUser4");
    expect(nonArrayResult.size).toBe(0);

    expect(cacheSetSpy).not.toHaveBeenCalled();
    expect(mocks.redisSet).not.toHaveBeenCalled();
  });

  it("lower-cases viewer key and returned logins", async () => {
    mocks.githubRequest.mockResolvedValueOnce(
      jsonResponse([
        { login: "OctoCat" },
        { login: "DEV-Two" },
        { login: 123 },
        {},
      ])
    );

    const result = await getFollowing("MixedCaseViewer");

    expect(result).toEqual(new Set(["octocat", "dev-two"]));
    expect(mocks.redisGet).toHaveBeenCalledWith(
      "github:following:v1:mixedcaseviewer"
    );
    expect(mocks.redisSet).toHaveBeenCalledWith(
      "github:following:v1:mixedcaseviewer",
      ["octocat", "dev-two"],
      { ex: SIX_HOURS_SECONDS }
    );
  });
});
