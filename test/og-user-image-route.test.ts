// The card is now read back and re-encoded as JPEG, so the renderer has to
// run for real: it needs Node's Uint8Array, not the one jsdom brings.
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const getRankRow = vi.fn();
const getRegistration = vi.fn();

const getPublicWidgetsForLogin = vi.fn();
const drawn = vi.hoisted(() => [] as unknown[]);

vi.mock("server-only", () => ({}));
vi.mock("@/lib/gamification/queries", () => ({
  getPublicWidgetsForLogin: (...args: unknown[]) =>
    getPublicWidgetsForLogin(...args),
}));
// The real card, noting what it was given to draw.
vi.mock("@/lib/gamification/share-card", async (original) => {
  const real = await original<typeof import("@/lib/gamification/share-card")>();
  return {
    ...real,
    ShareCard: (props: Parameters<typeof real.ShareCard>[0]) => {
      drawn.push(props.data);
      return real.ShareCard(props);
    },
  };
});
vi.mock("@/lib/gamification/live-rank", () => ({
  readRank: async (...args: unknown[]) => ({
    row: await getRankRow(...args),
    failed: false,
  }),
}));
vi.mock("@/lib/guest-profile", () => ({
  getRegistration: (...args: unknown[]) => getRegistration(...args),
}));

import Image from "@/app/u/[username]/opengraph-image";

// The card embeds the member's GitHub avatar, which next/og downloads while
// drawing. Serve a 1x1 PNG instead of fetching a real avatar on every run.
const PIXEL = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
  ),
  (c) => c.charCodeAt(0)
);
const realFetch = globalThis.fetch;
const avatarRequests: string[] = [];
vi.stubGlobal(
  "fetch",
  async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (url.startsWith("https://avatars.githubusercontent.com/")) {
      avatarRequests.push(url);
      return new Response(PIXEL, { headers: { "content-type": "image/png" } });
    }
    return realFetch(input, init);
  }
);

const params = (username: string) => ({
  params: Promise.resolve({ username }),
});

describe("profile share card", () => {
  beforeEach(() => {
    getRankRow.mockReset();
    getRegistration.mockReset();
    avatarRequests.length = 0;
    drawn.length = 0;
    getPublicWidgetsForLogin.mockReset();
  });

  const ROW = {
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

  it("draws every stat the member shows", async () => {
    getRankRow.mockResolvedValue(ROW);
    getPublicWidgetsForLogin.mockResolvedValue(["streak", "contributions"]);

    const res = await Image(params("octocat"));
    expect(res.headers.get("cache-control")).toContain("s-maxage=86400");
    await vi.waitFor(() => expect(drawn).toHaveLength(1));
    expect(drawn[0]).toMatchObject({
      streak: 42,
      commits: 1284,
      prs: 96,
      level: 20,
    });
  });

  it("leaves hidden stats off the card", async () => {
    getRankRow.mockResolvedValue(ROW);
    getPublicWidgetsForLogin.mockResolvedValue([]);

    await Image(params("octocat"));
    await vi.waitFor(() => expect(drawn).toHaveLength(1));
    expect(drawn[0]).toMatchObject({
      rank: 3,
      streak: null,
      commits: null,
      // Mostly commits, so these would give the hidden total away.
      level: null,
    });
  });

  it("hides them for a few minutes when the settings can't be read", async () => {
    getRankRow.mockResolvedValue(ROW);
    getPublicWidgetsForLogin.mockRejectedValue(new Error("timeout"));

    const res = await Image(params("octocat"));
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=300"
    );
    await vi.waitFor(() => expect(drawn).toHaveLength(1));
    expect(drawn[0]).toMatchObject({
      streak: null,
      commits: null,
      level: null,
    });
  });

  it("sends people who aren't on DevTrack to the static card", async () => {
    getRankRow.mockResolvedValue(null);
    getRegistration.mockResolvedValue(null);

    const res = await Image(params("gvanrossum"));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toMatch(
      /\/og\/whats-this-devs-score\.png$/
    );
    expect(res.headers.get("cache-control")).toContain("s-maxage=86400");
  });

  it("answers for a private account exactly as it does for a stranger", async () => {
    getRankRow.mockResolvedValue(null);
    getRegistration.mockResolvedValue(null);
    const stranger = await Image(params("someone"));
    getRegistration.mockResolvedValue({ isPublic: false });
    const hidden = await Image(params("someone"));

    expect(hidden.status).toBe(stranger.status);
    expect([...hidden.headers]).toEqual([...stranger.headers]);
  });

  it("keeps the static card only briefly when the lookup fails", async () => {
    getRankRow.mockResolvedValue(null);
    getRegistration.mockRejectedValue(new Error("timeout"));

    const res = await Image(params("someone"));
    expect(res.status).toBe(307);
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=300"
    );
  });

  it("still draws a card for members", async () => {
    getRankRow.mockResolvedValue(null);
    getRegistration.mockResolvedValue({ isPublic: true });

    const res = await Image(params("octocat"));

    expect(res.status).toBe(200);
    // JPEG, so WhatsApp shows it (it drops preview images over ~300 KB).
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    // Drawing starts with the response; it asks for the avatar on its own.
    await vi.waitFor(() =>
      expect(avatarRequests).toEqual([
        "https://avatars.githubusercontent.com/octocat?s=440",
      ])
    );
  });

  it("tags the card so a settings change purges it at the CDN", async () => {
    getRankRow.mockResolvedValue(null);
    getRegistration.mockResolvedValue({ isPublic: true });

    const member = await Image(params("OctoCat"));
    expect(member.headers.get("vercel-cache-tag")).toBe(
      "public-profile:octocat,gamification"
    );
    expect(member.headers.get("netlify-cache-tag")).toBe(
      "public-profile:octocat,gamification"
    );

    getRegistration.mockResolvedValue(null);
    const guest = await Image(params("gvanrossum"));
    expect(guest.headers.get("vercel-cache-tag")).toBe(
      "public-profile:gvanrossum"
    );
  });
});
