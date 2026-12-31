import { safeCallbackPath } from "@/lib/safe-callback-url";

// Our own links pass paths, so any origin will do to check them against.
const ANY_ORIGIN = "http://localhost";

/**
 * A link to the sign-in page that brings people back to `returnTo`
 * afterwards. Anything but a page on this site falls back to the dashboard.
 *
 * `error` is a code the sign-in page explains. Pass `origin` when `returnTo`
 * comes from NextAuth, which uses absolute URLs.
 */
export function signInHref(
  returnTo: string | null | undefined,
  { error, origin = ANY_ORIGIN }: { error?: string; origin?: string } = {}
): string {
  const query = `callbackUrl=${encodeURIComponent(safeCallbackPath(returnTo, origin))}`;
  return `/auth/signin?${error ? `error=${error}&` : ""}${query}`;
}

/** Where the header's sign-in button returns to from a public page. */
export function signInReturnPath(pathname: string): string {
  if (pathname === "/" || pathname === "/login-required") return "/dashboard";
  // On someone's profile: /claim ends on the visitor's own.
  if (pathname.startsWith("/u/")) return "/claim";
  return pathname;
}
