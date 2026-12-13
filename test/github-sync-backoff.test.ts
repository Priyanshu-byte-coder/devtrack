// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import {
  GitHubSyncError,
  classifyGitHubGraphQLErrors,
  classifyGitHubHttpError,
  computeBackoffDelayMs,
  computeRetryDelayMs,
  executeWithRateLimitBackoff,
  parseRateLimitHeaders,
  parseRetryAfterHeader,
  sanitizeSyncErrorMessage,
} from "@/lib/github-sync-backoff";

describe("github-sync-backoff", () => {
  it("parses rate-limit headers including numeric and HTTP-date Retry-After", () => {
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const futureDate = new Date(nowMs + 45_000).toUTCString();

    const numericHeaders = new Headers({
      "x-ratelimit-remaining": "42",
      "x-ratelimit-reset": String(Math.floor(nowMs / 1000) + 120),
      "retry-after": "15",
    });

    const parsedNumeric = parseRateLimitHeaders(numericHeaders, nowMs);
    expect(parsedNumeric.remaining).toBe(42);
    expect(parsedNumeric.retryAfterSeconds).toBe(15);
    expect(parsedNumeric.resetAt?.toISOString()).toBe(
      new Date(nowMs + 120_000).toISOString()
    );

    expect(parseRetryAfterHeader(futureDate, nowMs)).toBe(45);
    expect(parseRetryAfterHeader("invalid-date", nowMs)).toBeNull();
  });

  it("computes deterministic exponential backoff within jitter bounds", () => {
    const min = computeBackoffDelayMs(2, 1000, 10_000, () => 0, 0.5);
    const mid = computeBackoffDelayMs(2, 1000, 10_000, () => 0.5, 0.5);
    const max = computeBackoffDelayMs(2, 1000, 10_000, () => 0.9999, 0.5);
    const capped = computeBackoffDelayMs(8, 1000, 5_000, () => 0.9999, 0.5);

    expect(min).toBe(2000);
    expect(mid).toBe(3000);
    expect(max).toBe(3999);
    expect(capped).toBeGreaterThanOrEqual(2500);
    expect(capped).toBeLessThanOrEqual(5000);
  });

  it("distinguishes primary rate limits, secondary limits, auth errors, and permanent errors", () => {
    const auth = classifyGitHubHttpError(new Response(null, { status: 401 }));
    expect(auth.category).toBe("auth_error");
    expect(auth.retryable).toBe(false);

    const primary = classifyGitHubHttpError(
      new Response(null, {
        status: 403,
        headers: {
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": "2000000000",
        },
      })
    );
    expect(primary.category).toBe("primary_rate_limit");
    expect(primary.retryable).toBe(true);

    const secondary = classifyGitHubHttpError(
      new Response("You have exceeded a secondary rate limit", {
        status: 403,
        headers: { "x-ratelimit-remaining": "4900" },
      }),
      "You have exceeded a secondary rate limit"
    );
    expect(secondary.category).toBe("secondary_rate_limit");
    expect(secondary.retryable).toBe(true);

    const forbidden = classifyGitHubHttpError(
      new Response(null, {
        status: 403,
        headers: { "x-ratelimit-remaining": "4900" },
      })
    );
    expect(forbidden.category).toBe("permanent_error");
    expect(forbidden.retryable).toBe(false);

    const notFound = classifyGitHubHttpError(
      new Response(null, { status: 404 })
    );
    expect(notFound.category).toBe("permanent_error");
    expect(notFound.retryable).toBe(false);

    const badGateway = classifyGitHubHttpError(
      new Response(null, { status: 502 })
    );
    expect(badGateway.category).toBe("transient_error");
    expect(badGateway.retryable).toBe(true);

    const gqlRateLimited = classifyGitHubGraphQLErrors(
      [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }],
      new Headers({ "x-ratelimit-remaining": "0" })
    );
    expect(gqlRateLimited.category).toBe("primary_rate_limit");
    expect(gqlRateLimited.retryable).toBe(true);
  });

  it("honors Retry-After and stops when wait exceeds maxInlineWaitMs", async () => {
    const clock = { now: () => 1_700_000_000_000 };
    const sleep = vi.fn(async () => {});

    await expect(
      executeWithRateLimitBackoff(
        async () => ({
          response: new Response("rate limited", {
            status: 429,
            headers: {
              "retry-after": "300",
              "x-ratelimit-remaining": "0",
            },
          }),
          parseSuccess: async () => ({ value: "ok" }),
        }),
        {
          clock,
          sleep,
          random: () => 0,
          maxRetries: 3,
          maxInlineWaitMs: 5_000,
        }
      )
    ).rejects.toMatchObject({
      name: "GitHubSyncError",
      category: "primary_rate_limit",
      retryable: true,
    });

    expect(sleep).not.toHaveBeenCalled();
  });

  it("retries transient/rate-limit responses up to maxRetries then stops", async () => {
    const sleep = vi.fn(async () => {});
    let calls = 0;

    const result = await executeWithRateLimitBackoff(
      async () => {
        calls++;
        const response =
          calls === 1
            ? new Response("upstream error", { status: 503 })
            : new Response(JSON.stringify({ ok: true }), {
                status: 200,
                headers: { "x-ratelimit-remaining": "4999" },
              });
        return {
          response,
          parseSuccess: async (res) => ({ value: await res.json() }),
        };
      },
      {
        baseDelayMs: 100,
        maxDelayMs: 1000,
        maxRetries: 2,
        sleep,
        random: () => 0.5,
      }
    );

    expect(calls).toBe(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(75);
    expect(result.value).toEqual({ ok: true });
    expect(result.rateLimit.remaining).toBe(4999);
  });

  it("does not retry permanent errors or auth errors", async () => {
    const sleep = vi.fn(async () => {});
    let calls = 0;

    await expect(
      executeWithRateLimitBackoff(
        async () => {
          calls++;
          return {
            response: new Response("unauthorized", { status: 401 }),
            parseSuccess: async () => ({ value: null }),
          };
        },
        { sleep, maxRetries: 3 }
      )
    ).rejects.toBeInstanceOf(GitHubSyncError);

    expect(calls).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("retries network errors with bounded backoff and gives up after maxRetries", async () => {
    const sleep = vi.fn(async () => {});
    let calls = 0;

    await expect(
      executeWithRateLimitBackoff(
        async () => {
          calls++;
          throw new Error("ECONNRESET");
        },
        {
          baseDelayMs: 100,
          maxDelayMs: 1000,
          maxRetries: 2,
          sleep,
          random: () => 0,
        }
      )
    ).rejects.toMatchObject({
      category: "network_error",
      code: "NETWORK_ERROR",
    });

    expect(calls).toBe(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenNthCalledWith(1, 50);
    expect(sleep).toHaveBeenNthCalledWith(2, 100);
  });

  it("computes retry delay using X-RateLimit-Reset when Retry-After is absent", () => {
    const nowMs = 1_700_000_000_000;
    const classification = classifyGitHubHttpError(
      new Response(null, {
        status: 403,
        headers: {
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": String(Math.floor(nowMs / 1000) + 4),
        },
      }),
      "",
      nowMs
    );

    const delay = computeRetryDelayMs(classification, 0, {
      baseDelayMs: 500,
      maxDelayMs: 10_000,
      minJitterRatio: 0.5,
      nowMs,
      random: () => 0.5,
    });

    expect(delay).toBeGreaterThanOrEqual(4000);
    expect(delay).toBeLessThanOrEqual(4500);
  });

  it("sanitizes secrets and tokens from error messages", () => {
    const raw = new Error(
      "Request failed with Bearer ghp_secret123456 and https://user:pass@api.github.com"
    );
    const cleaned = sanitizeSyncErrorMessage(raw);
    expect(cleaned).not.toContain("ghp_secret123456");
    expect(cleaned).not.toContain("pass@");
    expect(cleaned).toContain("[REDACTED]");
  });

  it("classifies GitHubRateLimitError explicitly instead of NETWORK_ERROR and avoids retrying long cooldowns", async () => {
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const resetAt = new Date(nowMs + 120_000);
    const sleep = vi.fn(async () => {});
    const performAttempt = vi.fn(async () => {
      throw new GitHubRateLimitError(resetAt, 60);
    });

    await expect(
      executeWithRateLimitBackoff(performAttempt, {
        maxRetries: 4,
        maxInlineWaitMs: 5_000,
        clock: { now: () => nowMs },
        random: () => 0.5,
        sleep,
      })
    ).rejects.toMatchObject({
      name: "GitHubSyncError",
      category: "primary_rate_limit",
      code: "GITHUB_RATE_LIMITED",
      statusCode: 429,
      retryable: true,
      rateLimit: {
        remaining: 0,
        resetAtEpoch: Math.ceil(resetAt.getTime() / 1000),
        retryAfterSeconds: 60,
      },
    });

    // Must stop on the first cooldown error instead of sleeping/retrying repeatedly.
    expect(performAttempt).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("classifies secondary GitHubRateLimitError without resetAtEpoch and stops when Retry-After exceeds maxInlineWaitMs", async () => {
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const sleep = vi.fn(async () => {});
    const performAttempt = vi.fn(async () => {
      throw new GitHubRateLimitError(
        {
          code: "GITHUB_RATE_LIMITED",
          message: "Secondary rate limit cooldown active",
          resetAt: null,
          resetAtEpoch: null,
        },
        30
      );
    });

    await expect(
      executeWithRateLimitBackoff(performAttempt, {
        maxRetries: 3,
        maxInlineWaitMs: 5_000,
        clock: { now: () => nowMs },
        random: () => 0.5,
        sleep,
      })
    ).rejects.toMatchObject({
      category: "secondary_rate_limit",
      code: "GITHUB_RATE_LIMITED",
      statusCode: 429,
      rateLimit: {
        resetAtEpoch: null,
        retryAfterSeconds: 30,
      },
    });

    expect(performAttempt).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});
