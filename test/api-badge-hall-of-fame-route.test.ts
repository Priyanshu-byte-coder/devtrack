import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/badge/hall-of-fame/route";
import { checkBadgeRateLimit, getBadgeClientIp } from "@/lib/badge-rate-limit";
import { getHallOfFameForLogin } from "@/lib/gamification/hall-of-fame";
import { avatarDataUris } from "@/lib/gamification/avatar-data-uri";
import type { HallOfFameData } from "@/lib/gamification/hall-of-fame-types";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/badge-rate-limit", () => ({
  checkBadgeRateLimit: vi.fn(),
  getBadgeClientIp: vi.fn(),
}));
vi.mock("@/lib/gamification/hall-of-fame", () => ({
  getHallOfFameForLogin: vi.fn(),
}));
vi.mock("@/lib/gamification/avatar-data-uri", () => ({
  avatarDataUris: vi.fn(),
}));
vi.mock("@/lib/error-handler", () => ({ logError: vi.fn() }));

const PNG = "data:image/png;base64,iVBORw0KGgo=";

const data: HallOfFameData = {
  login: "Octo-Dev",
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
  orgs: Array.from({ length: 16 }, (_, i) => ({
    owner: `org${i}`,
    mergedPrs: 1,
    maxStars: 5000,
  })),
};

function req(query = "user=octo-dev") {
  return new NextRequest(
    `http://localhost:3000/api/badge/hall-of-fame?${query}`
  );
}

describe("GET /api/badge/hall-of-fame", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getBadgeClientIp).mockReturnValue("127.0.0.1");
    vi.mocked(checkBadgeRateLimit).mockReturnValue({
      allowed: true,
      remaining: 19,
      reset: Math.floor(Date.now() / 1000) + 60,
    });
    vi.mocked(getHallOfFameForLogin).mockResolvedValue(data);
    vi.mocked(avatarDataUris).mockImplementation(async (logins) => ({
      uris: Object.fromEntries(logins.map((l) => [l, PNG])),
      incomplete: false,
    }));
  });

  it("renders the card with CDN caching that varies on the query", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("cache-control")).toContain("s-maxage=21600");
    expect(res.headers.get("netlify-vary")).toBe("query=user|style|theme");
    expect(res.headers.get("vercel-cache-tag")).toBe("public-profile:octo-dev");
    expect(res.headers.get("netlify-cache-tag")).toBe(
      "public-profile:octo-dev"
    );
    const svg = await res.text();
    expect(svg).toContain("DevTrack Hall of Fame for @Octo-Dev");
    expect(getHallOfFameForLogin).toHaveBeenCalledWith("octo-dev");
  });

  it("fetches the avatar plus at most 14 logos", async () => {
    await GET(req());
    expect(avatarDataUris).toHaveBeenCalledWith(["Octo-Dev"], 96);
    const logoCall = vi
      .mocked(avatarDataUris)
      .mock.calls.find(([, size]) => size === 48);
    expect(logoCall?.[0]).toHaveLength(14);
    expect(logoCall?.[0][0]).toBe("org0");
  });

  it("uses the requested theme and ignores unknown ones", async () => {
    const terminal = await (
      await GET(req("user=octo-dev&theme=terminal"))
    ).text();
    const fallback = await (await GET(req("user=octo-dev&theme=nope"))).text();
    const arcade = await (await GET(req("user=octo-dev"))).text();
    expect(terminal).toContain("#020a04");
    expect(fallback).toBe(arcade);
  });

  it("serves the classic card with its own themes and logo cap", async () => {
    const res = await GET(req("user=octo-dev&style=classic&theme=light"));
    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain("DevTrack Hall of Fame for @Octo-Dev");
    expect(svg).toContain('fill="#f1f3f7"');
    expect(svg).not.toContain("<animate");
    const logoCall = vi
      .mocked(avatarDataUris)
      .mock.calls.find(([, size]) => size === 48);
    expect(logoCall?.[0]).toHaveLength(12);
  });

  it.each(["arcade", "classic"])(
    "omits the hidden open-source row in the %s badge",
    async (style) => {
      const request = req(`user=octo-dev&style=${style}`);
      const visible = await (await GET(request)).text();
      expect(visible).toContain("Contributed to 1k+ star projects: org0");
      vi.mocked(avatarDataUris).mockClear();
      vi.mocked(getHallOfFameForLogin).mockResolvedValue({
        ...data,
        showOpenSource: false,
      });

      const res = await GET(request);
      expect(res.status).toBe(200);
      const svg = await res.text();
      expect(svg).toContain("DevTrack Hall of Fame for @Octo-Dev");
      expect(svg).not.toContain("org0");
      expect(svg).not.toContain("No merges into");
      expect(avatarDataUris).toHaveBeenCalledExactlyOnceWith(["Octo-Dev"], 96);
    }
  );

  it("uses classic message cards for classic requests", async () => {
    vi.mocked(getHallOfFameForLogin).mockResolvedValue(null);
    const svg = await (await GET(req("user=ghost&style=classic"))).text();
    expect(svg).toContain("<text");
    expect(svg).toContain("No public DevTrack profile");
  });

  it("answers the same 404 card for unknown and private profiles", async () => {
    vi.mocked(getHallOfFameForLogin).mockResolvedValue(null);
    const res = await GET(req("user=ghost"));
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("No public DevTrack profile");
    expect(avatarDataUris).not.toHaveBeenCalled();
  });

  it("rejects a missing or invalid login without touching the database", async () => {
    for (const query of ["", "user=", "user=-bad-", "user=a%20b"]) {
      const res = await GET(req(query));
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    expect(getHallOfFameForLogin).not.toHaveBeenCalled();
  });

  it("shows a short-lived error card when loading fails", async () => {
    vi.mocked(getHallOfFameForLogin).mockRejectedValue(new Error("db down"));
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(await res.text()).toContain("Hall of Fame unavailable");
  });

  it("shows an uncached image, not an error, when rate limited", async () => {
    vi.mocked(checkBadgeRateLimit).mockReturnValue({
      allowed: false,
      remaining: 0,
      reset: Math.floor(Date.now() / 1000) + 30,
    });
    const res = await GET(req());
    // GitHub's image proxy drops anything but a 200.
    expect(res.status).toBe(200);
    expect(checkBadgeRateLimit).toHaveBeenCalledWith("127.0.0.1", "stored");
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(getHallOfFameForLogin).not.toHaveBeenCalled();
  });
});
