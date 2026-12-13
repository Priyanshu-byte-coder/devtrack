import "server-only";

/**
 * GitHub avatars as data URIs, for SVGs that GitHub's image proxy renders
 * with `img-src data:` (an external <image> would be blocked).
 *
 * Avatars change rarely, so the fetch is cached for a week; a slow or failed
 * fetch returns null and the card draws a lettered tile instead.
 */
const WEEK_SECONDS = 7 * 24 * 60 * 60;
const MAX_BYTES = 48 * 1024;
const TIMEOUT_MS = 2500;

export async function avatarDataUri(
  login: string,
  size: number
): Promise<string | null> {
  // github.com/<login>.png redirects to the real avatar; the bare
  // avatars.githubusercontent.com/<login> form returns a placeholder for orgs.
  const url = `https://github.com/${encodeURIComponent(login)}.png?size=${size}`;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: WEEK_SECONDS },
    });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!/^image\/(png|jpeg|gif|webp)$/.test(type)) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_BYTES) return null;
    return `data:${type};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

/** Avatars for many logins at once; missing ones map to null. */
export async function avatarDataUris(
  logins: string[],
  size: number
): Promise<Record<string, string | null>> {
  const entries = await Promise.all(
    logins.map(
      async (login) => [login, await avatarDataUri(login, size)] as const
    )
  );
  return Object.fromEntries(entries);
}
