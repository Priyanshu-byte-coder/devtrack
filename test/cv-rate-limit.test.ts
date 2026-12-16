import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkCvRateLimit,
  CV_RATE_LIMIT_WINDOW_SECONDS,
} from "@/lib/cv/cv-rate-limit";
import {
  getUpstashConfig,
  upstashRateLimitFixedWindow,
} from "@/lib/upstash-rest";

// Replace the Redis helpers with fakes, so no test touches the network.
vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: vi.fn(),
  upstashRateLimitFixedWindow: vi.fn(),
}));

describe("checkCvRateLimit", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("without Upstash (in-memory fallback)", () => {
    beforeEach(() => {
      vi.mocked(getUpstashConfig).mockReturnValue(null);
    });

    it("allows requests up to the limit, then returns the wait time", async () => {
      expect(await checkCvRateLimit("user-limit", 2)).toBeNull();
      expect(await checkCvRateLimit("user-limit", 2)).toBeNull();
      expect(await checkCvRateLimit("user-limit", 2)).toBe(
        CV_RATE_LIMIT_WINDOW_SECONDS
      );
      expect(upstashRateLimitFixedWindow).not.toHaveBeenCalled();
    });

    it("counts different keys separately", async () => {
      await checkCvRateLimit("user-a", 1);

      expect(await checkCvRateLimit("user-a", 1)).not.toBeNull();
      expect(await checkCvRateLimit("user-b", 1)).toBeNull();
    });

    it("allows the key again after the window ends", async () => {
      await checkCvRateLimit("user-reset", 1);
      expect(await checkCvRateLimit("user-reset", 1)).not.toBeNull();

      vi.advanceTimersByTime((CV_RATE_LIMIT_WINDOW_SECONDS + 1) * 1000);

      expect(await checkCvRateLimit("user-reset", 1)).toBeNull();
    });
  });

  describe("with Upstash configured", () => {
    beforeEach(() => {
      vi.mocked(getUpstashConfig).mockReturnValue({
        url: "https://example.upstash.io",
        token: "test-token",
      });
    });

    it("returns null when allowed and passes the window to Upstash", async () => {
      vi.mocked(upstashRateLimitFixedWindow).mockResolvedValue({
        allowed: true,
      } as Awaited<ReturnType<typeof upstashRateLimitFixedWindow>>);

      expect(await checkCvRateLimit("user-up", 5)).toBeNull();
      expect(upstashRateLimitFixedWindow).toHaveBeenCalledWith({
        key: "user-up",
        limit: 5,
        windowSeconds: CV_RATE_LIMIT_WINDOW_SECONDS,
      });
    });

    it("returns retryAfter when denied", async () => {
      vi.mocked(upstashRateLimitFixedWindow).mockResolvedValue({
        allowed: false,
        retryAfter: 120,
      } as Awaited<ReturnType<typeof upstashRateLimitFixedWindow>>);

      expect(await checkCvRateLimit("user-up", 5)).toBe(120);
    });

    it("falls back to the full window when retryAfter is missing", async () => {
      vi.mocked(upstashRateLimitFixedWindow).mockResolvedValue({
        allowed: false,
      } as Awaited<ReturnType<typeof upstashRateLimitFixedWindow>>);

      expect(await checkCvRateLimit("user-up", 5)).toBe(
        CV_RATE_LIMIT_WINDOW_SECONDS
      );
    });
  });
});
