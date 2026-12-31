// The card renderer needs the real Uint8Array, not the one jsdom brings.
// @vitest-environment node
import { NextRequest } from "next/server";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShareCard as RealShareCard } from "@/lib/gamification/share-card";

const mocks = vi.hoisted(() => ({
  row: vi.fn(),
  rankFailed: false,
  viewer: null as string | null,
  registration: vi.fn(),
  widgets: vi.fn(),
  badges: vi.fn(),
  limit: vi.fn(),
  drawn: [] as Parameters<typeof RealShareCard>[0][],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/gamification/live-rank", () => ({
  readRank: async (...args: unknown[]) => ({
    row: await mocks.row(...args),
    failed: mocks.rankFailed,
  }),
}));
vi.mock("@/lib/viewer-login", () => ({
  getViewerLogin: async () => mocks.viewer,
}));
vi.mock("@/lib/guest-profile", () => ({ getRegistration: mocks.registration }));
vi.mock("@/lib/gamification/queries", () => ({
  getPublicWidgetsForLogin: mocks.widgets,
}));
vi.mock("@/lib/gamification/hall-of-fame", () => ({
  getHallOfFameForLogin: mocks.badges,
}));
vi.mock("@/lib/badge-rate-limit", () => ({
  checkBadgeRateLimit: mocks.limit,
  getBadgeClientIp: () => "1.2.3.4",
}));
// The real card, noting what it was given to draw.
vi.mock("@/lib/gamification/share-card", async (original) => {
  const real = await original<typeof import("@/lib/gamification/share-card")>();
  return {
    ...real,
    ShareCard: (props: Parameters<typeof RealShareCard>[0]) => {
      mocks.drawn.push(props);
      return real.ShareCard(props);
    },
  };
});

import { GET } from "@/app/api/badge/card/[login]/[spec]/route";
import { GET as GET_OWN } from "@/app/api/user/card/[spec]/route";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);
const realFetch = globalThis.fetch;
vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
  String(input instanceof Request ? input.url : input).startsWith(
    "https://avatars."
  )
    ? Promise.resolve(
        new Response(new Uint8Array(PIXEL), {
          headers: { "content-type": "image/png" },
        })
      )
    : realFetch(input, init)
);

const ROW = {
  login: "octocat",
  rank: 3,
  total: 50,
  tier: "gold",
  scoreV2: 640,
  previousRank: null,
  hasPrevious: false,
  level: 20,
  xp: 8000,
  streak: 42,
  commits: 1284,
  prs: 96,
};
const BADGES = {
  stats: { commits: 1284, prs: 96, reviews: 31, openSourcePrs: 7 },
};
const CARD = "wide-rocket-pink-score.streak.commits.prs";

const get = (login: string, spec = CARD, query = "") =>
  GET(
    new NextRequest(
      `https://devtrack.live/api/badge/card/${login}/${spec}${query}`
    ),
    { params: Promise.resolve({ login, spec }) }
  );
const drawnCard = async () => {
  await vi.waitFor(() => expect(mocks.drawn).toHaveLength(1));
  return mocks.drawn[0];
};
const answer = (res: Response) => ({
  status: res.status,
  headers: Object.fromEntries(res.headers),
});
const expectStaticCard = (res: Response) => {
  expect(res.status).toBe(307);
  expect(res.headers.get("location")).toMatch(
    /\/og\/whats-this-devs-score\.png$/
  );
  expect(mocks.drawn).toHaveLength(0);
};

beforeEach(() => {
  mocks.drawn.length = 0;
  mocks.rankFailed = false;
  mocks.viewer = null;
  for (const mock of [
    mocks.row,
    mocks.registration,
    mocks.widgets,
    mocks.badges,
    mocks.limit,
  ])
    mock.mockReset();
  mocks.row.mockResolvedValue(ROW);
  mocks.registration.mockResolvedValue(null);
  mocks.widgets.mockResolvedValue(["streak", "contributions", "opensource"]);
  mocks.badges.mockResolvedValue(BADGES);
  mocks.limit.mockReturnValue({ allowed: true });
});

describe("GET /api/badge/card/<login>/<spec>", () => {
  it.each([
    ["wide", 1200, 630],
    ["square", 1080, 1080],
    ["readme", 1200, 400],
  ])(
    "draws a %s card as it was made",
    async (size, width, height) => {
      const res = await get("octocat", `${size}-arcade-cyan-score.commits`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      const png = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
      expect([png.width, png.height]).toEqual([width, height]);
      expect((await drawnCard()).look).toEqual({
        scene: "arcade",
        accent: "cyan",
        stats: ["score", "commits"],
      });
    },
    20_000
  );

  it("is kept by the CDN for a day, until the member's page or the ranks change", async () => {
    const { headers } = await get("octocat");
    expect(headers.get("cache-control")).toContain("s-maxage=86400");
    for (const name of ["netlify-cache-tag", "vercel-cache-tag"])
      expect(headers.get(name)).toBe("public-profile:octocat,gamification");
  });

  it("refuses hidden numbers whatever the address asks for", async () => {
    mocks.widgets.mockResolvedValue([]);
    await get("octocat", "wide-rocket-pink-streak.commits.level.opensource");
    expect((await drawnCard()).data).toMatchObject({
      rank: 3,
      streak: null,
      commits: null,
      level: null,
      opensource: null,
    });
  });

  it("hides them all for a few minutes when the settings can't be read", async () => {
    mocks.widgets.mockRejectedValue(new Error("timeout"));
    const res = await get("octocat");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=300"
    );
    expect((await drawnCard()).data).toMatchObject({
      streak: null,
      commits: null,
    });
  });

  it("reads the badges only for a card that shows them", async () => {
    await get("octocat");
    expect(mocks.badges).not.toHaveBeenCalled();
    await drawnCard();
    mocks.drawn.length = 0;
    await get("octocat", "wide-rocket-pink-reviews.opensource.badges");
    expect((await drawnCard()).data).toMatchObject({
      reviews: 31,
      opensource: 7,
      // Commits, pull requests and reviews 3 each, open source 2.
      badges: 3 + 3 + 3 + 2,
    });
  });

  it("keeps a card briefly when the badges can't be read", async () => {
    mocks.badges.mockRejectedValue(new Error("timeout"));
    const res = await get("octocat", "wide-rocket-pink-reviews");
    expect(res.headers.get("cache-control")).toContain("s-maxage=300");
  });

  it("draws a card without numbers for a public member without a rank", async () => {
    mocks.row.mockResolvedValue(null);
    mocks.registration.mockResolvedValue({ isPublic: true });
    expect((await get("octocat")).status).toBe(200);
    expect((await drawnCard()).data).toEqual({
      state: "unranked",
      login: "octocat",
    });
  });

  it.each([ROW, null])(
    "keeps a member's card briefly when their rank can't be read (found: %o)",
    async (row) => {
      mocks.row.mockResolvedValue(row);
      mocks.rankFailed = true;
      mocks.registration.mockResolvedValue({ isPublic: true });
      const res = await get("octocat");
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe(
        "public, max-age=60, s-maxage=300"
      );
    }
  );

  it("answers for a private account exactly as it does for a stranger", async () => {
    mocks.row.mockResolvedValue(null);
    const stranger = await get("someone");
    mocks.registration.mockResolvedValue({ isPublic: false });
    const hidden = await get("someone");
    expectStaticCard(stranger);
    expect(answer(hidden)).toEqual(answer(stranger));
  });

  it.each([
    ["octocat", "wide-rocket-pink-streak.score"],
    ["octocat", "nonsense"],
    ["OctoCat", CARD],
    ["octo cat", CARD],
    ["-octocat", CARD],
  ])("looks nothing up for a wrong address: %s, %s", async (login, spec) => {
    expectStaticCard(await get(login, spec));
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.row).not.toHaveBeenCalled();
    expect(mocks.registration).not.toHaveBeenCalled();
  });

  it("looks nothing up over the rate limit, and lets nobody keep that", async () => {
    mocks.limit.mockReturnValue({ allowed: false });
    const res = await get("octocat");
    expectStaticCard(res);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(mocks.row).not.toHaveBeenCalled();
  });

  it("ignores the query, which the CDN doesn't tell apart", async () => {
    await get("octocat", CARD, "?spec=square-arcade-cyan-level&user=ada");
    const { data, look } = await drawnCard();
    expect(data).toMatchObject({ login: "octocat" });
    expect(look?.scene).toBe("rocket");
  });
});

describe("GET /api/user/card/<spec>", () => {
  const own = (spec = CARD) =>
    GET_OWN(new Request(`https://devtrack.live/api/user/card/${spec}`), {
      params: Promise.resolve({ spec }),
    });

  beforeEach(() => {
    mocks.viewer = "OctoCat";
  });

  it("draws the signed-in member's card as it is now", async () => {
    const res = await own("square-rocket-pink-score.streak");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    // Kept nowhere: an older copy wouldn't match the preview.
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("netlify-cache-tag")).toBeNull();
    expect(mocks.limit).toHaveBeenCalledWith("card:octocat");
    const card = await drawnCard();
    expect(card).toMatchObject({ width: 1080, height: 1080 });
    expect(card.data).toMatchObject({ login: "octocat", rank: 3, streak: 42 });
  });

  it("leaves hidden numbers off the owner's file too", async () => {
    mocks.widgets.mockResolvedValue([]);
    await own();
    expect((await drawnCard()).data).toMatchObject({
      streak: null,
      commits: null,
    });
  });

  it.each([
    ["a wrong spelling", 404, () => {}, "wide-rocket-pink-prs.score"],
    ["nobody signed in", 401, () => (mocks.viewer = null)],
    [
      "too many requests",
      429,
      () => mocks.limit.mockReturnValue({ allowed: false }),
    ],
    ["a failed rank read", 503, () => (mocks.rankFailed = true)],
    [
      "failed settings",
      503,
      () => mocks.widgets.mockRejectedValue(new Error("timeout")),
    ],
    ["no public profile", 404, () => mocks.row.mockResolvedValue(null)],
  ] as [string, number, () => unknown, string?][])(
    "gives no picture for %s",
    async (_why, status, given, spec) => {
      given();
      const res = await own(spec);
      expect(res.status).toBe(status);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(mocks.drawn).toHaveLength(0);
    }
  );
});
