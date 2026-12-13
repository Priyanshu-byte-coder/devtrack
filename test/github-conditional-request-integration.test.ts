// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";

vi.unmock("@/lib/github-request");

const cache = vi.hoisted(() => new Map<string, unknown>());

vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: vi.fn(async (key: string) => cache.get(key) ?? null),
  cacheGetMany: vi.fn(async (keys: string[]) =>
    keys.map((key) => cache.get(key) ?? null)
  ),
  cacheSet: vi.fn(async (key: string, value: unknown) => {
    cache.set(key, value);
  }),
}));

import { githubRequest, resetGitHubRequestState } from "@/lib/github-request";
import { conditionalGitHubGet } from "@/lib/github-conditional-fetch";
import {
  executeWithRateLimitBackoff,
  GitHubSyncError,
} from "@/lib/github-sync-backoff";

describe("github-conditional-fetch + real githubRequest integration", () => {
  beforeEach(() => {
    cache.clear();
    resetGitHubRequestState();
    vi.stubGlobal("crypto", webcrypto);
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("preserves genuine 304 Not Modified responses through githubRequest even when a cached 200 entry exists", async () => {
    const fetchMock = vi.mocked(fetch);

    // 1. Prime githubRequest's cache via a regular non-conditional GET.
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify([{ name: "repo-a" }]), {
        status: 200,
        headers: {
          etag: '"v1"',
          "last-modified": "Thu, 10 Dec 2026 00:00:00 GMT",
          "x-ratelimit-remaining": "4999",
        },
      })
    );
    const warmRes = await githubRequest("https://api.github.com/user/repos", {
      headers: { Authorization: "Bearer tok_int" },
    });
    expect(warmRes.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 2. Now issue a conditional GET via conditionalGitHubGet using real githubRequest.
    // Must send If-None-Match (bypassing warm cache) and return 304 notModified=true instead of rewriting 304->200.
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 304,
        headers: {
          etag: '"v1"',
          "x-ratelimit-remaining": "4998",
        },
      })
    );

    const conditionalResult = await conditionalGitHubGet({
      url: "https://api.github.com/user/repos",
      token: "tok_int",
      etag: '"v1"',
      lastModified: "Thu, 10 Dec 2026 00:00:00 GMT",
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, secondInit] = fetchMock.mock.calls[1];
    const sentHeaders = new Headers(secondInit?.headers);
    expect(sentHeaders.get("if-none-match")).toBe('"v1"');

    expect(conditionalResult.notModified).toBe(true);
    expect(conditionalResult.status).toBe(304);
    expect(conditionalResult.data).toBeNull();
    expect(conditionalResult.etag).toBe('"v1"');
    expect(conditionalResult.rateLimit.remaining).toBe(4998);
  });

  it("classifies githubRequest 429 cooldown errors as primary_rate_limit and does not loop on active cooldown", async () => {
    const nowMs = Date.now();
    const resetEpoch = Math.floor(nowMs / 1000) + 120;
    const fetchMock = vi.mocked(fetch);

    // Trigger 429 inside githubRequest so both GitHubRateLimitError and token cooldown are activated.
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
        status: 429,
        headers: {
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": String(resetEpoch),
          "retry-after": "120",
        },
      })
    );

    const sleep = vi.fn(async () => {});

    let firstError: unknown = null;
    try {
      await executeWithRateLimitBackoff(
        async () => ({
          response: await githubRequest("https://api.github.com/graphql", {
            method: "POST",
            headers: {
              Authorization: "Bearer tok_cooldown",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ query: "{ viewer { login } }" }),
          }),
          parseSuccess: async (res) => ({ value: await res.json() }),
        }),
        {
          maxRetries: 3,
          maxInlineWaitMs: 5_000,
          clock: { now: () => nowMs },
          sleep,
        }
      );
    } catch (err) {
      firstError = err;
    }

    expect(firstError).toBeInstanceOf(GitHubSyncError);
    const firstSyncErr = firstError as GitHubSyncError;
    expect(firstSyncErr.category).toBe("primary_rate_limit");
    expect(firstSyncErr.code).toBe("GITHUB_RATE_LIMITED");
    expect(firstSyncErr.rateLimit.resetAtEpoch).toBeGreaterThanOrEqual(
      resetEpoch
    );
    expect(firstSyncErr.rateLimit.resetAtEpoch).toBeLessThanOrEqual(
      resetEpoch + 2
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();

    // A second GraphQL request with the same token hits githubRequest's in-process cooldown without calling fetch again.
    let secondError: unknown = null;
    try {
      await executeWithRateLimitBackoff(
        async () => ({
          response: await githubRequest("https://api.github.com/graphql", {
            method: "POST",
            headers: {
              Authorization: "Bearer tok_cooldown",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ query: "{ viewer { id } }" }),
          }),
          parseSuccess: async (res) => ({ value: await res.json() }),
        }),
        {
          maxRetries: 3,
          maxInlineWaitMs: 5_000,
          clock: { now: () => nowMs },
          sleep,
        }
      );
    } catch (err) {
      secondError = err;
    }

    expect(secondError).toBeInstanceOf(GitHubSyncError);
    expect((secondError as GitHubSyncError).category).toBe(
      "primary_rate_limit"
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});
