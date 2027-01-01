import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { proxy as middleware, config } from "../src/proxy";
import {
  checkAuthRateLimit,
  isAuthSensitivePath,
} from "../src/lib/auth-rate-limit";

vi.mock("next-auth/jwt", () => ({
  getToken: vi.fn().mockResolvedValue(null),
}));

vi.mock("../src/lib/auth-rate-limit", () => ({
  checkAuthRateLimit: vi.fn(),
  isAuthSensitivePath: vi.fn(),
  AUTH_LIMIT: 60,
  AUTH_SENSITIVE_PREFIXES: ["/api/auth/signin"],
}));

/**
 * The middleware raises its own auth limit under NODE_ENV=test so unrelated
 * suites are not throttled by it, and reports that effective limit in the
 * X-RateLimit-Limit header. Assert against it rather than the production 5.
 */
const EFFECTIVE_AUTH_LIMIT = "1000";

describe("Middleware - Auth Rate Limiting Redirection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should redirect to /auth/signin?error=RateLimit for text/html requests when auth rate limit is hit", async () => {
    vi.mocked(isAuthSensitivePath).mockReturnValue(true);
    vi.mocked(checkAuthRateLimit).mockReturnValue({
      allowed: false,
      remaining: 0,
      reset: 1234567890,
    });

    const req = new NextRequest("http://localhost/api/auth/signin/github", {
      headers: {
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9",
        "x-forwarded-for": "1.2.3.4",
      },
      method: "POST",
    });

    const res = await middleware(req);

    expect(res).toBeDefined();
    // Redirect status code is 307
    expect(res?.status).toBe(307);
    // Redirect location points to the signin page with error=RateLimit
    expect(res?.headers.get("Location")).toContain(
      "/auth/signin?error=RateLimit"
    );
    // Rate limit headers are present
    expect(res?.headers.get("X-RateLimit-Limit")).toBe(EFFECTIVE_AUTH_LIMIT);
    expect(res?.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(res?.headers.get("X-RateLimit-Reset")).toBe("1234567890");
  });

  it("should return JSON error response for non-html requests when auth rate limit is hit", async () => {
    vi.mocked(isAuthSensitivePath).mockReturnValue(true);
    vi.mocked(checkAuthRateLimit).mockReturnValue({
      allowed: false,
      remaining: 0,
      reset: 1234567890,
    });

    const req = new NextRequest("http://localhost/api/auth/signin/github", {
      headers: {
        accept: "application/json",
        "x-forwarded-for": "1.2.3.4",
      },
      method: "POST",
    });

    const res = await middleware(req);

    expect(res).toBeDefined();
    // HTTP status code 429 Too Many Requests
    expect(res?.status).toBe(429);
    // Body contains the rate limit error message
    const body = await res?.json();
    expect(body).toEqual({
      error: "Too many authentication attempts. Please try again later.",
    });
    // Rate limit headers are present
    expect(res?.headers.get("X-RateLimit-Limit")).toBe(EFFECTIVE_AUTH_LIMIT);
    expect(res?.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(res?.headers.get("X-RateLimit-Reset")).toBe("1234567890");
  });

  it("should allow request to proceed (NextResponse.next) if rate limit is not hit", async () => {
    vi.mocked(isAuthSensitivePath).mockReturnValue(true);
    vi.mocked(checkAuthRateLimit).mockReturnValue({
      allowed: true,
      remaining: 4,
      reset: 1234567890,
    });

    const req = new NextRequest("http://localhost/api/auth/signin/github", {
      headers: {
        accept: "text/html",
        "x-forwarded-for": "1.2.3.4",
      },
      method: "POST",
    });

    const res = await middleware(req);

    expect(res).toBeDefined();
    // Headers or body should indicate it didn't block (status 200 or custom Next.js header/status)
    expect(res?.status).toBe(200);
    expect(res?.headers.get("Location")).toBeNull();
  });
});

describe("Middleware - where signed-out visitors go", () => {
  const visit = async (path: string, headers: Record<string, string> = {}) => {
    const res = await middleware(
      new NextRequest(`http://localhost${path}`, { headers })
    );
    return res.headers.get("Location");
  };

  beforeEach(() => {
    vi.mocked(isAuthSensitivePath).mockReturnValue(false);
  });

  it.each([
    ["/dashboard", "%2Fdashboard"],
    [
      "/dashboard/pull-requests?state=open&page=2",
      "%2Fdashboard%2Fpull-requests%3Fstate%3Dopen%26page%3D2",
    ],
  ])("keeps %s through sign-in", async (path, back) => {
    expect(await visit(path)).toBe(
      `http://localhost/auth/signin?callbackUrl=${back}`
    );
  });

  it("still sends /admin home", async () => {
    expect(await visit("/admin?tab=users")).toBe("http://localhost/");
  });

  it.each([
    ["http://localhost/claim?login=ann", "%2Fclaim%3Flogin%3Dann"],
    ["https://evil.example/", "%2Fdashboard"],
  ])(
    "takes the way back from NextAuth's cookie when limited: %s",
    async (cookie, back) => {
      vi.stubEnv("NEXTAUTH_URL", "http://localhost");
      vi.mocked(isAuthSensitivePath).mockReturnValue(true);
      vi.mocked(checkAuthRateLimit).mockReturnValue({
        allowed: false,
        remaining: 0,
        reset: 1234567890,
      });
      expect(
        await visit("/api/auth/callback/github?code=x&state=y", {
          accept: "text/html",
          cookie: `next-auth.callback-url=${encodeURIComponent(cookie)}`,
        })
      ).toBe(
        `http://localhost/auth/signin?error=RateLimit&callbackUrl=${back}`
      );
      vi.unstubAllEnvs();
    }
  );
});

describe("Middleware matcher", () => {
  const matcher = new RegExp(`^${config.matcher[0]}`);

  it("still runs on pages and write endpoints", () => {
    expect(matcher.test("/dashboard")).toBe(true);
    expect(matcher.test("/api/milestones")).toBe(true);
  });

  it("skips public endpoints that set their own cache headers", () => {
    expect(matcher.test("/api/users/octocat/open-source")).toBe(false);
    expect(matcher.test("/api/public/octocat")).toBe(false);
    expect(matcher.test("/api/score-preview")).toBe(false);
    expect(matcher.test("/api/badge/commits/octocat")).toBe(false);
  });
});
