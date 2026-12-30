import type { GitHubRateLimitDetails } from "@/lib/github-rate-limit";

/** The error code `githubRateLimitResponse` sends. It is never shown as is. */
export const GITHUB_RATE_LIMITED: GitHubRateLimitDetails["code"] =
  "GITHUB_RATE_LIMITED";

/**
 * Reads the body `githubRateLimitResponse` sends with its 429. Returns null
 * for any other body, such as the app's own request limits.
 */
export function parseGitHubRateLimit(
  body: unknown
): { resetAt: Date | null } | null {
  if (!body || typeof body !== "object") return null;
  const { error, rateLimit } = body as {
    error?: unknown;
    rateLimit?: { resetAt?: unknown } | null;
  };
  if (error !== GITHUB_RATE_LIMITED) return null;

  const raw = rateLimit?.resetAt;
  const resetAt = typeof raw === "string" ? new Date(raw) : null;
  return {
    resetAt: resetAt && Number.isFinite(resetAt.getTime()) ? resetAt : null,
  };
}
