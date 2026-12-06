import { beforeEach, describe, expect, it, vi } from "vitest";

const getRankRow = vi.fn();
const getRegistration = vi.fn();

vi.mock("@/lib/gamification/live-rank", () => ({
  getRankRow: (...args: unknown[]) => getRankRow(...args),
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
  });

  it("sends people who aren't on DevTrack to the static card", async () => {
    getRankRow.mockResolvedValue(null);
    getRegistration.mockResolvedValue(null);

    const res = await Image(params("gvanrossum"));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toMatch(/\/og\/devtrack-card\.png$/);
    expect(res.headers.get("cache-control")).toContain("s-maxage=86400");
  });

  it("still draws a card for members", async () => {
    getRankRow.mockResolvedValue(null);
    getRegistration.mockResolvedValue({ isPublic: true });

    const res = await Image(params("octocat"));

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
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
      "public-profile:octocat"
    );
    expect(member.headers.get("netlify-cache-tag")).toBe(
      "public-profile:octocat"
    );

    getRegistration.mockResolvedValue(null);
    const guest = await Image(params("gvanrossum"));
    expect(guest.headers.get("vercel-cache-tag")).toBe(
      "public-profile:gvanrossum"
    );
  });
});
