import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/badge/hall-of-fame/route";
import { checkBadgeRateLimit, getBadgeClientIp } from "@/lib/badge-rate-limit";
import { getHallOfFameForLogin } from "@/lib/gamification/hall-of-fame";
import type { HallOfFameData } from "@/lib/gamification/hall-of-fame-types";

// The real avatar-data-uri module runs here, so `fetch` decides whether the
// avatar and logos arrive.
vi.mock("server-only", () => ({}));
vi.mock("@/lib/badge-rate-limit", () => ({
  checkBadgeRateLimit: vi.fn(),
  getBadgeClientIp: vi.fn(),
}));
vi.mock("@/lib/gamification/hall-of-fame", () => ({
  getHallOfFameForLogin: vi.fn(),
}));
vi.mock("@/lib/error-handler", () => ({ logError: vi.fn() }));

const CARD_CACHE = "s-maxage=21600";
const INCOMPLETE_CACHE = "public, max-age=60, s-maxage=300";

const data: HallOfFameData = {
  login: "octo-dev",
  ranked: true,
  rank: 3,
  total: 50,
  tier: "diamond",
  bestTier: "diamond",
  score: 800,
  level: 30,
  stats: {
    commits: 3000,
    prs: 120,
    reviews: 60,
    bestStreak: 45,
    openSourcePrs: 4,
    bestRank: 2,
  },
  orgs: [
    { owner: "vercel", mergedPrs: 2, maxStars: 120000 },
    { owner: "facebook", mergedPrs: 1, maxStars: 220000 },
  ],
};

function png(): Response {
  return new Response(new Uint8Array([137, 80, 78, 71]), {
    status: 200,
    headers: { "content-type": "image/png" },
  });
}

function imageUrl(input: RequestInfo | URL): string {
  return typeof input === "string"
    ? input
    : input instanceof URL
      ? input.href
      : input.url;
}

function req(style = "arcade") {
  return new NextRequest(
    `http://localhost:3000/api/badge/hall-of-fame?user=octo-dev&style=${style}`
  );
}

describe("GET /api/badge/hall-of-fame image caching", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(getBadgeClientIp).mockReturnValue("127.0.0.1");
    vi.mocked(checkBadgeRateLimit).mockReturnValue({
      allowed: true,
      remaining: 19,
      reset: Math.floor(Date.now() / 1000) + 60,
    });
    vi.mocked(getHallOfFameForLogin).mockResolvedValue(data);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("caches the card for hours when every image arrives", async () => {
    fetchMock.mockImplementation(async () => png());
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain(CARD_CACHE);
  });

  it("caches a card whose avatar timed out for minutes, not hours", async () => {
    fetchMock.mockImplementation(async (input) => {
      if (imageUrl(input).includes("/octo-dev.png")) {
        throw new DOMException("The operation timed out.", "TimeoutError");
      }
      return png();
    });
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).not.toContain(CARD_CACHE);
    expect(res.headers.get("cache-control")).toBe(INCOMPLETE_CACHE);
  });

  it("caches a card whose logo fetch hit a GitHub error for minutes, not hours", async () => {
    fetchMock.mockImplementation(async (input) =>
      imageUrl(input).includes("/vercel.png")
        ? new Response("unavailable", { status: 503 })
        : png()
    );
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).not.toContain(CARD_CACHE);
    expect(res.headers.get("cache-control")).toBe(INCOMPLETE_CACHE);
    expect(res.headers.get("vercel-cache-tag")).toBe("public-profile:octo-dev");
    expect(res.headers.get("netlify-cache-tag")).toBe("public-profile:octo-dev");
  });

  it.each([
    { style: "arcade", avatarTimedOut: false, cache: CARD_CACHE },
    { style: "classic", avatarTimedOut: false, cache: CARD_CACHE },
    { style: "arcade", avatarTimedOut: true, cache: INCOMPLETE_CACHE },
    { style: "classic", avatarTimedOut: true, cache: INCOMPLETE_CACHE },
  ])(
    "skips hidden logos in $style, including when avatarTimedOut=$avatarTimedOut",
    async ({ style, avatarTimedOut, cache }) => {
      vi.mocked(getHallOfFameForLogin).mockResolvedValue({
        ...data,
        showOpenSource: false,
      });
      fetchMock.mockImplementation(async (input) => {
        if (!imageUrl(input).includes("/octo-dev.png")) {
          return new Response("unavailable", { status: 503 });
        }
        if (avatarTimedOut) {
          throw new DOMException("The operation timed out.", "TimeoutError");
        }
        return png();
      });

      const res = await GET(req(style));
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toContain(cache);
      expect(res.headers.get("vercel-cache-tag")).toBe("public-profile:octo-dev");
      expect(res.headers.get("netlify-cache-tag")).toBe("public-profile:octo-dev");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(imageUrl(fetchMock.mock.calls[0][0])).toContain("/octo-dev.png");
      const svg = await res.text();
      expect(svg).not.toContain("vercel");
      expect(svg).not.toContain("facebook");
    }
  );

  it("keeps caching when an owner simply has no avatar", async () => {
    // A renamed or deleted account answers 404 every time; retrying soon
    // would not draw a logo, so the card keeps its normal cache.
    fetchMock.mockImplementation(async (input) =>
      imageUrl(input).includes("/facebook.png")
        ? new Response("not found", { status: 404 })
        : png()
    );
    const res = await GET(req());
    expect(res.headers.get("cache-control")).toContain(CARD_CACHE);
  });
});
