/**
 * Environment variables that move DevTrack onto a live integration: a
 * GitHub token or App, an AI provider, Redis, email, or a secret that
 * unlocks a route. CI's test job sets none of them.
 *
 * test/setup.ts clears them before every test file, so a contributor's shell
 * cannot change which code path a test exercises. GitHub Codespaces, for
 * example, exports GITHUB_TOKEN, which sent public profiles down the GraphQL
 * path their tests do not stub. A test that needs one sets it with
 * vi.stubEnv.
 */
export const ISOLATED_ENV = [
  "GITHUB_TOKEN",
  "GITHUB_APP_ID",
  "GITHUB_APP_PRIVATE_KEY",
  "GITHUB_APP_INSTALLATION_ID",
  "GITHUB_WEBHOOK_SECRET",
  "GROQ_API_KEY",
  "GROQ_MODEL",
  "ANTHROPIC_API_KEY",
  "GEMINI_API_KEY",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "RESEND_API_KEY",
  "ENCRYPTION_KEY",
  "CRON_SECRET",
  "WEBHOOK_DISPATCH_SECRET",
  "DIGEST_UNSUBSCRIBE_SECRET",
  "LEADERBOARD_REBUILD_TOKEN",
  "DEBUG_SECRET",
  "DEVTRACK_DEMO",
  "NEXT_PUBLIC_DEVTRACK_DEMO",
  "PLAYWRIGHT_TEST",
  "PLAYWRIGHT_SERVER_MODE",
] as const;

/**
 * Keys the live evals (test/evals/<feature>/live.test.ts) need. Their
 * describe.skipIf reads them at import, after setup.ts has run, so clearing
 * them unconditionally skipped every live eval. AI_EVAL_LIVE=1 keeps them.
 */
export const LIVE_EVAL_KEYS: ReadonlySet<string> = new Set([
  "GROQ_API_KEY",
  "GROQ_MODEL",
  "ANTHROPIC_API_KEY",
]);

/** The ISOLATED_ENV keys test/setup.ts clears for this run. */
export function isolatedEnvToClear(
  env: Record<string, string | undefined>
): string[] {
  const liveEvals = env.AI_EVAL_LIVE === "1";
  return ISOLATED_ENV.filter((key) => !(liveEvals && LIVE_EVAL_KEYS.has(key)));
}
