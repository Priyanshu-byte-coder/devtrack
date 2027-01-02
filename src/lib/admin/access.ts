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
