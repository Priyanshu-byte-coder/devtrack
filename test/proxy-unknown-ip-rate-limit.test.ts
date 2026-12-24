import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next-auth/jwt", () => ({
  getToken: vi.fn().mockResolvedValue(null),
}));

describe("proxy rate limiting for unresolved 'unknown' IPs", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.clearAllMocks();
    vi.stubEnv("TRUSTED_PROXY", "none");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("shares the anonymous quota across metrics and contact", async () => {
    const { proxy } = await import("@/proxy");

    for (let i = 0; i <= 10; i++) {
      const path = i % 2 ? "/api/metrics/activity" : "/api/contact";
      const req = new NextRequest("http://localhost" + path, {
        headers: { "x-forwarded-for": "203.0.113." + i },
      });
      const res = await proxy(req);
      expect(res.status).toBe(i === 10 ? 429 : 200);
    }
  });
});
