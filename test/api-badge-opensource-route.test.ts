import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/badge/opensource/route";

const mocks = vi.hoisted(() => ({
  checkBadgeRateLimit: vi.fn(),
  getBadgeClientIp: vi.fn(),
  getOpenSourceContributionsForUser: vi.fn(),
}));

vi.mock("@/lib/badge-rate-limit", () => ({
  checkBadgeRateLimit: mocks.checkBadgeRateLimit,
  getBadgeClientIp: mocks.getBadgeClientIp,
}));

vi.mock("@/lib/open-source-contributions", () => ({
  getOpenSourceContributionsForUser: mocks.getOpenSourceContributionsForUser,
}));

function makeRequest(user = "octocat") {
  return new NextRequest(
    `http://localhost/api/badge/opensource?user=${encodeURIComponent(user)}`
  );
}

describe("GET /api/badge/opensource", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getBadgeClientIp.mockReturnValue("127.0.0.1");
    mocks.checkBadgeRateLimit.mockResolvedValue({ allowed: true });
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

  it("returns 429 when rate limited", async () => {
    mocks.checkBadgeRateLimit.mockResolvedValueOnce({ allowed: false });

    const res = await GET(makeRequest());

    expect(res.status).toBe(429);
  });

  it("renders SVG badge for member with contributions", async () => {
    const res = await GET(makeRequest("octocat"));
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("cache-control")).toContain("s-maxage=3600");
    expect(body).toContain("merged into 2 orgs");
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
    expect(body).toContain("merged into 0 orgs");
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
