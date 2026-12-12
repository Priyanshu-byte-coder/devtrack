import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
  nextAuthHandler: vi.fn(),
}));

vi.mock("next-auth", () => ({
  default: vi.fn(() => mocks.nextAuthHandler),
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

describe("POST /api/auth/[...nextauth] rate-limit IP trust", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("TRUSTED_PROXY", "netlify");
    mocks.nextAuthHandler.mockImplementation(async () =>
      NextResponse.json({ ok: true }, { status: 200 })
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("enforces the 10/min limit per trusted Netlify IP even when x-forwarded-for rotates", async () => {
    const { POST } = await import("@/app/api/auth/[...nextauth]/route");
    const ctx = {
      params: Promise.resolve({ nextauth: ["signin", "github"] }),
    };

    for (let i = 0; i < 10; i++) {
      const req = new NextRequest("http://localhost/api/auth/signin/github", {
        method: "POST",
        headers: {
          "x-nf-client-connection-ip": "198.51.100.42",
          "x-forwarded-for": `203.0.113.${i + 1}`,
        },
      });
      const res = await POST(req, ctx);
      expect(res.status).toBe(200);
    }

    // 11th request from the same trusted Netlify IP hits the 10/min rate limit
    // (this route responds with a 303 redirect to /auth/signin?error=RateLimitError).
    const blockedReq = new NextRequest(
      "http://localhost/api/auth/signin/github",
      {
        method: "POST",
        headers: {
          "x-nf-client-connection-ip": "198.51.100.42",
          "x-forwarded-for": "203.0.113.11",
        },
      }
    );
    const blockedRes = await POST(blockedReq, ctx);
    expect(blockedRes.status).toBe(303);
    expect(blockedRes.headers.get("location")).toContain(
      "/auth/signin?error=RateLimitError"
    );
    expect(mocks.nextAuthHandler).toHaveBeenCalledTimes(10);
  });
});
