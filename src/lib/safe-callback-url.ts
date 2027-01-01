/**
 * Where to send someone after they sign in, taken from a `callbackUrl`
 * query parameter. Only a page on this site counts: anything else (another
 * origin, `//evil.example`, an API or auth route, junk) gives `fallback`, so
 * the parameter can't be used as an open redirect.
 *
 * NextAuth hands back absolute URLs (`https://devtrack.live/wrapped`), our own
 * links pass paths (`/wrapped?year=2026`); both come out as a path.
 */
export function safeCallbackPath(
  value: string | null | undefined,
  origin: string,
  fallback = "/dashboard"
): string {
  if (!value) return fallback;
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return fallback;
  }
  if (url.origin !== new URL(origin).origin) return fallback;
  // "/x/..//evil.example" resolves to a path a browser reads as another site.
  if (url.pathname.startsWith("//")) return fallback;
  if (/^\/(api|auth)(\/|$)/.test(url.pathname)) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
