import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { svgBadgeResponse } from "@/lib/gamification/badge-response";

/**
 * Netlify's CDN ignores the query string unless a response sends
 * `Netlify-Vary: query` (src/lib/cdn-vary.ts). A route that is cached at the
 * CDN and draws its response from the query must send it, or every caller
 * gets the first caller's copy: README badges, profile share cards and the
 * Year in Code card all did (2026-12-13).
 */

const ROOT = join(__dirname, "..", "src", "app");

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return /^(route|opengraph-image)\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Shared-cacheable: an s-maxage, or a public max-age the CDN also honours. */
const CDN_CACHEABLE = /s-maxage|public, max-age/;
const READS_QUERY = /searchParams/;
/** Ways a route can send Netlify-Vary: query. */
const VARIES_ON_QUERY =
  /VARY_ON_QUERY|varyOnQuery|svgBadgeResponse|publicCacheHeaders/;

/** Path-keyed routes: the proxy encodes the page in the path. */
const EXEMPT = new Set(["api/public-page/route.ts"]);

describe("CDN-cached routes that read the query", () => {
  it("vary the CDN cache on the query string", () => {
    const offenders = routeFiles(ROOT)
      .map((path) => ({
        file: relative(ROOT, path).replaceAll("\\", "/"),
        source: readFileSync(path, "utf8"),
      }))
      .filter(({ file }) => !EXEMPT.has(file))
      .filter(
        ({ source }) =>
          CDN_CACHEABLE.test(source) &&
          READS_QUERY.test(source) &&
          !VARIES_ON_QUERY.test(source)
      )
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });

  it("name every parameter a badge reads", () => {
    for (const path of routeFiles(join(ROOT, "api", "badge"))) {
      const source = readFileSync(path, "utf8");
      const read = [
        ...source.matchAll(/(?:searchParams|params)\.get\("(\w+)"\)/g),
      ].map((match) => match[1]);
      const url =
        "http://localhost/" +
        relative(ROOT, path).replaceAll("\\", "/").replace("/route.ts", "");
      const vary = svgBadgeResponse("<svg/>", new NextRequest(url)).headers.get(
        "netlify-vary"
      );
      for (const name of read)
        expect(vary, url).toMatch(new RegExp(`\\b${name}\\b`));
    }
  });

  it("covers the routes that leaked one user's image to everyone", () => {
    const files = routeFiles(ROOT).map((path) =>
      relative(ROOT, path).replaceAll("\\", "/")
    );
    for (const file of [
      "api/wrapped/og/route.tsx",
      "api/og/user/route.tsx",
      "api/badge/commits/route.ts",
      "api/badge/rank/route.ts",
      "api/score-preview/route.ts",
    ]) {
      expect(files).toContain(file);
    }
  });
});
