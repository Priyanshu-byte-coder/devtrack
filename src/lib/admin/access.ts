/**
 * Who may open /admin: the GitHub account ids in ADMIN_GITHUB_IDS, separated
 * by commas. Ids, not usernames, because a username can be given up and then
 * registered by someone else. Unset means nobody, and one malformed entry
 * means nobody too, so a typo never lets the wrong person in.
 *
 * Also runs in the proxy: keep it free of server-only imports.
 */
export function adminIds(
  value: string | undefined = process.env.ADMIN_GITHUB_IDS
): ReadonlySet<string> {
  const ids = (value ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return new Set(ids.every((id) => /^[1-9]\d{0,19}$/.test(id)) ? ids : []);
}

export function isAdminId(githubId: unknown): githubId is string {
  return typeof githubId === "string" && adminIds().has(githubId);
}

/** Sessions last 30 days; the panel asks for GitHub again after one. */
const ADMIN_SIGN_IN_MS = 24 * 60 * 60 * 1000;

export const isRecentSignIn = (signedInAt: unknown) =>
  typeof signedInAt === "number" && Date.now() - signedInAt < ADMIN_SIGN_IN_MS;

/**
 * An admin who signed in with GitHub within the last day. Takes the session
 * or its token. A session from before sign-in times were kept is too old.
 */
export function isFreshAdmin<
  T extends { githubId?: unknown; signedInAt?: unknown },
>(session: T | null | undefined): session is T & { githubId: string } {
  return isAdminId(session?.githubId) && isRecentSignIn(session?.signedInAt);
}
