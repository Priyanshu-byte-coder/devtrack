// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { revalidateTag } from "next/cache";
import { GET, HEAD } from "@/app/api/public-page/route";
import {
  invalidateBoardPages,
  invalidatePublicProfile,
  publicProfileTag,
} from "@/lib/public-profile-tags";
import { isInternalRender } from "@/lib/public-page-render-auth";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));

const call = (src: string | null, origin = "https://devtrack.live") =>
  GET(
    new NextRequest(
      `${origin}/api/public-page` +
        (src === null ? "" : `?src=${encodeURIComponent(src)}`)
    )
  );

const okPage = () =>
  new Response("<html>ok</html>", {
    headers: { "content-type": "text/html; charset=utf-8" },
  });

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.PUBLIC_PAGE_RENDER_HOST;
});

describe("render origin", () => {
  const fetchedOrigin = () =>
    new URL(String(vi.mocked(fetch).mock.calls[0][0])).origin;

  it("renders from devtrack.live when no render host is configured", async () => {
    vi.mocked(fetch).mockResolvedValue(okPage());
    await call("/leaderboard", "https://devtrack-984.netlify.app");
    expect(fetchedOrigin()).toBe("https://devtrack.live");
  });

  it("renders from the configured host and its per-deploy addresses", async () => {
    process.env.PUBLIC_PAGE_RENDER_HOST = "devtrack-984.netlify.app";
    vi.mocked(fetch).mockResolvedValue(okPage());
    await call("/leaderboard", "https://devtrack-984.netlify.app");
    expect(fetchedOrigin()).toBe("https://devtrack-984.netlify.app");

    vi.mocked(fetch).mockClear();
    vi.mocked(fetch).mockResolvedValue(okPage());
    await call(
      "/leaderboard",
      "https://6b09648fcc93--devtrack-984.netlify.app"
    );
    expect(fetchedOrigin()).toBe(
      "https://6b09648fcc93--devtrack-984.netlify.app"
    );
  });

  it("ignores hosts that only resemble the configured one", async () => {
    process.env.PUBLIC_PAGE_RENDER_HOST = "devtrack-984.netlify.app";
    for (const origin of [
      "https://evil.example",
      "https://x.y--devtrack-984.netlify.app",
      "https://devtrack-984.netlify.app.evil.example",
    ]) {
      vi.mocked(fetch).mockClear();
      vi.mocked(fetch).mockResolvedValue(okPage());
      await call("/leaderboard", origin);
      expect(fetchedOrigin()).toBe("https://devtrack.live");
    }
  });
});

describe("public page cache route", () => {
  it("renders the page without cookies and returns it cacheable", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response("<html>profile</html>", {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-security-policy": "script-src 'nonce-abc'",
          "set-cookie": "a=b",
          "cache-control": "private, no-store",
        },
      })
    );
    const res = await call("/u/octocat?tab=x");

    const [target, init] = vi.mocked(fetch).mock.calls[0];
    const url = new URL(String(target));
    expect(url.origin).toBe("https://devtrack.live");
    expect(url.pathname).toBe("/u/octocat");
    expect(url.searchParams.get("tab")).toBe("x");
    expect(url.searchParams.get("_pub")).toBe("1");
    expect(new Headers(init?.headers).has("cookie")).toBe(false);
    // What lets the proxy trust the marker.
    expect(isInternalRender(new Headers(init?.headers))).toBe(true);

    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<html>profile</html>");
    expect(res.headers.get("cache-control")).toContain("s-maxage=21600");
    expect(res.headers.get("content-security-policy")).toBe(
      "script-src 'nonce-abc'"
    );
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("keeps a GitHub-busy page only briefly", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response('<div data-github-busy="">GitHub needs a breather</div>', {
        headers: { "content-type": "text/html" },
      })
    );
    const res = await call("/u/torvalds");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=0, s-maxage=120"
    );
  });

  it("keeps a guest profile for a week, a member profile for hours", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('<main data-guest-profile="">Not on DevTrack yet</main>', {
        headers: { "content-type": "text/html" },
      })
    );
    const guest = await call("/u/torvalds");
    expect(guest.headers.get("cache-control")).toBe(
      "public, max-age=0, s-maxage=604800, stale-while-revalidate=2592000"
    );

    vi.mocked(fetch).mockResolvedValueOnce(
      new Response("<main>member</main>", {
        headers: { "content-type": "text/html" },
      })
    );
    const member = await call("/u/octocat");
    expect(member.headers.get("cache-control")).toContain("s-maxage=21600");
  });

  it("keeps a busy guest page briefly, not for a week", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(
        '<main data-guest-profile=""><div data-github-busy="">busy</div></main>',
        { headers: { "content-type": "text/html" } }
      )
    );
    const res = await call("/u/torvalds");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=0, s-maxage=120"
    );
  });

  it("keeps guides and legal pages for a day", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response("<html>terms</html>", {
        headers: { "content-type": "text/html" },
      })
    );
    const res = await call("/terms");
    expect(res.headers.get("cache-control")).toContain("s-maxage=86400");
  });

  it("serves country boards like the language boards", async () => {
    vi.mocked(fetch).mockImplementation(async () => okPage());
    const language = await call("/top/rust");
    const country = await call("/top/country/india");

    const fetched = vi
      .mocked(fetch)
      .mock.calls.map(([target]) => new URL(String(target)).pathname);
    expect(fetched).toEqual(["/top/rust", "/top/country/india"]);
    expect(country.status).toBe(200);
    expect(country.headers.get("cache-control")).toBe(
      language.headers.get("cache-control")
    );
    expect(country.headers.get("cache-control")).toContain("s-maxage=21600");
  });

  it("refuses anything but this site's public pages", async () => {
    for (const src of [
      null,
      "https://evil.example/u/x",
      "//evil.example/u/x",
      "/dashboard",
      "/api/user/settings",
    ])
      expect((await call(src)).status, String(src)).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects a malformed path escape without fetching", async () => {
    expect((await call("/u/%E0%A4")).status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("passes redirects through without the marker", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(null, {
        status: 308,
        headers: { location: "https://devtrack.live/u/octocat?_pub=1" },
      })
    );
    const res = await call("/u/OctoCat");
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("/u/octocat");
  });

  it("never caches a failed render", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("boom", { status: 500 }));
    const res = await call("/u/octocat");
    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("never caches a page whose content failed after the 200 was sent", async () => {
    for (const digest of ["1700905415", "3617480780@E394"]) {
      vi.mocked(fetch).mockResolvedValue(
        new Response(`<html><template data-dgst="${digest}"></template></html>`)
      );
      const res = await call("/u/octocat");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("netlify-cdn-cache-control")).toBe("no-store");
    }
    // Not an error: a part that only renders in the browser.
    vi.mocked(fetch).mockResolvedValue(
      new Response(
        '<html><template data-dgst="BAILOUT_TO_CLIENT_SIDE_RENDERING"></template></html>'
      )
    );
    const fine = await call("/u/octocat");
    expect(fine.headers.get("cache-control")).toContain("s-maxage");
  });

  it("answers 502 when the render drops the connection mid-body", async () => {
    const broken = new Response("<html>");
    vi.spyOn(broken, "text").mockRejectedValue(new TypeError("terminated"));
    vi.mocked(fetch).mockResolvedValue(broken);
    const res = await call("/u/octocat");
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("profile cache tags", () => {
  const tagsFor = async (src: string, page = okPage()) => {
    vi.mocked(fetch).mockResolvedValue(page);
    const res = await call(src);
    return {
      vercel: res.headers.get("vercel-cache-tag"),
      netlify: res.headers.get("netlify-cache-tag"),
    };
  };

  it("tags a profile with the tag a settings change purges", async () => {
    const tags = await tagsFor("/u/OctoCat");
    expect(tags.vercel).toBe(publicProfileTag("octocat"));
    expect(tags.netlify).toBe(tags.vercel);

    invalidatePublicProfile("OctoCat");
    expect(revalidateTag).toHaveBeenCalledWith(tags.vercel, { expire: 0 });
  });

  it("tags a guest profile too, so it goes once they join and hide it", async () => {
    const tags = await tagsFor(
      "/u/torvalds",
      new Response('<main data-guest-profile="">Not on DevTrack yet</main>')
    );
    expect(tags.vercel).toBe(publicProfileTag("torvalds"));
  });

  it("tags a duel with both fighters", async () => {
    const tags = await tagsFor("/compare/octo-cat-vs-Torvalds");
    expect(tags.vercel).toBe(
      [publicProfileTag("octo-cat"), publicProfileTag("torvalds")].join(",")
    );
  });

  it("leaves pages without one person's data untagged", async () => {
    for (const src of ["/top", "/top/rust", "/guides", "/terms", "/wrapped"]) {
      const tags = await tagsFor(src);
      expect(tags.vercel, src).toBeNull();
      expect(tags.netlify, src).toBeNull();
    }
  });

  it("tags every page listing players, so hiding one purges them", async () => {
    vi.mocked(revalidateTag).mockClear();
    invalidateBoardPages();
    const [purged, options] = vi.mocked(revalidateTag).mock.calls[0];
    expect(options).toEqual({ expire: 0 });
    for (const src of [
      "/",
      "/leaderboard",
      "/leaderboard?period=week&country=IN",
      "/leaderboard/places",
      "/compare",
    ]) {
      const tags = await tagsFor(src);
      expect(tags.vercel, src).toBe(purged);
      expect(tags.netlify, src).toBe(purged);
    }
  });

  it("tags the cached 404, redirect and HEAD responses too", async () => {
    const missing = await tagsFor(
      "/u/octocat",
      new Response("gone", { status: 404 })
    );
    expect(missing.vercel).toBe(publicProfileTag("octocat"));

    const moved = await tagsFor(
      "/u/OctoCat",
      new Response(null, {
        status: 308,
        headers: { location: "https://devtrack.live/u/octocat?_pub=1" },
      })
    );
    expect(moved.vercel).toBe(publicProfileTag("octocat"));

    vi.mocked(fetch).mockResolvedValue(okPage());
    const head = await HEAD(
      new NextRequest(
        `https://devtrack.live/api/public-page?src=${encodeURIComponent("/u/octocat")}`,
        { method: "HEAD" }
      )
    );
    expect(head.headers.get("vercel-cache-tag")).toBe(
      publicProfileTag("octocat")
    );
  });

  it("decodes an escaped login before tagging it", async () => {
    const tags = await tagsFor("/u/%6Fctocat?tab=x");
    expect(tags.vercel).toBe(publicProfileTag("octocat"));
  });

  it("doesn't tag a response that isn't cached", async () => {
    const tags = await tagsFor(
      "/u/octocat",
      new Response("boom", { status: 500 })
    );
    expect(tags.vercel).toBeNull();
  });
});
