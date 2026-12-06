import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/badge/commits/route";
import { checkBadgeRateLimit, getBadgeClientIp } from "@/lib/badge-rate-limit";
import { isRegisteredDevTrackUser } from "@/lib/badge-validation";
import { githubRequest } from "@/lib/github-request";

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
    isRegisteredDevTrackUser: vi.fn(),
  };
});

function makeRequest(query = "user=octocat"): NextRequest {
  return new NextRequest(`http://localhost:3000/api/badge/commits?${query}`);
}

describe("GET /api/badge/commits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getBadgeClientIp).mockReturnValue("127.0.0.1");
    vi.mocked(checkBadgeRateLimit).mockReturnValue({
      allowed: true,
      remaining: 19,
      reset: Math.floor(Date.now() / 1000) + 3600,
    });
    vi.mocked(isRegisteredDevTrackUser).mockResolvedValue(true);
  });

  it("returns 429 when the rate limiter says no", async () => {
    vi.mocked(checkBadgeRateLimit).mockReturnValue({
      allowed: false,
      remaining: 0,
      reset: Math.floor(Date.now() / 1000) + 120,
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
    expect(await res.text()).toBe("Rate limit exceeded");
  });

  it("handles a GitHub error / rate-limit response without crashing", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(githubRequest).mockResolvedValue(
      new Response("rate limit exceeded", { status: 403 })
    );

    const res = await GET(makeRequest("user=octocat"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    const svg = await res.text();
    expect(svg).toContain("<svg");
    expect(svg).toContain("0");
    consoleSpy.mockRestore();
  });

  it("returns 200 SVG badge with commit count on the happy path", async () => {
    vi.mocked(githubRequest).mockResolvedValue(
      new Response(JSON.stringify({ total_count: 42 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );

    const res = await GET(makeRequest("user=octocat"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    const svg = await res.text();
    expect(svg).toContain("<svg");
    expect(svg).toContain("42");
  });
});
