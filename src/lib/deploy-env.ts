/**
 * Whether this is the live production deployment, on any host.
 *
 * Vercel sets VERCEL_ENV=production. Netlify only exposes CONTEXT during the
 * build, so the Netlify site sets DEPLOY_ENV=production in its environment
 * variables instead. Previews, forks and local runs match neither and stay
 * quiet (no analytics, no search-engine pings).
 */
export function isProductionDeploy(): boolean {
  return (
    process.env.VERCEL_ENV === "production" ||
    process.env.DEPLOY_ENV === "production"
  );
}
