/**
 * Netlify's CDN builds its cache key from the path plus only the query
 * parameters named in `Netlify-Vary`, and the Next.js runtime lists just
 * `__nextDataReq` and `_rsc` there. A shared-cacheable response whose body
 * depends on its query string (`/api/badge/commits?user=…`,
 * `/api/wrapped/og?username=…`) was therefore stored once and served to
 * everyone: every README badge, profile share card and Year in Code card
 * showed whichever user was requested first (2026-12-13).
 *
 * `query=a|b` varies the cache on just those parameters; anything else a
 * caller appends hits the same entry instead of running the function again.
 * The runtime merges a route's own `Netlify-Vary` into the one it writes
 * (opennextjs-netlify #410), so routes only have to send this header.
 *
 * Send it with every response that sets `s-maxage` (or a `public` max-age)
 * and reads `searchParams`, naming every parameter it reads. Pages served through the proxy's public-page
 * rewrite don't need it: their path and query are encoded in the path.
 */
export function varyOnQuery(...params: string[]) {
  return { "Netlify-Vary": `query=${params.join("|")}` };
}

/** Every query parameter. Prefer varyOnQuery for anything public. */
export const VARY_ON_QUERY = { "Netlify-Vary": "query" } as const;
