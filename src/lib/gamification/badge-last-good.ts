import { getCachedData, setCachedData } from "@/lib/redis-cache-helper";

/**
 * The last badge we drew successfully for a member, kept so a GitHub rate
 * limit doesn't turn a README badge into a broken image.
 *
 * Each deploy empties the CDN, and the first wave of badge requests can use
 * up GitHub's search quota for a minute. During that minute we serve the
 * member's previous badge instead of an error.
 */
export type LastGoodBadgeKind = "commits" | "streak";

// A week covers a quiet spell of README views; older badges just fall back
// to the "too many requests" message.
const LAST_GOOD_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Short CDN and browser lifetime for a stale or rate-limited badge. */
export const RATE_LIMITED_BADGE_CACHE_CONTROL =
  "public, max-age=60, s-maxage=60";

function key(kind: LastGoodBadgeKind, username: string): string {
  return `badge:last-good:v1:${kind}:${username.toLowerCase()}`;
}

export async function getLastGoodBadge(
  kind: LastGoodBadgeKind,
  username: string
): Promise<string | null> {
  const svg = await getCachedData<string>(key(kind, username));
  return typeof svg === "string" && svg.startsWith("<svg") ? svg : null;
}

export async function setLastGoodBadge(
  kind: LastGoodBadgeKind,
  username: string,
  svg: string
): Promise<void> {
  await setCachedData(key(kind, username), svg, LAST_GOOD_TTL_SECONDS);
}
