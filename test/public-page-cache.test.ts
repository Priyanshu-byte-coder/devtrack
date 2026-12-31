import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PUBLIC_CDN_CACHE_CONTROL,
  cdnCacheControlFor,
  isCacheablePath,
  isPublicCacheable,
  publicPageSource,
  type PublicCacheRequest,
} from "@/lib/public-page-cache";

function req(overrides: Partial<PublicCacheRequest> = {}): PublicCacheRequest {
  return {
    method: "GET",
    pathname: "/u/octocat",
    internalRender: false,
    cookieNames: [],
    localeCookie: undefined,
    headers: new Headers(),
    ...overrides,
  };
}

/** Every page route under src/app/top, with each [param] segment filled in. */
function topBoardRoutes(
  dir = join(__dirname, "..", "src", "app", "top"),
  route = "/top"
): string[] {
  const routes: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && /^page\.[jt]sx?$/.test(entry.name))
      routes.push(route);
    if (entry.isDirectory()) {
      const segment = /^\[.+\]$/.test(entry.name) ? "example" : entry.name;
      routes.push(
        ...topBoardRoutes(join(dir, entry.name), `${route}/${segment}`)
      );
    }
  }
  return routes;
}

describe("isPublicCacheable", () => {
  it("caches signed-out views of public pages", () => {
    for (const pathname of [
      "/",
      "/leaderboard",
      "/leaderboard/places",
      "/top",
      "/top/rust",
      "/top/country/india",
      "/u/octocat",
      "/compare",
      "/compare/a-vs-b",
      "/guides",
      "/guides/github-leaderboard",
      "/terms",
      "/wrapped",
    ])
      expect(isPublicCacheable(req({ pathname })), pathname).toBe(true);
  });

  it("never caches for a signed-in visitor", () => {
    for (const name of [
      "next-auth.session-token",
      "__Secure-next-auth.session-token",
      "__Secure-next-auth.session-token.0",
    ])
      expect(isPublicCacheable(req({ cookieNames: ["_clck", name] }))).toBe(
        false
      );
  });

  it("caches visitors with only analytics cookies", () => {
    expect(isPublicCacheable(req({ cookieNames: ["_clck", "_clsk"] }))).toBe(
      true
    );
  });

  it("leaves the router's own requests to the page", () => {
    const from = (dest: string) =>
      isPublicCacheable(
        req({ headers: new Headers({ "sec-fetch-dest": dest }) })
      );
    expect(from("empty")).toBe(false);
    expect(from("document")).toBe(true);
  });

  it("leaves other languages to render per request", () => {
    expect(isPublicCacheable(req({ localeCookie: "es" }))).toBe(false);
    expect(
      isPublicCacheable(
        req({ headers: new Headers({ "accept-language": "es-ES,es;q=0.9" }) })
      )
    ).toBe(false);
    expect(
      isPublicCacheable(
        req({ headers: new Headers({ "accept-language": "en-US,en;q=0.9" }) })
      )
    ).toBe(true);
  });

  it("skips private pages, non-GET requests, RSC fetches and auth headers", () => {
    expect(isPublicCacheable(req({ pathname: "/dashboard" }))).toBe(false);
    expect(isPublicCacheable(req({ pathname: "/claim" }))).toBe(false);
    expect(isPublicCacheable(req({ pathname: "/u/octocat/feed.xml" }))).toBe(
      false
    );
    expect(isPublicCacheable(req({ method: "POST" }))).toBe(false);
    expect(isPublicCacheable(req({ headers: new Headers({ rsc: "1" }) }))).toBe(
      false
    );
    expect(
      isPublicCacheable(
        req({ headers: new Headers({ authorization: "Bearer x" }) })
      )
    ).toBe(false);
  });

  it("doesn't rewrite the handler's own render request", () => {
    expect(isPublicCacheable(req({ internalRender: true }))).toBe(false);
  });
});

describe("publicPageSource", () => {
  const source = (pathname: string, query: string) =>
    publicPageSource(pathname, new URLSearchParams(query));

  it("drops parameters the page doesn't read", () => {
    for (const pathname of ["/", "/u/octocat", "/top/python", "/guides"])
      expect(source(pathname, "zz=1&_pub=1&utm_source=x")).toBe(pathname);
  });

  it("keeps the ones it does, in one order", () => {
    expect(source("/leaderboard", "period=week&zz=1&lang=Go")).toBe(
      "/leaderboard?lang=Go&period=week"
    );
    expect(source("/u/octocat", "scorePeriod=30d&card=x")).toBe(
      "/u/octocat?card=x&scorePeriod=30d"
    );
    expect(source("/compare", "vs=octocat")).toBe("/compare?vs=octocat");
    expect(source("/wrapped", "year=2025")).toBe("/wrapped?year=2025");
  });
});

describe("isCacheablePath", () => {
  it("covers every /top board, however deep its route sits", () => {
    const routes = topBoardRoutes();
    expect(routes).toContain("/top/country/example");
    for (const pathname of routes)
      expect(isCacheablePath(pathname), pathname).toBe(true);
  });

  it("doesn't reach below a board", () => {
    for (const pathname of ["/top/rust/extra", "/top/country/india/extra"])
      expect(isCacheablePath(pathname), pathname).toBe(false);
  });
});

describe("cdnCacheControlFor", () => {
  it("keeps pages for as long as their data stays the same", () => {
    expect(cdnCacheControlFor("/terms")).toContain("s-maxage=86400");
    expect(cdnCacheControlFor("/guides/github-streak")).toContain(
      "s-maxage=86400"
    );
    expect(cdnCacheControlFor("/u/octocat")).toContain("s-maxage=21600");
    expect(cdnCacheControlFor("/top/rust")).toContain("s-maxage=21600");
    expect(cdnCacheControlFor("/top/country/india")).toContain(
      "s-maxage=21600"
    );
    expect(cdnCacheControlFor("/leaderboard")).toBe(PUBLIC_CDN_CACHE_CONTROL);
    expect(cdnCacheControlFor("/")).toBe(PUBLIC_CDN_CACHE_CONTROL);
  });
});
