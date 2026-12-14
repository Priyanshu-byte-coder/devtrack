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

/** Statuses that will not change on a retry: the account has no avatar. */
const NO_AVATAR_STATUSES = new Set([404, 410]);

interface AvatarResult {
  uri: string | null;
  /**
   * True when the avatar is missing only for now (timeout, network error,
   * GitHub 5xx or rate limit), so a card drawn without it should not be
   * cached as if it were complete.
   */
  transient: boolean;
}

async function fetchAvatar(login: string, size: number): Promise<AvatarResult> {
  // github.com/<login>.png redirects to the real avatar; the bare
  // avatars.githubusercontent.com/<login> form returns a placeholder for orgs.
  const url = `https://github.com/${encodeURIComponent(login)}.png?size=${size}`;
  const missing = (transient: boolean): AvatarResult => ({
    uri: null,
    transient,
  });
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: WEEK_SECONDS },
    });
    if (!res.ok) return missing(!NO_AVATAR_STATUSES.has(res.status));
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!/^image\/(png|jpeg|gif|webp)$/.test(type)) return missing(false);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_BYTES) return missing(false);
    return {
      uri: `data:${type};base64,${bytes.toString("base64")}`,
      transient: false,
    };
  } catch {
    return missing(true);
  }
}

export async function avatarDataUri(
  login: string,
  size: number
): Promise<string | null> {
  return (await fetchAvatar(login, size)).uri;
}

export interface AvatarDataUris {
  /** Data URI per login; missing ones map to null. */
  uris: Record<string, string | null>;
  /** True when any avatar is missing only because its fetch failed for now. */
  incomplete: boolean;
}

/** Avatars for many logins at once. */
export async function avatarDataUris(
  logins: string[],
  size: number
): Promise<AvatarDataUris> {
  const results = await Promise.all(
    logins.map(
      async (login) => [login, await fetchAvatar(login, size)] as const
    )
  );
  return {
    uris: Object.fromEntries(results.map(([login, r]) => [login, r.uri])),
    incomplete: results.some(([, r]) => r.transient),
  };
}
