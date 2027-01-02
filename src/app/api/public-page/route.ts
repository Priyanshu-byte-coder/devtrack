/**
 * Serves a public page to signed-out visitors from Vercel's CDN.
 *
 * Next marks every dynamically rendered page `private, no-store`, and
 * Vercel won't cache a response marked private even when told to. A route
 * handler sets its own Cache-Control, so the proxy rewrites signed-out
 * page requests here (see lib/public-page-cache.ts). On a cache miss this
 * renders the page once, without cookies, and hands it back cacheable; on a
 * hit, neither this handler nor the page runs.
 */

import type { NextRequest } from "next/server";
import {
  BUSY_CDN_CACHE_CONTROL,
  GITHUB_BUSY_MARKER,
  GUEST_CDN_CACHE_CONTROL,
  GUEST_PROFILE_MARKER,
  PUBLIC_CACHE_PARAM,
  PUBLIC_PAGE_SOURCE_PARAM,
  cdnCacheControlFor,
  isCacheablePath,
} from "@/lib/public-page-cache";
import {
  INTERNAL_RENDER_HEADER,
  internalRenderToken,
} from "@/lib/public-page-render-auth";
import { parseDuelSlug } from "@/lib/duel";
import {
  BOARD_PAGES_TAG,
  profileCacheTagHeaders,
} from "@/lib/public-profile-tags";
import { isValidGitHubUsername } from "@/lib/validate-github-username";

export const dynamic = "force-dynamic";

/**
 * What React streams in place of a part whose render threw. The status was
 * sent before that, so it still says 200. Next's own signals (not found,
 * client-only parts) use words here; an error has a number.
 */
const FAILED_RENDER = /data-dgst="\d+(?:@E\d+)?"/;

/**
 * The site this renders from. Never taken from the request alone: the fetch
 * below may only go to devtrack.live, or to a host named in configuration.
 * PUBLIC_PAGE_RENDER_HOST lets a second production copy (e.g. the Netlify
 * project, devtrack-984.netlify.app) render its own pages, along with its
 * per-deploy addresses (<deploy id>--devtrack-984.netlify.app). Rendering
 * from devtrack.live there would serve another build's HTML, whose CSS and
 * JS files don't exist on that deploy.
 */
const DEFAULT_ORIGIN = "https://devtrack.live";

function renderOrigin(req: NextRequest): string {
  const allowed = process.env.PUBLIC_PAGE_RENDER_HOST?.trim().toLowerCase();
  const host = req.nextUrl.host.toLowerCase();
  if (
    allowed &&
    (host === allowed ||
      (host.endsWith(`--${allowed}`) &&
        /^[a-z0-9]+$/.test(host.slice(0, -`--${allowed}`.length))))
  ) {
    return `https://${host}`;
  }
  return DEFAULT_ORIGIN;
}

/** Headers worth keeping from the rendered page. Set-Cookie never is. */
const PASS_THROUGH = [
  "content-type",
  "content-security-policy",
  "content-language",
  "link",
  "x-robots-tag",
];

/**
 * The checked path and query, rebuilt piece by piece and escaped, so nothing
 * from the request can change which URL is fetched beyond those values.
 */
function encodedPath(url: URL): string {
  return url.pathname
    .split("/")
    .slice(1)
    .map((segment) => encodeURIComponent(decodeURIComponent(segment)))
    .join("/");
}

function encodedQuery(url: URL): string {
  return [...url.searchParams]
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(value)}`
    )
    .join("&");
}

/**
 * The people a page shows. A profile or duel is kept for hours (a guest
 * profile for a week), and a CDN hit never reaches the visibility check, so
 * without a tag making a profile private, hiding a widget or deleting the
 * account left the old page up until it expired.
 */
function pageLogins(pathname: string): string[] {
  const [, section, slug] = pathname.split("/");
  let logins: string[] = [];
  try {
    if (section === "u") logins = [decodeURIComponent(slug)];
    if (section === "compare" && slug)
      logins = parseDuelSlug(slug, isValidGitHubUsername) ?? [];
  } catch {
    return [];
  }
  return logins.filter(isValidGitHubUsername);
}

/** Pages that list players from the saved leaderboards. */
const BOARD_PAGES = /^\/(?:leaderboard(?:\/places)?|compare)?$/;

function notFound() {
  return new Response("Not found", {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(req: NextRequest) {
  const ORIGIN = renderOrigin(req);
  const source = req.nextUrl.searchParams.get(PUBLIC_PAGE_SOURCE_PARAM);
  if (!source?.startsWith("/")) return notFound();
  let target: URL;
  try {
    target = new URL(source, ORIGIN);
  } catch {
    return notFound();
  }
  // Only this site's own public pages: never a fetch the caller steers.
  if (target.origin !== ORIGIN || !isCacheablePath(target.pathname))
    return notFound();
  // The marker and header keep the proxy from sending this request back here.
  target.searchParams.set(PUBLIC_CACHE_PARAM, "1");
  let pageUrl: string;
  try {
    pageUrl = `${ORIGIN}/${encodedPath(target)}?${encodedQuery(target)}`;
  } catch {
    // A malformed %-escape in the path.
    return notFound();
  }

  const renderHeaders: Record<string, string> = {
    accept: "text/html",
    "accept-language": "en",
  };
  const token = internalRenderToken();
  if (token) renderHeaders[INTERNAL_RENDER_HEADER] = token;

  let page: Response;
  let body: string;
  try {
    page = await fetch(pageUrl, {
      redirect: "manual",
      cache: "no-store",
      headers: renderHeaders,
    });
    // Read the body here too: the render can drop the connection halfway
    // ("TypeError: terminated"), which must be a 502, not a crash.
    body = await page.text();
  } catch {
    return new Response("Page unavailable", {
      status: 502,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const headers = new Headers();
  for (const name of PASS_THROUGH) {
    const value = page.headers.get(name);
    if (value) headers.set(name, value);
  }
  const location = page.headers.get("location");
  if (location) {
    const next = new URL(location, target);
    next.searchParams.delete(PUBLIC_CACHE_PARAM);
    headers.set(
      "location",
      next.origin === target.origin ? next.pathname + next.search : next.href
    );
  }
  // Errors aren't cached, so a failed render can't stick for everyone, and a
  // "GitHub is busy" page is kept only briefly.
  const cacheable =
    (page.status === 200 ||
      page.status === 404 ||
      (page.status >= 301 && page.status <= 308)) &&
    !FAILED_RENDER.test(body);
  const cacheControl = !cacheable
    ? "no-store"
    : body.includes(GITHUB_BUSY_MARKER)
      ? BUSY_CDN_CACHE_CONTROL
      : body.includes(GUEST_PROFILE_MARKER)
        ? GUEST_CDN_CACHE_CONTROL
        : cdnCacheControlFor(target.pathname);
  headers.set("Cache-Control", cacheControl);
  // Netlify's CDN ignores Cache-Control on function responses and only caches
  // what carries its own header. Vercel ignores this one. "durable" stores the
  // page in Netlify's shared cache, so one render serves every edge node
  // instead of each node rendering (and billing) its own copy.
  headers.set(
    "Netlify-CDN-Cache-Control",
    cacheable ? `${cacheControl},durable` : cacheControl
  );
  if (cacheable) {
    const tags = profileCacheTagHeaders(
      pageLogins(target.pathname),
      BOARD_PAGES.test(target.pathname) ? [BOARD_PAGES_TAG] : []
    );
    for (const [name, value] of Object.entries(tags)) headers.set(name, value);
  }

  return new Response(req.method === "HEAD" ? null : body, {
    status: page.status,
    headers,
  });
}

export { GET as HEAD };
