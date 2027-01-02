import { safeCallbackPath } from "@/lib/safe-callback-url";

/**
 * Checks for short links, shared by the "New link" form and its API. Client
 * safe. The campaign_links table repeats the important ones.
 */
export const LINK_CODE = /^[a-z0-9][a-z0-9-]{2,31}$/;
export const LINK_TAG = /^[a-z0-9][a-z0-9._-]{0,39}$/;
export const NAME_MAX = 80;
export const NOTE_MAX = 200;
export const DESTINATION_MAX = 300;

/** A type, not an interface, so it fits the database's Json argument. */
export type LinkInput = {
  name: string;
  /** Path on this site, without UTM tags. */
  destination: string;
  source: string;
  medium: string;
  campaign: string;
  code: string;
  note: string | null;
};
export type LinkField = keyof LinkInput;

export type ParsedLink =
  | { ok: true; link: LinkInput }
  | { ok: false; errors: Partial<Record<LinkField, string>> };

/** "Diwali Café launch!" becomes "diwali-cafe-launch", or "" if nothing is left. */
export const toSlug = (text: string, max = 32) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, max)
    .replace(/-$/, "");

/**
 * The path of a page on this site, from a path or a full URL, or null. UTM
 * tags are dropped because the link adds its own.
 */
export function linkDestination(value: string, origin: string): string | null {
  const path = safeCallbackPath(value, origin, "");
  if (!path) return null;
  const url = new URL(path, origin);
  let page: string;
  try {
    page = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  // A short link to a short link could loop.
  if (/^\/(go|admin|api|auth)(\/|$)/i.test(page)) return null;
  const tags = [...url.searchParams.keys()].filter((k) => k.startsWith("utm_"));
  for (const tag of tags) url.searchParams.delete(tag);
  const destination = `${url.pathname}${url.search}${url.hash}`;
  return destination.length <= DESTINATION_MAX ? destination : null;
}

/** Checks what the form or a request body holds. `origin` is this site's. */
export function parseLinkInput(body: unknown, origin: string): ParsedLink {
  const given = (body && typeof body === "object" ? body : {}) as Record<
    string,
    unknown
  >;
  const text = (field: LinkField) => {
    const value = given[field];
    // Postgres can't store NUL or half of an emoji.
    return typeof value === "string"
      ? value.replace(/[\p{Cc}\p{Cs}]+/gu, " ").trim()
      : "";
  };
  const errors: Partial<Record<LinkField, string>> = {};

  const name = text("name");
  if (!name || name.length > NAME_MAX)
    errors.name = `Give a name of up to ${NAME_MAX} characters.`;
  const destination = linkDestination(text("destination"), origin);
  if (!destination)
    errors.destination = `Use a page on this site, like /leaderboard, of up to ${DESTINATION_MAX} characters.`;
  const tags = {
    source: text("source").toLowerCase(),
    medium: text("medium").toLowerCase(),
    campaign: text("campaign").toLowerCase(),
  };
  for (const field of ["source", "medium", "campaign"] as const) {
    if (!LINK_TAG.test(tags[field]))
      errors[field] =
        "Use up to 40 letters, numbers, dots, dashes or underscores, starting with a letter or number.";
  }
  const code = text("code").toLowerCase();
  if (!LINK_CODE.test(code))
    errors.code =
      "Use 3 to 32 letters, numbers or dashes, starting with a letter or number.";
  const note = text("note");
  if (note.length > NOTE_MAX)
    errors.note = `Keep the note under ${NOTE_MAX + 1} characters.`;

  if (!destination || Object.keys(errors).length > 0)
    return { ok: false, errors };
  return {
    ok: true,
    link: { name, destination, ...tags, code, note: note || null },
  };
}

export const shortUrl = (origin: string, code: string) =>
  new URL(`/go/${code}`, origin).toString();

/**
 * The page with its UTM tags: where a short link leads, and the link to copy
 * where a short one isn't wanted. utm_content names the exact link, so both
 * count the same sign-ups.
 */
export function taggedUrl(
  origin: string,
  link: Pick<
    LinkInput,
    "destination" | "source" | "medium" | "campaign" | "code"
  >
): string {
  const url = new URL(link.destination, origin);
  url.searchParams.set("utm_source", link.source);
  url.searchParams.set("utm_medium", link.medium);
  url.searchParams.set("utm_campaign", link.campaign);
  url.searchParams.set("utm_content", link.code);
  return url.toString();
}
