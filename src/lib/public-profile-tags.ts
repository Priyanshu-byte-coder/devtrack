import { revalidateTag } from "next/cache";

/** Everything built from the rank snapshot; the nightly job drops it. */
export const GAMIFICATION_CACHE_TAG = "gamification";

/**
 * Cache tag for one user's public profile: the page data, and the CDN copies
 * of their profile and duel pages (api/public-page) and share cards.
 */
export function publicProfileTag(username: string) {
  return `public-profile:${username.toLowerCase()}`;
}

/**
 * CDN copies of the pages that list many players: home, the leaderboards and
 * /compare. Apart from the "leaderboard" tag, so sign-ups and the refresh job
 * don't throw these copies away all day.
 */
export const BOARD_PAGES_TAG = "board-pages";

/** Drop those copies at once, after an admin hides or restores a player. */
export function invalidateBoardPages() {
  revalidateTag(BOARD_PAGES_TAG, { expire: 0 });
}

/**
 * CDN cache-tag headers for a response showing these users' profile data, so
 * invalidatePublicProfile() purges the CDN copy too: on Vercel,
 * revalidateTag() also purges CDN entries carrying the tag. Logins must
 * already be valid GitHub usernames (no commas).
 */
export function profileCacheTagHeaders(
  logins: string[],
  extraTags: string[] = []
): Record<string, string> {
  const tags = [...logins.map(publicProfileTag), ...extraTags].join(",");
  if (!tags) return {};
  return { "Vercel-Cache-Tag": tags, "Netlify-Cache-Tag": tags };
}

/**
 * Drop a user's cached public profile immediately, e.g. after they make it
 * private. `expire: 0` deletes rather than marking stale: stale-while-
 * revalidate would serve the old page to one more visitor.
 */
export function invalidatePublicProfile(username: string) {
  revalidateTag(publicProfileTag(username), { expire: 0 });
}
