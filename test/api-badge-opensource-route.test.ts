import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/badge/opensource/route";

const mocks = vi.hoisted(() => ({
  checkBadgeRateLimit: vi.fn(),
  getBadgeClientIp: vi.fn(),
  getOpenSourceContributionsForUser: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/badge-rate-limit", () => ({
  checkBadgeRateLimit: mocks.checkBadgeRateLimit,
  getBadgeClientIp: mocks.getBadgeClientIp,
}));

vi.mock("@/lib/error-handler", () => ({
  logError: mocks.logError,
}));

vi.mock("@/lib/open-source-contributions", () => ({
  getOpenSourceContributionsForUser: mocks.getOpenSourceContributionsForUser,
}));

function title(svg: string) {
  return svg.match(/<title>(.*?)<\/title>/)?.[1];
}

function makeRequest(user = "octocat") {
  return new NextRequest(
    `http://localhost/api/badge/opensource?user=${encodeURIComponent(user)}`
  );
}

describe("GET /api/badge/opensource", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getBadgeClientIp.mockReturnValue("127.0.0.1");
    mocks.checkBadgeRateLimit.mockReturnValue({
      allowed: true,
      remaining: 19,
      reset: Math.floor(Date.now() / 1000) + 60,
    });
    mocks.getOpenSourceContributionsForUser.mockResolvedValue({
      isMember: true,
      hidden: false,
      owners: [
        {
          owner: "pytorch",
          ownerType: "Organization",
          avatarUrl: "https://avatars.githubusercontent.com/pytorch",
          totalMergedPrs: 4,
          maxStars: 85000,
          repos: [],
        },
        {
          owner: "vercel",
          ownerType: "Organization",
          avatarUrl: "https://avatars.githubusercontent.com/vercel",
          totalMergedPrs: 2,
          maxStars: 125000,
          repos: [],
        },
      ],
    });
  });

  it("shows an uncached image, not an error, when rate limited", async () => {
    mocks.checkBadgeRateLimit.mockReturnValueOnce({
      allowed: false,
      remaining: 0,
      reset: Math.floor(Date.now() / 1000) + 30,
    });

    const res = await GET(makeRequest());
    const body = await res.text();

    // GitHub's image proxy drops anything but a 200.
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(title(body)).toContain("too many requests");
    expect(mocks.getOpenSourceContributionsForUser).not.toHaveBeenCalled();
  });

  it("renders the arcade badge with the org count and summed merged PRs", async () => {
    const res = await GET(makeRequest("octocat"));
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("cache-control")).toContain("s-maxage=3600");
    expect(res.headers.get("netlify-vary")).toBe("query=user");
    expect(res.headers.get("vercel-cache-tag")).toBe("public-profile:octocat");
    expect(res.headers.get("netlify-cache-tag")).toBe("public-profile:octocat");
    expect(body).toMatch(/^<svg [^>]*height="64"/);
    expect(title(body)).toBe(
      "DevTrack: merged into 2 orgs (1k+ stars), 6 merged PRs"
    );
  });

  it("renders 0 orgs for member with no contributions", async () => {
    mocks.getOpenSourceContributionsForUser.mockResolvedValueOnce({
      isMember: true,
      hidden: false,
      owners: [],
    });

    const res = await GET(makeRequest("octocat"));
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(title(body)).toBe(
      "DevTrack: merged into 0 orgs (1k+ stars), 0 merged PRs"
    );
  });

  it("shows the short-lived error badge when the lookup throws", async () => {
    mocks.getOpenSourceContributionsForUser.mockRejectedValueOnce(
      new Error("db down")
    );

    const res = await GET(makeRequest("octocat"));
    const body = await res.text();

    expect(res.status).toBe(500);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(title(body)).toBe("DevTrack open source: unavailable");
    expect(mocks.logError).toHaveBeenCalledOnce();
  });

  it("returns neutral not-on-DevTrack badge for guests and hidden sections", async () => {
    mocks.getOpenSourceContributionsForUser.mockResolvedValueOnce({
      isMember: false,
      hidden: false,
      owners: [],
    });

    const guestRes = await GET(makeRequest("guest"));
    expect(guestRes.status).toBe(404);
    expect(await guestRes.text()).toContain("user not found");

    mocks.getOpenSourceContributionsForUser.mockResolvedValueOnce({
      isMember: true,
      hidden: true,
      owners: [],
    });

    const hiddenRes = await GET(makeRequest("hidden-user"));
    expect(hiddenRes.status).toBe(404);
    expect(await hiddenRes.text()).toContain("user not found");
  });
});
