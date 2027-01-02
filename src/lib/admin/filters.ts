import { TIERS, type Tier } from "@/lib/gamification/scoring";
import { STATUSES, type PlayerStatus } from "./types";

/**
 * The Players table's filters. They live in the URL, so a view can be
 * bookmarked or shared; anything unreadable in a URL is ignored.
 */
export const PAGE_SIZE = 50;

export const SORTS = [
  "joined",
  "login",
  "rank",
  "score",
  "streak",
  "commits",
  "prs",
  "rate",
] as const;
export type Sort = (typeof SORTS)[number];

/** `first` is the direction a column starts in when you sort by it. */
export const SORT_BY: Record<Sort, { label: string; first: "asc" | "desc" }> = {
  joined: { label: "Joined", first: "desc" },
  login: { label: "Player", first: "asc" },
  rank: { label: "Rank", first: "asc" },
  score: { label: "Score", first: "desc" },
  streak: { label: "Streak", first: "desc" },
  commits: { label: "Commits", first: "desc" },
  prs: { label: "PRs", first: "desc" },
  rate: { label: "Per active day", first: "desc" },
};

/** Number filters: URL key and the largest value Postgres' integer takes. */
export const NUMBER_KEYS = [
  "score_min",
  "score_max",
  "commits_min",
  "commits_max",
  "streak_min",
  "streak_max",
  "rank_max",
  "new",
] as const;
export type NumberKey = (typeof NUMBER_KEYS)[number];
const MAX_INTEGER = 2_147_483_647;
const MAX_PAGE = 100_000;

export interface PlayerFilters extends Partial<Record<NumberKey, number>> {
  q?: string;
  tiers?: Tier[];
  status?: PlayerStatus;
  country?: string;
  /** First known source, as stored: "whatsapp", or a site like "dev.to". */
  source?: string;
  joined_from?: string;
  joined_to?: string;
  flagged?: true;
  sponsor?: true;
  sort: Sort;
  dir: "asc" | "desc";
  page: number;
}

export type RawParams = Record<string, string | string[] | undefined>;

const oneOf = <T extends string>(list: readonly T[], value?: string) =>
  list.find((item) => item === value);

function wholeNumber(value: string | undefined, max = MAX_INTEGER) {
  if (!value || !/^\d{1,10}$/.test(value)) return undefined;
  const number = Number(value);
  return number <= max ? number : undefined;
}

function day(value?: string) {
  if (!value || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  // 2027-02-31 parses as 3 March: Postgres would reject it.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
    ? value
    : undefined;
}

/** What a search box or a URL says, as the username to look for. */
export const cleanQuery = (text?: string) =>
  text?.trim().replace(/^@/, "").slice(0, 39) || undefined;

export function parseFilters(params: RawParams): PlayerFilters {
  const get = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const filters: PlayerFilters = {
    sort: oneOf(SORTS, get("sort")) ?? "joined",
    dir: get("dir") === "asc" ? "asc" : "desc",
    page: Math.max(1, wholeNumber(get("page"), MAX_PAGE) ?? 1),
  };
  const q = cleanQuery(get("q"));
  if (q) filters.q = q;
  const wanted = get("tier")?.split(",") ?? [];
  const tiers = TIERS.filter((tier) => wanted.includes(tier));
  if (tiers.length) filters.tiers = tiers;
  const status = oneOf(STATUSES, get("status"));
  if (status) filters.status = status;
  const country = get("country");
  if (country && /^[A-Z]{2}$/.test(country)) filters.country = country;
  const source = get("source");
  if (source && /^[a-z0-9][a-z0-9._-]{0,79}$/.test(source))
    filters.source = source;
  for (const key of ["joined_from", "joined_to"] as const) {
    const value = day(get(key));
    if (value) filters[key] = value;
  }
  for (const key of NUMBER_KEYS) {
    const value = wholeNumber(get(key), key === "new" ? 365 : undefined);
    if (value !== undefined) filters[key] = value;
  }
  if (get("flagged") === "1") filters.flagged = true;
  if (get("sponsor") === "1") filters.sponsor = true;
  return filters;
}

/** The URL for these filters. Defaults are left out to keep it short. */
export function playersHref(filters: Partial<PlayerFilters>): string {
  const params = new URLSearchParams();
  const { tiers, sort = "joined", dir = "desc", page = 1, ...rest } = filters;
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined)
      params.set(key, value === true ? "1" : String(value));
  }
  if (tiers?.length) params.set("tier", tiers.join(","));
  if (sort !== "joined" || dir !== "desc") {
    params.set("sort", sort);
    params.set("dir", dir);
  }
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/players?${query}` : "/admin/players";
}

/** The last page with rows, for an address that points past it. */
export const lastPage = (total: number) =>
  Math.max(1, Math.ceil(total / PAGE_SIZE));

/** The argument of admin_list_players(). */
export function toQuery(
  filters: PlayerFilters,
  { limit = PAGE_SIZE, now = Date.now() } = {}
) {
  const { page, new: days, ...rest } = filters;
  // "New in 7 days" stays current in a bookmark, unlike a fixed date.
  const since = days
    ? new Date(now - days * 86_400_000).toISOString()
    : undefined;
  return {
    ...rest,
    joined_from: since ?? rest.joined_from,
    limit,
    offset: (page - 1) * limit,
  };
}
