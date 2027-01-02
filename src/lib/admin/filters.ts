import { TIERS, type Tier } from "@/lib/gamification/scoring";
import {
  MAX_COLLEGE_LENGTH,
  MAX_REGION_LENGTH,
  normalizeCollegeKey,
  parseCountry,
} from "@/lib/places";
import {
  PLACE_KINDS,
  STATUSES,
  type PlaceKind,
  type PlayerStatus,
} from "./types";

/**
 * The filters of /admin. They live in the URL, so a view can be bookmarked,
 * shared or saved; anything unreadable in a URL is ignored.
 */
export const PAGE_SIZE = 50;

const oneOf = <T extends string>(list: readonly T[], value?: string) =>
  list.find((item) => item === value);

export const SORTS = [
  "joined",
  "login",
  "rank",
  "score",
  "streak",
  "commits",
  "prs",
  "reviews",
  "level",
  "rate",
] as const;
export type Sort = (typeof SORTS)[number];

/** Columns of the Players table after the username, in the order shown. */
export const COLUMNS = [
  "status",
  "rank",
  "score",
  "tier",
  "level",
  "commits",
  "rate",
  "prs",
  "reviews",
  "streak",
  "country",
  "region",
  "city",
  "college",
  "source",
  "joined",
] as const;
export type Column = (typeof COLUMNS)[number];
export const DEFAULT_COLUMNS: readonly Column[] = COLUMNS.filter(
  (column) =>
    !["level", "reviews", "region", "city", "college"].includes(column)
);

export const COLUMN_LABEL: Record<Column, string> = {
  status: "Status",
  rank: "Rank",
  score: "Score",
  tier: "Tier",
  level: "Level",
  commits: "Commits",
  rate: "Per active day",
  prs: "PRs",
  reviews: "Reviews",
  streak: "Streak",
  country: "Country",
  region: "State",
  city: "City",
  college: "College",
  source: "Source",
  joined: "Joined",
};

/** `first` is the direction a column starts in when you sort by it. */
export const SORT_BY: Record<Sort, { label: string; first: "asc" | "desc" }> = {
  joined: { label: COLUMN_LABEL.joined, first: "desc" },
  login: { label: "Player", first: "asc" },
  rank: { label: COLUMN_LABEL.rank, first: "asc" },
  score: { label: COLUMN_LABEL.score, first: "desc" },
  streak: { label: COLUMN_LABEL.streak, first: "desc" },
  commits: { label: COLUMN_LABEL.commits, first: "desc" },
  prs: { label: COLUMN_LABEL.prs, first: "desc" },
  reviews: { label: COLUMN_LABEL.reviews, first: "desc" },
  level: { label: COLUMN_LABEL.level, first: "desc" },
  rate: { label: COLUMN_LABEL.rate, first: "desc" },
};

/** The sort of a column, if it has one: both go by the same name. */
export const columnSort = (column: Column): Sort | undefined =>
  oneOf(SORTS, column);

/**
 * Numbers that have a smallest and largest value to filter by. Commits, pull
 * requests and reviews are all-time, the rate is from the last 30 days.
 */
export const RANGES = [
  { key: "score", label: "Score" },
  { key: "commits", label: "Commits" },
  { key: "rate", label: "Commits per active day (30 days)" },
  { key: "active", label: "Active days (last year)" },
  { key: "prs", label: "Pull requests" },
  { key: "reviews", label: "Reviews" },
  { key: "streak", label: "Streak (days)" },
  { key: "level", label: "Level" },
] as const;
type RangeKey = (typeof RANGES)[number]["key"];
export type NumberKey =
  `${RangeKey}_min` | `${RangeKey}_max` | "rank_max" | "new";
export const RANGE_KEYS = RANGES.flatMap(
  ({ key }) => [`${key}_min`, `${key}_max`] as const
);
const NUMBER_KEYS: readonly NumberKey[] = [...RANGE_KEYS, "rank_max", "new"];

/** The largest value Postgres' integer takes. */
export const MAX_INTEGER = 2_147_483_647;
const MAX_PAGE = 100_000;
const MAX_COUNTRIES = 20;

export const PLACE_STATES = ["set", "none", "college"] as const;
export type PlaceState = (typeof PLACE_STATES)[number];
export const PLACE_STATE_LABEL: Record<PlaceState, string> = {
  set: "Has a place",
  none: "Has no place",
  college: "Has a college",
};

/** The state of players who haven't set one. */
export const NO_REGION = "(none)";

export interface PlaceFilters {
  countries?: string[];
  /** A state, in the one country chosen, or NO_REGION. */
  region?: string;
  city?: string;
  /** A college's key, see normalizeCollegeKey. */
  college?: string;
}

export interface PlayerFilters
  extends PlaceFilters, Partial<Record<NumberKey, number>> {
  q?: string;
  tiers?: Tier[];
  status?: PlayerStatus;
  place?: PlaceState;
  /** First known source, as stored: "whatsapp", or a site like "dev.to". */
  source?: string;
  joined_from?: string;
  joined_to?: string;
  flagged?: true;
  sponsor?: true;
  checked?: boolean;
  /** Undefined for the default ones. */
  columns?: Column[];
  sort: Sort;
  dir: "asc" | "desc";
  page: number;
}

export type RawParams = Record<string, string | string[] | undefined>;

export const readParams = (query: string | URLSearchParams): RawParams =>
  Object.fromEntries(new URLSearchParams(query));

const getter = (params: RawParams) => (key: string) => {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
};

function wholeNumber(value: string | undefined, max = MAX_INTEGER) {
  if (!value || !/^\d{1,10}$/.test(value)) return undefined;
  const number = Number(value);
  return number <= max ? number : undefined;
}

const readPage = (value?: string) =>
  Math.max(1, wholeNumber(value, MAX_PAGE) ?? 1);

function day(value?: string) {
  if (!value || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  // 2027-02-31 parses as 3 March: Postgres would reject it.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
    ? value
    : undefined;
}

const text = (value: string | undefined, max: number) => {
  // Postgres can't store a null character.
  const trimmed = value?.replace(/\0/g, "").trim();
  return trimmed && trimmed.length <= max ? trimmed : undefined;
};

function parsePlace(params: RawParams): PlaceFilters {
  const get = getter(params);
  const place: PlaceFilters = {};
  const codes = (get("country") ?? "").split(",").map(parseCountry);
  const countries = [...new Set(codes)].filter((code) => code !== null);
  if (countries.length)
    place.countries = countries.sort().slice(0, MAX_COUNTRIES);
  // "Georgia" is a state of one country and a city in another.
  if (countries.length === 1) {
    const region = text(get("region"), MAX_REGION_LENGTH);
    const city = text(get("city"), MAX_REGION_LENGTH);
    if (region) place.region = region;
    if (city) place.city = city;
  }
  const college = text(get("college"), MAX_COLLEGE_LENGTH);
  if (college) place.college = normalizeCollegeKey(college);
  return place;
}

/** What a search box or a URL says, as the username to look for. */
export const cleanQuery = (value?: string) => {
  const name = value?.replace(/\0/g, "").trim().replace(/^@/, "") ?? "";
  // By character: half an emoji is an error in Postgres.
  return [...name].slice(0, 39).join("") || undefined;
};

export function parseFilters(params: RawParams): PlayerFilters {
  const get = getter(params);
  const filters: PlayerFilters = {
    ...parsePlace(params),
    sort: oneOf(SORTS, get("sort")) ?? "joined",
    dir: get("dir") === "asc" ? "asc" : "desc",
    page: readPage(get("page")),
  };
  const q = cleanQuery(get("q"));
  if (q) filters.q = q;
  const wanted = get("tier")?.split(",") ?? [];
  const tiers = TIERS.filter((tier) => wanted.includes(tier));
  if (tiers.length) filters.tiers = tiers;
  const status = oneOf(STATUSES, get("status"));
  if (status) filters.status = status;
  const place = oneOf(PLACE_STATES, get("place"));
  if (place) filters.place = place;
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
  const checked = get("checked");
  if (checked === "1" || checked === "0") filters.checked = checked === "1";
  const shown = get("cols")?.split(",") ?? [];
  const columns = COLUMNS.filter((column) => shown.includes(column));
  if (columns.length && columns.join() !== DEFAULT_COLUMNS.join())
    filters.columns = columns;
  return filters;
}

/**
 * These filters with a change, back on page 1. Goes through the URL's rules, so
 * the filters a control shows are exactly those the page will answer with.
 */
export const changeFilters = (
  filters: PlayerFilters,
  change: Partial<PlayerFilters>
): PlayerFilters =>
  parseFilters(readParams(playersQuery({ ...filters, ...change, page: 1 })));

/** The query string for these filters, without "?". Defaults are left out. */
export function playersQuery(filters: Partial<PlayerFilters>): string {
  const params = new URLSearchParams();
  const {
    countries,
    tiers,
    columns,
    sort = "joined",
    dir = "desc",
    page = 1,
    ...rest
  } = filters;
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined)
      params.set(
        key,
        typeof value === "boolean" ? String(Number(value)) : String(value)
      );
  }
  if (countries?.length) params.set("country", countries.join(","));
  if (tiers?.length) params.set("tier", tiers.join(","));
  if (columns?.length && columns.join() !== DEFAULT_COLUMNS.join())
    params.set("cols", columns.join(","));
  if (sort !== "joined" || dir !== "desc") {
    params.set("sort", sort);
    params.set("dir", dir);
  }
  if (page > 1) params.set("page", String(page));
  return params.toString();
}

const withQuery = (path: string, query: string) =>
  query ? `${path}?${query}` : path;

export const playersHref = (filters: Partial<PlayerFilters>): string =>
  withQuery("/admin/players", playersQuery(filters));

/** The last page with rows, for an address that points past it. */
export const lastPage = (total: number) =>
  Math.max(1, Math.ceil(total / PAGE_SIZE));

/** Ready-made filters, next to the views admins save. */
export const PRESETS: { label: string; filters: Partial<PlayerFilters> }[] = [
  { label: "All", filters: {} },
  { label: "New this week", filters: { new: 7 } },
  { label: "Top 100", filters: { rank_max: 100, sort: "rank", dir: "asc" } },
  { label: "Flagged", filters: { flagged: true, sort: "rate" } },
  { label: "Hidden", filters: { status: "hidden" } },
];

/** The argument of admin_list_players(). */
export function toQuery(
  filters: PlayerFilters,
  { limit = PAGE_SIZE, now = Date.now() } = {}
) {
  const { page, new: days, columns: _, ...rest } = filters;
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

/**
 * The change that picks these countries. A state or city belongs to the one
 * country it was chosen in, so it goes when that country isn't alone any more.
 */
export function pickCountries(
  current: PlaceFilters,
  countries: string[]
): PlaceFilters {
  const same =
    countries.length === 1 && countries[0] === current.countries?.[0];
  return {
    countries: countries.length ? countries.toSorted() : undefined,
    region: same ? current.region : undefined,
    city: same ? current.city : undefined,
  };
}

/* ── Insights ── */

/** Days shown, and the days between two points of the board's history. */
export const INSIGHT_RANGES = [
  { days: 30, step: 1, label: "30 days" },
  { days: 90, step: 3, label: "90 days" },
  { days: 365, step: 7, label: "1 year" },
] as const;

export interface InsightFilters extends PlaceFilters {
  days: (typeof INSIGHT_RANGES)[number]["days"];
}

export function parseInsights(params: RawParams): InsightFilters {
  const days = Number(getter(params)("days"));
  return {
    ...parsePlace(params),
    days: INSIGHT_RANGES.find((range) => range.days === days)?.days ?? 30,
  };
}

export function insightsHref({ days, ...place }: InsightFilters): string {
  const params = new URLSearchParams(playersQuery(place));
  if (days !== 30) params.set("days", String(days));
  return withQuery("/admin/insights", params.toString());
}

/* ── Places ── */

export const PLACE_SORTS = [
  "players",
  "listed",
  "new",
  "score",
  "name",
] as const;

export interface PlacesFilters {
  kind: PlaceKind;
  q?: string;
  country?: string;
  sort: (typeof PLACE_SORTS)[number];
  dir: "asc" | "desc";
  page: number;
}

export function parsePlaces(params: RawParams): PlacesFilters {
  const get = getter(params);
  const filters: PlacesFilters = {
    kind: oneOf(PLACE_KINDS, get("kind")) ?? "country",
    sort: oneOf(PLACE_SORTS, get("sort")) ?? "players",
    dir: get("dir") === "asc" ? "asc" : "desc",
    page: readPage(get("page")),
  };
  const q = text(get("q"), MAX_REGION_LENGTH);
  if (q) filters.q = q;
  const country = parseCountry(get("country"));
  if (country && filters.kind !== "country") filters.country = country;
  return filters;
}

export function placesQuery(filters: Partial<PlacesFilters>): string {
  const params = new URLSearchParams();
  const {
    kind,
    q,
    country,
    sort = "players",
    dir = "desc",
    page = 1,
  } = filters;
  if (kind && kind !== "country") params.set("kind", kind);
  if (q) params.set("q", q);
  if (country && kind !== "country") params.set("country", country);
  if (sort !== "players" || dir !== "desc") {
    params.set("sort", sort);
    params.set("dir", dir);
  }
  if (page > 1) params.set("page", String(page));
  return params.toString();
}

export const placesHref = (filters: Partial<PlacesFilters>): string =>
  withQuery("/admin/places", placesQuery(filters));

/** The players of one row of the Places page. */
export function placePlayersHref(
  kind: PlaceKind,
  place: {
    key: string;
    name: string;
    country: string | null;
    region: string | null;
  },
  more: Partial<PlayerFilters> = {}
): string {
  const countries = place.country ? [place.country] : undefined;
  if (kind === "college")
    return playersHref({ ...more, countries, college: place.key });
  return playersHref({
    ...more,
    countries,
    region:
      kind === "region"
        ? place.name
        : kind === "city"
          ? (place.region ?? NO_REGION)
          : undefined,
    city: kind === "city" ? place.name : undefined,
  });
}

export const MAX_COMPARE = 4;
export const MAX_BULK = 50;

export const compareHref = (ids: readonly string[]) =>
  `/admin/compare?${new URLSearchParams({ ids: ids.join(",") })}`;
