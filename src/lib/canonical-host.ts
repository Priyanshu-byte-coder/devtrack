import { isProductionDeploy } from "@/lib/deploy-env";

/** The one public address; other production hosts redirect here. */
const CANONICAL_HOST = (() => {
  try {
    return new URL(process.env.NEXTAUTH_URL ?? "https://devtrack.live").host;
  } catch {
    return "devtrack.live";
  }
})();

/**
 * False on production's other addresses. Each old deploy stays online at its
 * own address with the settings it was built with, such as the admin list.
 */
export function isCanonicalHost(
  host: string | null,
  production = isProductionDeploy()
): boolean {
  return !production || host?.toLowerCase() === CANONICAL_HOST;
}

/**
 * Production is also reachable on the host's own addresses (Vercel's
 * *.vercel.app aliases, Netlify's *.netlify.app and its per-deploy
 * <id>--site.netlify.app permalinks). A second
 * copy of the site splits search signals, can't complete GitHub sign-in
 * (the OAuth callback is tied to the canonical domain), and looks like a
 * clone to phishing filters. Only the production deployment redirects
 * (VERCEL_ENV=production on Vercel, DEPLOY_ENV=production on Netlify);
 * previews are left alone.
 *
 * API routes are never redirected. Scheduled jobs may call the deployment
 * on its host address and don't follow
 * redirects, so redirecting /api/cron/* silently stopped every scheduled job
 * (rank snapshots, goal sync, digests). APIs aren't indexed, so there is
 * nothing to consolidate there anyway.
 */
export function canonicalRedirectUrl(
  host: string,
  pathAndQuery: string,
  production = isProductionDeploy()
): string | null {
  if (!production) return null;
  if (pathAndQuery === "/api" || pathAndQuery.startsWith("/api/")) return null;
  if (host === CANONICAL_HOST) return null;
  if (!host.endsWith(".vercel.app") && !host.endsWith(".netlify.app"))
    return null;
  return `https://${CANONICAL_HOST}${pathAndQuery}`;
}

/**
 * Profiles live at a lowercase login (the canonical URL and the sitemap use
 * it), but links across the site keep the login's own casing. Crawlers
 * followed both, so every profile and its share image rendered twice, each
 * a separate CDN cache entry. Returns the lowercase path to redirect to, or
 * null when the path is already canonical or isn't a profile.
 */
export function lowercaseProfilePath(pathname: string): string | null {
  const match = /^\/u\/([^/]+)(\/.*)?$/.exec(pathname);
  if (!match) return null;
  const login = match[1].toLowerCase();
  if (login === match[1]) return null;
  return `/u/${login}${match[2] ?? ""}`;
}
