import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/badge/streak-shield/route";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import type { ActiveDates } from "@/lib/streak-data";

const mocks = vi.hoisted(() => ({
  checkBadgeRateLimit: vi.fn(),
  getBadgeClientIp: vi.fn(),
  isPublicBadgeWidgetEnabled: vi.fn(),
  fetchPublicContributionDays: vi.fn(),
  calculateStreakFromDates: vi.fn(),
  logError: vi.fn(),
  supabaseFrom: vi.fn(),
  getCachedData: vi.fn(),
  redisStore: new Map<string, unknown>(),
}));

vi.mock("@/lib/redis-cache-helper", () => ({
  getCachedData: mocks.getCachedData,
  setCachedData: vi.fn(async (key: string, value: unknown) => {
    mocks.redisStore.set(key, value);
  }),
}));

vi.mock("@/lib/badge-rate-limit", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/badge-rate-limit")>();
  return {
    ...actual,
    checkBadgeRateLimit: mocks.checkBadgeRateLimit,
    getBadgeClientIp: mocks.getBadgeClientIp,
  };
});

vi.mock("@/lib/badge-validation", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/badge-validation")>();
  return {
    ...actual,
    isPublicBadgeWidgetEnabled: mocks.isPublicBadgeWidgetEnabled,
  };
});

vi.mock("@/lib/contribution-days", () => ({
  fetchPublicContributionDays: mocks.fetchPublicContributionDays,
}));

vi.mock("@/lib/streak", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/streak")>();
  return {
    ...actual,
    calculateStreakFromDates: mocks.calculateStreakFromDates,
  };
});

vi.mock("@/lib/error-handler", () => ({
  logError: mocks.logError,
}));

vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: {
    from: mocks.supabaseFrom,
  },
}));

function createRequest(
  urlOrPath: string,
  headers: Record<string, string> = {}
): NextRequest {
  const url = urlOrPath.startsWith("http")
    ? urlOrPath
    : `https://devtrack.live${urlOrPath}`;
  return new NextRequest(url, { headers });
}

interface SupabaseSetupOptions {
  user?: { id: string; timezone: string | null; github_id: string } | null;
  userError?: { message: string } | null;
  freezes?: { freeze_date: string }[] | null;
  freezesError?: { message: string } | null;
}

function setupSupabase({
  user = { id: "user-uuid-1", timezone: "UTC", github_id: "12345" },
  userError = null,
  freezes = [],
  freezesError = null,
}: SupabaseSetupOptions = {}) {
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "users") {
      return {
        select: vi.fn().mockReturnValue({
          ilike: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: user,
              error: userError,
            }),
          }),
          // Not on the leaderboard: the badge counts public days.
          eq: () => ({
            eq: () => ({
              eq: () => ({ limit: async () => ({ data: [], error: null }) }),
            }),
          }),
        }),
      };
    }
    if (table === "streak_freezes") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({
            data: freezes,
            error: freezesError,
          }),
        }),
      };
    }
    return {};
  });
}

function createMockActiveDates(
  dates: string[] = ["2026-11-25", "2026-11-26", "2026-11-27"],
  complete = true
): ActiveDates {
  return Object.assign(new Set(dates), {
    complete,
    partialReason: complete ? undefined : "no server token",
  });
}

describe("GET /api/badge/streak-shield route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.redisStore.clear();

    // Default rate limit: allowed
    mocks.checkBadgeRateLimit.mockReturnValue({
      allowed: true,
      remaining: 19,
      reset: 1700000060,
    });
    mocks.getBadgeClientIp.mockReturnValue("127.0.0.1");

    // Default visibility: public with streak widget enabled
    mocks.isPublicBadgeWidgetEnabled.mockResolvedValue(true);

    mocks.getCachedData.mockImplementation(
      async (key: string) => mocks.redisStore.get(key) ?? null
    );

    // Default Supabase: user found, no freezes
    setupSupabase();

    // Default contribution days
    mocks.fetchPublicContributionDays.mockResolvedValue(
      createMockActiveDates()
    );

    // Default streak calculation
    mocks.calculateStreakFromDates.mockReturnValue({
      current: 7,
      longest: 21,
      lastCommitDate: "2026-11-27",
      totalActiveDays: 30,
      freezeDates: [],
    });
  });

  describe("Public access", () => {
    it("responds successfully without any auth session or headers", async () => {
      const req = createRequest("/api/badge/streak-shield?user=octocat");
      const res = await GET(req);

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("image/svg+xml");
      const body = await res.text();
      expect(body).toContain("<svg");
      expect(body).toContain("7-day streak");
    });
  });

  describe("Rate limiting", () => {
    it("shows an uncached image, not an error, when checkBadgeRateLimit returns allowed: false", async () => {
      mocks.checkBadgeRateLimit.mockReturnValue({
        allowed: false,
        remaining: 0,
        reset: 1700000060,
      });

      const req = createRequest("/api/badge/streak-shield?user=octocat");
      const res = await GET(req);

      // GitHub's image proxy drops anything but a 200.
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("image/svg+xml");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
      expect(res.headers.get("X-RateLimit-Limit")).toBe("20");
      expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
      expect(res.headers.get("X-RateLimit-Reset")).toBe("1700000060");

      const body = await res.text();
      expect(body).toContain("too many requests");
    });

    it("extracts client IP using getBadgeClientIp", async () => {
      mocks.getBadgeClientIp.mockImplementation(
        (request: NextRequest) =>
          request.headers.get("x-vercel-forwarded-for") || "unknown"
      );

      const req = createRequest("/api/badge/streak-shield?user=octocat", {
        "x-vercel-forwarded-for": "203.0.113.195",
      });
      await GET(req);

      expect(mocks.getBadgeClientIp).toHaveBeenCalledWith(req);
      expect(mocks.checkBadgeRateLimit).toHaveBeenCalledWith("203.0.113.195");
    });
  });

  describe("Input validation", () => {
    it("returns 400 SVG error when user parameter is missing", async () => {
      const req = createRequest("/api/badge/streak-shield");
      const res = await GET(req);

      expect(res.status).toBe(400);
      expect(res.headers.get("Content-Type")).toContain("image/svg+xml");
      const body = await res.text();
      expect(body).toContain("invalid user");
    });

    it("returns 400 SVG error when user parameter is empty", async () => {
      const req = createRequest("/api/badge/streak-shield?user=");
      const res = await GET(req);

      expect(res.status).toBe(400);
      expect(res.headers.get("Content-Type")).toContain("image/svg+xml");
      const body = await res.text();
      expect(body).toContain("invalid user");
    });

    it("returns 400 SVG error when user parameter is whitespace only", async () => {
      const req = createRequest("/api/badge/streak-shield?user=%20%20");
      const res = await GET(req);

      expect(res.status).toBe(400);
      const body = await res.text();
      expect(body).toContain("invalid user");
    });

    it("returns 400 SVG error for username starting with a hyphen", async () => {
      const req = createRequest("/api/badge/streak-shield?user=-octocat");
      const res = await GET(req);

      expect(res.status).toBe(400);
      const body = await res.text();
      expect(body).toContain("invalid user");
    });

    it("returns 400 SVG error for username ending with a hyphen", async () => {
      const req = createRequest("/api/badge/streak-shield?user=octocat-");
      const res = await GET(req);

      expect(res.status).toBe(400);
      const body = await res.text();
      expect(body).toContain("invalid user");
    });

    it("returns 400 SVG error for username with special characters or slashes", async () => {
      const req = createRequest("/api/badge/streak-shield?user=octo/cat");
      const res = await GET(req);

      expect(res.status).toBe(400);
      const body = await res.text();
      expect(body).toContain("invalid user");
    });

    it("returns 400 SVG error for username longer than 39 characters", async () => {
      const longUser = "a".repeat(40);
      const req = createRequest(`/api/badge/streak-shield?user=${longUser}`);
      const res = await GET(req);

      expect(res.status).toBe(400);
      const body = await res.text();
      expect(body).toContain("invalid user");
    });

    it("normalizes and accepts valid username with leading or trailing whitespace", async () => {
      const req = createRequest("/api/badge/streak-shield?user=%20octocat%20");
      const res = await GET(req);

      expect(res.status).toBe(200);
      expect(mocks.isPublicBadgeWidgetEnabled).toHaveBeenCalledWith(
        "octocat",
        "streak"
      );
    });
  });

  describe("DevTrack profile visibility and widget gating", () => {
    it("returns 404 without querying streak_freezes, GitHub, or last-good cache when profile is private or hidden", async () => {
      mocks.redisStore.set(
        "badge:last-good:v1:streak:unregistered-user",
        "<svg>7-day streak</svg>"
      );
      mocks.isPublicBadgeWidgetEnabled.mockResolvedValue(false);

      const req = createRequest(
        "/api/badge/streak-shield?user=unregistered-user"
      );
      const res = await GET(req);

      expect(res.status).toBe(404);
      expect(res.headers.get("Content-Type")).toContain("image/svg+xml");
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      const body = await res.text();
      expect(body).toContain("user not found");
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
      expect(mocks.fetchPublicContributionDays).not.toHaveBeenCalled();
      expect(mocks.getCachedData).not.toHaveBeenCalled();
    });

    it("fails closed with 500 error badge when visibility lookup throws", async () => {
      mocks.redisStore.set(
        "badge:last-good:v1:streak:octocat",
        "<svg>7-day streak</svg>"
      );
      mocks.isPublicBadgeWidgetEnabled.mockRejectedValue(
        new Error("Badge visibility lookup failed: connection timeout")
      );

      const res = await GET(
        createRequest("/api/badge/streak-shield?user=octocat")
      );

      expect(res.status).toBe(500);
      expect(res.headers.get("Content-Type")).toContain("image/svg+xml");
      expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");
      expect(await res.text()).toContain("unavailable");
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
      expect(mocks.fetchPublicContributionDays).not.toHaveBeenCalled();
      expect(mocks.getCachedData).not.toHaveBeenCalled();
      expect(mocks.logError).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Badge visibility lookup failed: connection timeout",
        }),
        expect.objectContaining({
          endpoint: "/api/badge/streak-shield",
          operation: "generate_badge",
          additionalContext: { username: "octocat" },
        })
      );
    });

    it("does not serve the last good badge on rate limit when profile is private or hidden", async () => {
      mocks.redisStore.set(
        "badge:last-good:v1:streak:octocat",
        "<svg>7-day streak</svg>"
      );
      mocks.isPublicBadgeWidgetEnabled.mockResolvedValue(false);
      mocks.fetchPublicContributionDays.mockRejectedValue(
        new GitHubRateLimitError(
          {
            code: "GITHUB_RATE_LIMITED",
            message: "rate limited",
            resetAt: null,
            resetAtEpoch: null,
          },
          45
        )
      );

      const res = await GET(
        createRequest("/api/badge/streak-shield?user=octocat")
      );

      expect(res.status).toBe(404);
      expect(await res.text()).toContain("user not found");
      expect(mocks.getCachedData).not.toHaveBeenCalled();
    });
  });

  describe("Database errors (Supabase resilience)", () => {
    it("returns 500 SVG error and logs when user query returns an error", async () => {
      setupSupabase({
        user: null,
        userError: { message: "connection timeout" },
      });

      const req = createRequest("/api/badge/streak-shield?user=octocat");
      const res = await GET(req);

      expect(res.status).toBe(500);
      expect(res.headers.get("Content-Type")).toContain("image/svg+xml");
      expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");

      const body = await res.text();
      expect(body).toContain("unavailable");

      expect(mocks.logError).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          endpoint: "/api/badge/streak-shield",
          operation: "generate_badge",
          additionalContext: { username: "octocat" },
        })
      );
    });

    it("returns 500 SVG error and logs when user data is null", async () => {
      setupSupabase({ user: null, userError: null });

      const req = createRequest("/api/badge/streak-shield?user=octocat");
      const res = await GET(req);

      expect(res.status).toBe(500);
      const body = await res.text();
      expect(body).toContain("unavailable");
      expect(mocks.logError).toHaveBeenCalled();
    });

    it("returns 500 SVG error and logs when streak freezes query returns an error", async () => {
      setupSupabase({
        freezes: null,
        freezesError: { message: "streak_freezes table inaccessible" },
      });

      const req = createRequest("/api/badge/streak-shield?user=octocat");
      const res = await GET(req);

      expect(res.status).toBe(500);
      const body = await res.text();
      expect(body).toContain("unavailable");
      expect(mocks.logError).toHaveBeenCalled();
    });
  });

  describe("GitHub contribution days fetch errors", () => {
    it("returns 500 SVG error and logs when fetchPublicContributionDays throws general error", async () => {
      mocks.fetchPublicContributionDays.mockRejectedValue(
        new Error("GitHub API network failure")
      );

      const req = createRequest("/api/badge/streak-shield?user=octocat");
      const res = await GET(req);

      expect(res.status).toBe(500);
      const body = await res.text();
      expect(body).toContain("unavailable");
      expect(mocks.logError).toHaveBeenCalledWith(
        expect.objectContaining({ message: "GitHub API network failure" }),
        expect.any(Object)
      );
    });

    function githubRateLimit() {
      const resetEpoch = Math.floor(Date.now() / 1000) + 45;
      return new GitHubRateLimitError(
        {
          code: "GITHUB_RATE_LIMITED",
          message: "GitHub API rate limit reached. Please try again later.",
          resetAt: new Date(resetEpoch * 1000).toISOString(),
          resetAtEpoch: resetEpoch,
        },
        45
      );
    }

    it("shows a 'too many requests' image, not JSON, when GitHub rate-limits and no earlier badge exists", async () => {
      mocks.fetchPublicContributionDays.mockRejectedValue(githubRateLimit());

      const res = await GET(
        createRequest("/api/badge/streak-shield?user=octocat")
      );

      // A README fetches this through GitHub's image proxy, which shows a
      // broken icon for anything but a 2xx image.
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("image/svg+xml");
      expect(res.headers.get("Cache-Control")).toBe(
        "public, max-age=60, s-maxage=60"
      );
      expect(res.headers.get("X-DevTrack-Badge")).toBe("rate-limited");
      expect(res.headers.get("Vercel-Cache-Tag")).toBe(
        "public-profile:octocat"
      );
      expect(res.headers.get("Netlify-Cache-Tag")).toBe(
        "public-profile:octocat"
      );
      expect(await res.text()).toContain("too many requests");
      expect(mocks.logError).not.toHaveBeenCalled();
    });

    it("serves the member's last good badge for a minute when GitHub rate-limits", async () => {
      const first = await GET(
        createRequest("/api/badge/streak-shield?user=octocat")
      );
      const goodSvg = await first.text();
      expect(goodSvg).toContain("7-day streak");

      mocks.fetchPublicContributionDays.mockRejectedValue(githubRateLimit());
      const res = await GET(
        createRequest("/api/badge/streak-shield?user=OctoCat")
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("X-DevTrack-Badge")).toBe("stale");
      expect(res.headers.get("Vercel-Cache-Tag")).toBe(
        "public-profile:octocat"
      );
      expect(res.headers.get("Netlify-Cache-Tag")).toBe(
        "public-profile:octocat"
      );
      expect(res.headers.get("Cache-Control")).toBe(
        "public, max-age=60, s-maxage=60"
      );
      expect(await res.text()).toBe(goodSvg);
      expect(mocks.logError).not.toHaveBeenCalled();
    });
  });

  describe("Badge rendering", () => {
    it("renders the streak badge with standard cache headers", async () => {
      const req = createRequest("/api/badge/streak-shield?user=octocat");
      const res = await GET(req);

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("image/svg+xml");
      expect(res.headers.get("Cache-Control")).toBe(
        "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400"
      );
      expect(res.headers.get("ETag")).toBeTruthy();
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(res.headers.get("Content-Security-Policy")).toBe(
        "default-src 'none'; style-src 'unsafe-inline'; sandbox"
      );
      expect(res.headers.get("X-RateLimit-Remaining")).toBe("19");
      expect(res.headers.get("X-RateLimit-Reset")).toBe("1700000060");
      expect(res.headers.get("Vercel-Cache-Tag")).toBe(
        "public-profile:octocat"
      );
      expect(res.headers.get("Netlify-Cache-Tag")).toBe(
        "public-profile:octocat"
      );

      const body = await res.text();
      expect(body).toContain("DevTrack: 7-day streak, best 21 days");
    });

    it("counts the member's freezes on their clock", async () => {
      setupSupabase({
        user: { id: "user-uuid-1", timezone: "Asia/Kolkata", github_id: "1" },
        freezes: [{ freeze_date: "2026-11-24" }],
      });

      await GET(createRequest("/api/badge/streak-shield?user=octocat"));

      expect(mocks.fetchPublicContributionDays).toHaveBeenCalledWith("octocat");
      expect(mocks.calculateStreakFromDates).toHaveBeenCalledWith(
        expect.any(Set),
        new Set(["2026-11-24"]),
        "Asia/Kolkata"
      );
    });

    it.each(["Mars/Olympus", ""])(
      "falls back to UTC when stored timezone is %j",
      async (timezone) => {
        setupSupabase({
          user: { id: "user-uuid-1", timezone, github_id: "1" },
          freezes: [],
        });

        const res = await GET(
          createRequest("/api/badge/streak-shield?user=octocat")
        );

        expect(res.status).toBe(200);
        expect(mocks.calculateStreakFromDates).toHaveBeenCalledWith(
          expect.any(Set),
          new Set(),
          "UTC"
        );
        expect(await res.text()).toContain(
          "DevTrack: 7-day streak, best 21 days"
        );
      }
    );

    it("shows exact numbers, never a '+' lower bound", async () => {
      const body = await (
        await GET(createRequest("/api/badge/streak-shield?user=octocat"))
      ).text();

      expect(body).toContain("DevTrack: 7-day streak, best 21 days");
      expect(body).not.toContain("+");
    });

    it("renders syncing badge with short cache when there is no contribution data", async () => {
      mocks.fetchPublicContributionDays.mockResolvedValue(
        createMockActiveDates([], false)
      );

      const req = createRequest("/api/badge/streak-shield?user=octocat");
      const res = await GET(req);

      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe(
        "public, max-age=300, s-maxage=300"
      );
      expect(res.headers.get("Vercel-Cache-Tag")).toBe(
        "public-profile:octocat"
      );
      expect(res.headers.get("Netlify-Cache-Tag")).toBe(
        "public-profile:octocat"
      );

      const body = await res.text();
      expect(body).toContain("syncing");
    });
  });

  describe("HTTP 304 conditional request handling", () => {
    it("returns 304 Not Modified when If-None-Match matches the computed ETag", async () => {
      // First request to obtain ETag
      const initialReq = createRequest("/api/badge/streak-shield?user=octocat");
      const initialRes = await GET(initialReq);
      const etag = initialRes.headers.get("ETag");
      expect(etag).toBeTruthy();

      // Conditional request
      const conditionalReq = createRequest(
        "/api/badge/streak-shield?user=octocat",
        {
          "if-none-match": etag!,
        }
      );
      const conditionalRes = await GET(conditionalReq);

      expect(conditionalRes.status).toBe(304);
      expect(conditionalRes.headers.get("ETag")).toBe(etag);
      const body = await conditionalRes.text();
      expect(body).toBe("");
    });

    it("returns 200 when If-None-Match does not match", async () => {
      const conditionalReq = createRequest(
        "/api/badge/streak-shield?user=octocat",
        {
          "if-none-match": '"stale-etag-value"',
        }
      );
      const conditionalRes = await GET(conditionalReq);

      expect(conditionalRes.status).toBe(200);
      const body = await conditionalRes.text();
      expect(body).toContain("<svg");
    });
  });
});
