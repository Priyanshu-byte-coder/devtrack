/**
 * CDN caching for public pages seen by signed-out visitors.
 *
 * Every page used to render on every request: the root layout reads the CSP
 * nonce, the locale cookie and Accept-Language, and most public pages read
 * the session. Profiles, the landing page and share cards used most of the
 * Hobby plan's Active CPU, largely on crawlers and first visits.
 *
 * The proxy rewrites a signed-out, default-locale request for one of these
 * pages to PUBLIC_PAGE_ROUTE, which renders the page without cookies and
 * returns it cacheable (Next marks pages themselves `private`, which Vercel
 * won't cache). The rewritten URL is the cache key, so that copy is kept
 * apart from signed-in and other-language views: Vercel's cache key ignores
 * cookies, and those requests aren't rewritten. The cached HTML and its CSP
 * header (with the nonce they share) are stored together, the accepted
 * trade-off on these pages: the nonce repeats for the cache lifetime.
 */

import { defaultLocale } from "@/i18n/config";
import { detectLocale } from "@/i18n/detection";

/** Route handler that serves the cacheable copy. */
export const PUBLIC_PAGE_ROUTE = "/api/public-page";
/** Its query parameter naming the page (path and query) to serve. */
export const PUBLIC_PAGE_SOURCE_PARAM = "src";
/** Marks the handler's own render request so the proxy doesn't send it back. */
export const PUBLIC_CACHE_PARAM = "_pub";

/**
 * The page goes in the rewritten URL's path, not only its query: Netlify's
 * CDN builds its cache key from the path plus the query parameters its
 * Next.js runtime lists in Netlify-Vary (`__nextDataReq`, `_rsc`), so with
 * the page in `?src=` alone every public page shared one cache entry and
 * devtrack.live served whichever page rendered first (2026-12-09).
 */
export function publicPageKey(source: string): string {
  return Buffer.from(source, "utf8").toString("base64url");
}

/** The page a key names, or null when the key isn't one we made. */
export function publicPageSourceFromKey(key: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(key)) return null;
  const source = Buffer.from(key, "base64url").toString("utf8");
  // Decoding is lenient, so only accept a key that round-trips exactly.
  if (!source.startsWith("/") || publicPageKey(source) !== key) return null;
  return source;
}

/** Where the proxy sends a signed-out request for `source` (path + query). */
export function publicPageRewritePath(source: string): string {
  return `${PUBLIC_PAGE_ROUTE}/${publicPageKey(source)}`;
}

/** The query parameters each cacheable page reads. Others show nothing new. */
const PAGE_PARAMS: Array<[RegExp, string[]]> = [
  [/^\/u\/[^/]+$/, ["card", "scorePeriod"]],
  [
    /^\/leaderboard(?:\/places)?$/,
    [
      "tab",
      "lang",
      "period",
      "view",
      "country",
      "region",
      "city",
      "college",
      "scope",
      "board",
      "by",
    ],
  ],
  [/^\/compare$/, ["vs"]],
  [/^\/wrapped$/, ["year"]],
];

/**
 * The page a request is cached as: its path and only the parameters that page
 * reads, in a fixed order, so junk parameters can't force a fresh render.
 * A page that starts reading a new parameter must list it above.
 */
export function publicPageSource(
  pathname: string,
  searchParams: URLSearchParams
): string {
  const names = PAGE_PARAMS.find(([path]) => path.test(pathname))?.[1] ?? [];
  const query = new URLSearchParams();
  for (const name of names) {
    const value = searchParams.get(name);
    if (value !== null) query.set(name, value);
  }
  return query.size ? `${pathname}?${query}` : pathname;
}

/**
 * The CDN keeps a page an hour, then serves it stale once while it
 * refreshes. The stats on these pages change about daily, and every render
 * costs Active CPU on the Hobby plan, so a crawler and the visitors after it
 * share one render. Browsers don't keep it: a visitor who signs in must see
 * their own view on the next load.
 */
export const PUBLIC_CDN_CACHE_CONTROL =
  "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400";

/** Guides and legal pages change only when we deploy, which empties the cache anyway. */
const STATIC_CDN_CACHE_CONTROL =
  "public, max-age=0, s-maxage=86400, stale-while-revalidate=604800";

/**
 * Profiles and the /top boards: ranks move once a day with the nightly
 * snapshot, and guest data is cached for 6 hours on our side too. Crawlers
 * sweep these by the hundred, so each render should serve them for hours.
 */
const PROFILE_CDN_CACHE_CONTROL =
  "public, max-age=0, s-maxage=21600, stale-while-revalidate=86400";

/**
 * Guest profiles: GitHub users who aren't on DevTrack. The /top boards link
 * about 1,300 of them and crawlers walk every one, so with the 6-hour profile
 * lifetime each bot that came back re-rendered the page (GitHub fetch plus a
 * full render), most of the site's Active CPU. Their numbers are public "where
 * would they rank" estimates, so a week is fresh enough.
 */
export const GUEST_CDN_CACHE_CONTROL =
  "public, max-age=0, s-maxage=604800, stale-while-revalidate=2592000";

/** Marker GuestProfileView renders, so the cache route can keep it longer. */
export const GUEST_PROFILE_MARKER = "data-guest-profile";

/**
 * A "GitHub is busy" page: worth sharing between a burst of visitors, never
 * worth keeping once GitHub has recovered.
 */
export const BUSY_CDN_CACHE_CONTROL = "public, max-age=0, s-maxage=120";

/**
 * Marker GitHubBusy (and the landing hi-score board when its scores can't
 * load) renders, so the cache route can spot a degraded page.
 */
export const GITHUB_BUSY_MARKER = "data-github-busy";

const STATIC_PATHS: RegExp[] = [
  /^\/guides(?:\/[^/]+)?$/,
  /^\/(?:terms|privacy-policy|sponsor|api-docs|guidelines)$/,
];
const PROFILE_PATHS: RegExp[] = [/^\/u\/[^/]+$/, /^\/top(?:\/.+)?$/];

/** How long the CDN may keep a signed-out page at this path. */
export function cdnCacheControlFor(pathname: string): string {
  if (STATIC_PATHS.some((p) => p.test(pathname)))
    return STATIC_CDN_CACHE_CONTROL;
  if (PROFILE_PATHS.some((p) => p.test(pathname)))
    return PROFILE_CDN_CACHE_CONTROL;
  return PUBLIC_CDN_CACHE_CONTROL;
}

const CACHEABLE_PATHS: RegExp[] = [
  /^\/$/,
  /^\/leaderboard(?:\/places)?$/,
  /^\/top(?:\/[^/]+)?$/,
  // Country boards sit a level below the language boards (/top/<language>).
  /^\/top\/country\/[^/]+$/,
  /^\/u\/[^/]+$/,
  /^\/compare(?:\/[^/]+)?$/,
  /^\/guides(?:\/[^/]+)?$/,
  /^\/(?:terms|privacy-policy|sponsor|api-docs|guidelines)$/,
  // Signed-out Year in Code is the public landing; signed in, the recap.
  /^\/wrapped$/,
];

// NextAuth splits large sessions into `<name>.0`, `<name>.1`, ...
const SESSION_COOKIE = /^(?:__Secure-)?next-auth\.session-token(?:\.\d+)?$/;

export interface PublicCacheRequest {
  method: string;
  pathname: string;
  /** The cache handler's own render request (lib/public-page-render-auth). */
  internalRender: boolean;
  cookieNames: string[];
  localeCookie: string | undefined;
  headers: Headers;
}

/**
 * Production only. Preview deployments sit behind Vercel's deployment
 * protection, which the handler's cookie-less render request can't pass,
 * and local and test runs have no CDN to gain from. Hosts other than Vercel
 * opt in with PUBLIC_PAGE_CACHE=on.
 */
export function publicPageCacheEnabled(): boolean {
  return (
    process.env.VERCEL_ENV === "production" ||
    process.env.PUBLIC_PAGE_CACHE === "on"
  );
}

export function isCacheablePath(pathname: string): boolean {
  return CACHEABLE_PATHS.some((p) => p.test(pathname));
}

export function isPublicCacheable(req: PublicCacheRequest): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  if (!isCacheablePath(req.pathname)) return false;
  // The handler's render request: sending it back would loop.
  if (req.internalRender) return false;
  // Client navigations fetch RSC payloads keyed on router state; leave them.
  // Next takes its own headers off before the proxy runs, so what gives them
  // away is that a script asks, not the address bar. Answered with the cached
  // HTML, every click on a link reloaded the whole page.
  if (
    req.headers.has("rsc") ||
    req.headers.has("next-router-prefetch") ||
    req.headers.get("sec-fetch-dest") === "empty"
  )
    return false;
  if (req.headers.has("authorization")) return false;
  if (req.cookieNames.some((name) => SESSION_COOKIE.test(name))) return false;
  const { locale } = detectLocale({
    cookieLocale: req.localeCookie,
    acceptLanguage: req.headers.get("accept-language"),
  });
  return locale === defaultLocale;
}
