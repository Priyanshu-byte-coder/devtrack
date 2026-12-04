export const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // normal cache
export const AI_FAILURE_CACHE_TTL_MS = 10 * 60 * 1000; // short retry backoff

/**
 * Computes the cache TTL (in milliseconds) for a generated AI insights row.
 * Uses a short backoff when an expected Groq weekly summary fails or returns
 * blank so a transient provider error does not hide the summary for 24 hours.
 */
export function getInsightCacheTtlMs({
  expectsAiSummary,
  aiSummary,
}: {
  expectsAiSummary: boolean;
  aiSummary: string | null;
}): number {
  return expectsAiSummary && aiSummary === null
    ? AI_FAILURE_CACHE_TTL_MS
    : CACHE_TTL_MS;
}
