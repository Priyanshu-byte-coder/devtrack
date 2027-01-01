import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  checkContactRateLimit,
  getContactClientIp,
} from "../src/lib/contact-rate-limit";
import { NextRequest } from "next/server";

describe("contact-rate-limit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("checkContactRateLimit", () => {
    it("allows 3 submissions per IP per hour, then refills", async () => {
      for (let i = 0; i < 3; i++) {
        expect((await checkContactRateLimit("1.2.3.4")).allowed).toBe(true);
      }
      const blocked = await checkContactRateLimit("1.2.3.4");
      expect(blocked).toEqual({ allowed: false, retryAfter: 3600 });
      expect((await checkContactRateLimit("5.6.7.8")).allowed).toBe(true);

      vi.advanceTimersByTime(60 * 60 * 1000 + 1000);
      expect((await checkContactRateLimit("1.2.3.4")).allowed).toBe(true);
    });

    it("does not lock out 'unknown' clients when TRUSTED_PROXY=none", async () => {
      for (let i = 0; i < 10; i++) {
        const res = await checkContactRateLimit("unknown");
        expect(res.allowed).toBe(true);
      }
    });
  });

  describe("getContactClientIp", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("ignores forged forwarding headers when TRUSTED_PROXY is not configured", () => {
      vi.stubEnv("TRUSTED_PROXY", "none");
      const req = {
        headers: new Headers({
          "x-forwarded-for": "192.168.1.1, 10.0.0.1",
          "x-real-ip": "10.0.0.2",
        }),
      } as unknown as NextRequest;

      expect(getContactClientIp(req)).toBe("unknown");
    });

    it("verify x-forwarded-for header parsing when trusted proxy is Vercel", () => {
      vi.stubEnv("TRUSTED_PROXY", "vercel");
      const req = {
        headers: new Headers({
          "x-forwarded-for": "192.168.1.1, 10.0.0.1",
        }),
      } as unknown as NextRequest;

      expect(getContactClientIp(req)).toBe("192.168.1.1");
    });

    it("verify x-real-ip header handling when trusted proxy is Vercel", () => {
      vi.stubEnv("TRUSTED_PROXY", "vercel");
      const req = {
        headers: new Headers({
          "x-real-ip": "10.0.0.2",
        }),
      } as unknown as NextRequest;

      expect(getContactClientIp(req)).toBe("10.0.0.2");
    });

    it("verify fallback to 'unknown' when no IP available", () => {
      const req = {
        headers: new Headers(),
      } as unknown as NextRequest;

      expect(getContactClientIp(req)).toBe("unknown");
    });

    it("verify req.ip is used if present", () => {
      const req = {
        ip: "172.16.0.1",
        headers: new Headers(),
      } as unknown as NextRequest;

      expect(getContactClientIp(req)).toBe("172.16.0.1");
    });
  });
});
