/**
 * True under `pnpm dev:demo` (scripts/dev-demo.mjs). Demo mode sets
 * GITHUB_ID and GITHUB_SECRET to the placeholder "demo", so GitHub's OAuth
 * page answers a sign-in attempt with a 404; pages use this to show a notice
 * in place of a sign-in button that cannot work.
 *
 * NEXT_PUBLIC_ so client components can read it too. Next inlines the value
 * at build time, so a production build, which never sets it, always gets false.
 */
export function isDemoMode(): boolean {
  return process.env.NEXT_PUBLIC_DEVTRACK_DEMO === "true";
}
