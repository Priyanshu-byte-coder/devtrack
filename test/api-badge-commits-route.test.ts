import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/badge/commits/route";
import { checkBadgeRateLimit, getBadgeClientIp } from "@/lib/badge-rate-limit";
import { isPublicBadgeWidgetEnabled } from "@/lib/badge-validation";
import { githubRequest } from "@/lib/github-request";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const redisStore = vi.hoisted(() => new Map<string, unknown>());
const getCachedDataMock = vi.hoisted(() =>
  vi.fn(async (key: string) => redisStore.get(key) ?? null)
);

vi.mock("@/lib/redis-cache-helper", () => ({
  getCachedData: getCachedDataMock,
  setCachedData: vi.fn(async (key: string, value: unknown) => {
    redisStore.set(key, value);
  }),
}));

vi.mock("@/lib/badge-rate-limit", () => ({
  checkBadgeRateLimit: vi.fn(),
  getBadgeClientIp: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/badge-validation", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/badge-validation")>();
  return {
    ...actual,
    isPublicBadgeWidgetEnabled: vi.fn(),
  };
});

function makeRequest(query = "user=octocat"): NextRequest {
  return new NextRequest(`http://localhost:3000/api/badge/commits?${query}`);
}

describe("GET /api/badge/commits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    redisStore.clear();
    vi.mocked(getBadgeClientIp).mockReturnValue("127.0.0.1");
    vi.mocked(checkBadgeRateLimit).mockReturnValue({
      allowed: true,
      remaining: 19,
      reset: Math.floor(Date.now() / 1000) + 3600,
    });
    vi.mocked(isPublicBadgeWidgetEnabled).mockResolvedValue(true);
  });

  it("shows an uncached image, not an error, when the rate limiter says no", async () => {
    vi.mocked(checkBadgeRateLimit).mockReturnValue({
      allowed: false,
      remaining: 0,
      reset: Math.floor(Date.now() / 1000) + 120,
    });

    const res = await GET(makeRequest());
    // GitHub's image proxy drops anything but a 200.
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await res.text()).toContain("too many requests");
    expect(githubRequest).not.toHaveBeenCalled();
  });

  it.each([403, 422, 502])(
    "shows the short-lived error badge, not 0 commits, when the GitHub search returns %i",
    async (status) => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      vi.mocked(githubRequest).mockResolvedValue(
        new Response("search failed", { status })
      );

      const res = await GET(makeRequest("user=octocat"));
      expect(res.status).toBe(500);
      expect(res.headers.get("content-type")).toContain("image/svg+xml");
      expect(res.headers.get("cache-control")).toBe("public, max-age=60");
      const svg = await res.text();
      expect(svg).toContain("unavailable");
      expect(svg).not.toContain("0 commits");
      consoleSpy.mockRestore();
    }
  );

  it("returns 200 SVG badge with commit count and profile cache tags on the happy path", async () => {
    vi.mocked(githubRequest).mockResolvedValue(
      new Response(JSON.stringify({ total_count: 42 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );

    const res = await GET(makeRequest("user=octocat"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("vercel-cache-tag")).toBe("public-profile:octocat");
    expect(res.headers.get("netlify-cache-tag")).toBe("public-profile:octocat");
    expect(isPublicBadgeWidgetEnabled).toHaveBeenCalledWith(
      "octocat",
      "contributions"
    );
    const svg = await res.text();
    expect(svg).toContain("<svg");
    expect(svg).toContain("42");
  });

  it("returns 404 without calling GitHub or reading cached badge when profile is private or hidden", async () => {
    redisStore.set("badge:last-good:v1:commits:octocat", "<svg>42</svg>");
    vi.mocked(isPublicBadgeWidgetEnabled).mockResolvedValue(false);

    const res = await GET(makeRequest("user=octocat"));

    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toContain("user not found");
    expect(githubRequest).not.toHaveBeenCalled();
    expect(getCachedDataMock).not.toHaveBeenCalled();
  });

  it("fails closed with 500 error badge when visibility lookup throws", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    redisStore.set("badge:last-good:v1:commits:octocat", "<svg>42</svg>");
    vi.mocked(isPublicBadgeWidgetEnabled).mockRejectedValue(
      new Error("Badge visibility lookup failed: timeout")
    );

    const res = await GET(makeRequest("user=octocat"));

    expect(res.status).toBe(500);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(await res.text()).toContain("unavailable");
    expect(githubRequest).not.toHaveBeenCalled();
    expect(getCachedDataMock).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  function githubRateLimit() {
    return new GitHubRateLimitError(
      {
        code: "GITHUB_RATE_LIMITED",
        message: "GitHub API rate limit reached. Please try again later.",
        resetAt: null,
        resetAtEpoch: null,
      },
      30
    );
  }

  it("shows a 'too many requests' image, not JSON, when GitHub rate-limits and no earlier badge exists", async () => {
    vi.mocked(githubRequest).mockRejectedValue(githubRateLimit());

    const res = await GET(makeRequest("user=octocat"));

    // GitHub's image proxy shows a broken icon for anything but a 2xx image.
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=60"
    );
    expect(res.headers.get("x-devtrack-badge")).toBe("rate-limited");
    expect(res.headers.get("vercel-cache-tag")).toBe("public-profile:octocat");
    expect(res.headers.get("netlify-cache-tag")).toBe("public-profile:octocat");
    expect(await res.text()).toContain("too many requests");
  });

  it("serves the member's last good badge when GitHub rate-limits", async () => {
    vi.mocked(githubRequest).mockResolvedValueOnce(
      new Response(JSON.stringify({ total_count: 42 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );
    const goodSvg = await (await GET(makeRequest("user=octocat"))).text();
    expect(goodSvg).toContain("42");

    vi.mocked(githubRequest).mockRejectedValue(githubRateLimit());
    const res = await GET(makeRequest("user=OctoCat"));

    expect(res.status).toBe(200);
    expect(res.headers.get("x-devtrack-badge")).toBe("stale");
    expect(res.headers.get("vercel-cache-tag")).toBe("public-profile:octocat");
    expect(res.headers.get("netlify-cache-tag")).toBe("public-profile:octocat");
    expect(await res.text()).toBe(goodSvg);
  });

  // What GitHub answers when the search times out, or for a deleted login.
  const incompleteCount = () =>
    Response.json({ total_count: 277883728, incomplete_results: true });

  it("serves the last good badge, and keeps it, when the commit count is incomplete", async () => {
    vi.mocked(githubRequest).mockResolvedValueOnce(
      Response.json({ total_count: 42, incomplete_results: false })
    );
    const goodSvg = await (await GET(makeRequest("user=octocat"))).text();
    expect(goodSvg).toContain("42");

    vi.mocked(githubRequest).mockResolvedValueOnce(incompleteCount());
    const res = await GET(makeRequest("user=octocat"));

    expect(res.status).toBe(200);
    expect(res.headers.get("x-devtrack-badge")).toBe("stale");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=60"
    );
    expect(await res.text()).toBe(goodSvg);
    expect([...redisStore.values()]).toEqual([goodSvg]);
  });

  it("falls back like a rate limit, saving nothing, when the count is incomplete and no earlier badge exists", async () => {
    vi.mocked(githubRequest).mockResolvedValue(incompleteCount());

    const res = await GET(makeRequest("user=octocat"));

    expect(res.status).toBe(200);
    expect(res.headers.get("x-devtrack-badge")).toBe("rate-limited");
    expect(await res.text()).toContain("too many requests");
    expect(redisStore.size).toBe(0);
  });

  it("does not serve the last good badge after visibility is disabled", async () => {
    redisStore.set("badge:last-good:v1:commits:octocat", "<svg>42</svg>");
    vi.mocked(isPublicBadgeWidgetEnabled).mockResolvedValue(false);
    vi.mocked(githubRequest).mockRejectedValue(githubRateLimit());

    const res = await GET(makeRequest("user=octocat"));

    expect(res.status).toBe(404);
    expect(await res.text()).toContain("user not found");
    expect(getCachedDataMock).not.toHaveBeenCalled();
  });
});
