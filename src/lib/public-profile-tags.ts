import { revalidateTag } from "next/cache";

/**
 * Cache tag for one user's public profile: the page data, and the CDN copies
 * of their profile and duel pages (api/public-page) and share cards.
 */
export function publicProfileTag(username: string) {
  return `public-profile:${username.trim().toLowerCase()}`;
}

/**
 * CDN cache-tag headers for a response showing these users' profile data, so
 * invalidatePublicProfile() purges the CDN copy too: on Vercel,
 * revalidateTag() also purges CDN entries carrying the tag. Logins must
 * already be valid GitHub usernames (no commas).
 */
export function profileCacheTagHeaders(
  logins: string[]
): Record<string, string> {
  const tags = [
    ...new Set(
      logins
        .map((login) => login.trim())
        .filter(Boolean)
        .map(publicProfileTag)
    ),
  ].join(",");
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
