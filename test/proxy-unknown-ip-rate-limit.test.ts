import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next-auth/jwt", () => ({
  getToken: vi.fn().mockResolvedValue(null),
}));

// Test environment raises proxy ANONYMOUS_LIMIT from 10 to 1000 (see src/proxy.ts);
// sending 1005 requests guarantees the threshold would be exceeded without the "unknown" skip.
const REQUESTS_ABOVE_TEST_ANON_LIMIT = 1005;

describe("proxy rate limiting for unresolved 'unknown' IPs", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("TRUSTED_PROXY", "none");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("does not throttle requests when IP resolves to 'unknown'", async () => {
    const { proxy } = await import("@/proxy");

    for (let i = 0; i < REQUESTS_ABOVE_TEST_ANON_LIMIT; i++) {
      const req = new NextRequest("http://localhost/api/metrics/activity", {
        headers: {
          "x-forwarded-for": "203.0.113.99",
          "x-real-ip": "203.0.113.99",
        },
      });
      const res = await proxy(req);
      expect(res.status).not.toBe(429);
    }
  });
});
