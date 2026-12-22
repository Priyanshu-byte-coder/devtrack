/**
 * Country, state, city and college boards: the global leaderboard narrowed to
 * players who set that place in settings, re-ranked, plus the rank a viewer
 * has (or would have) there. Places are read from `users` at request time,
 * so boards cached before a player set theirs need no rebuild.
 */
import { unstable_cache } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase";
import type { LeaderboardEntry, LeaderboardPayload } from "@/lib/leaderboard";
import {
  DEMO_PLAYERS,
  demoSavedPlaces,
  isLeaderboardDemo,
} from "@/lib/leaderboard-demo";
import {
  isBlockedPlaceName,
  normalizeCollegeKey,
  parseCity,
  parseCollege,
  parseCountry,
  parseRegion,
} from "@/lib/places";

/** Cache tag for every place lookup; settings clears it when a place changes. */
export const LEADERBOARD_PLACES_TAG = "leaderboard-places";
const PLACES_CACHE_SECONDS = 10 * 60;
/** Same cap as the board itself (MAX_LEADERBOARD_PLAYERS). */
const MAX_PLAYERS = 1000;

export interface PlaceFilter {
  country?: string;
  /** An empty string matches players who did not set a region. */
  region?: string;
  city?: string;
  college?: string;
}

/** Which board a filter opens, from widest to narrowest. */
export type PlaceScope = "world" | "country" | "state" | "city" | "college";
export const PLACE_SCOPES: readonly PlaceScope[] = [
  "world",
  "country",
  "state",
  "city",
  "college",
];

export interface BoardPlaces {
  countries: Array<{ code: string; count: number }>;
  regions: Array<{ country: string; region: string; count: number }>;
  cities: Array<{
    country: string;
    region: string | null;
    city: string;
    count: number;
  }>;
  colleges: Array<{ name: string; count: number }>;
}

export const EMPTY_BOARD_PLACES: BoardPlaces = {
  countries: [],
  regions: [],
  cities: [],
  colleges: [],
};

export type PlaceRow = {
  id: string;
  github_login: string;
  country: string | null;
  region: string | null;
  city: string | null;
  college: string | null;
};

/**
 * The filter from query params, validated. A region or city needs a country,
 * and an invalid value makes the whole filter invalid (null), so a bad link
 * never quietly shows the full board under a place's heading.
 */
export function parsePlaceFilter(params: {
  country?: string | null;
  region?: string | null;
  city?: string | null;
  college?: string | null;
}): PlaceFilter | null {
  const filter: PlaceFilter = {};
  if (params.country) {
    const country = parseCountry(params.country);
    if (!country) return null;
    filter.country = country;
  }
  if (params.region) {
    if (!filter.country) return null;
    const region = parseRegion(filter.country, params.region);
    if (!region) return null;
    filter.region = region;
  }
  if (params.city) {
    if (!filter.country) return null;
    const city = parseCity(params.city);
    if (!city) return null;
    filter.city = city;
    if (params.region === "") filter.region = "";
  }
  if (params.college) {
    const college = parseCollege(params.college);
    if (!college) return null;
    filter.college = college;
  }
  return filter;
}

export function hasPlaceFilter(filter: PlaceFilter | null | undefined) {
  return Boolean(filter?.country || filter?.college);
}

/** The board a filter opens: its narrowest part. */
export function placeScope(filter: PlaceFilter | null | undefined): PlaceScope {
  if (filter?.college) return "college";
  if (filter?.city) return "city";
  if (filter?.region) return "state";
  if (filter?.country) return "country";
  return "world";
}

/** A stable cache-key part for a filter, "" when there is none. */
export function placeFilterKey(filter: PlaceFilter): string {
  if (!hasPlaceFilter(filter)) return "";
  const key = [
    filter.country ?? "",
    filter.region?.toLowerCase() ?? "",
    filter.city?.toLowerCase() ?? "",
    filter.college ? normalizeCollegeKey(filter.college) : "",
  ].join("|");
  return filter.region === "" ? `no-region:${key}` : key;
}

/**
 * A player's own board in each scope, from the place they set: their
 * country, state (country + state), city (country + state + city) and
 * college. Scopes they haven't set are left out.
 */
export function viewerGroups(
  place: PlaceFilter | null | undefined
): Partial<Record<Exclude<PlaceScope, "world">, PlaceFilter>> {
  const groups: Partial<Record<Exclude<PlaceScope, "world">, PlaceFilter>> = {};
  if (place?.country) {
    groups.country = { country: place.country };
    if (place.region) {
      groups.state = { country: place.country, region: place.region };
    }
    if (place.city) {
      groups.city = {
        country: place.country,
        region: place.region ?? "",
        city: place.city,
      };
    }
  }
  if (place?.college) groups.college = { college: place.college };
  return groups;
}

/** E2E runs have no Supabase: places for the fixture board's players. */
const FIXTURE_PLACES: Record<string, Omit<PlaceRow, "id" | "github_login">> = {
  "playwright-user": {
    country: "IN",
    region: "Gujarat",
    city: "Ahmedabad",
    college: "Nirma University",
  },
  octocat: {
    country: "US",
    region: "California",
    city: "San Francisco",
    college: null,
  },
  "a-very-long-github-username-here": {
    country: "IN",
    region: "Karnataka",
    city: "Bengaluru",
    college: "IIT Bombay",
  },
  "dev-three": {
    country: "IN",
    region: "Gujarat",
    city: "Ahmedabad",
    college: "Nirma University",
  },
  "dev-four": {
    country: "IN",
    region: "Maharashtra",
    city: "Pune",
    college: null,
  },
};

/** The fixture places, plus the demo players' in a local demo. */
function fixturePlaces(): Record<
  string,
  Omit<PlaceRow, "id" | "github_login">
> {
  if (!isLeaderboardDemo()) return FIXTURE_PLACES;
  const places = { ...FIXTURE_PLACES };
  for (const player of DEMO_PLAYERS) {
    places[player.login] = {
      country: player.country,
      region: player.region,
      city: player.city,
      college: player.college,
    };
  }
  // Places saved in settings during this demo session win.
  for (const [login, place] of demoSavedPlaces()) places[login] = place;
  return places;
}

function fixtureRows(): PlaceRow[] {
  return Object.entries(fixturePlaces()).map(([login, place]) => ({
    id: login,
    github_login: login,
    ...place,
  }));
}

async function loadPlaceRows(filter?: PlaceFilter): Promise<PlaceRow[]> {
  if (process.env.PLAYWRIGHT_TEST === "true") {
    return fixtureRows()
      .map(withoutHiddenNames)
      .filter((row) => matches(row, filter));
  }
  let query = supabaseAdmin
    .from("users")
    .select("id, github_login, country, region, city, college")
    .eq("is_public", true)
    .eq("leaderboard_opt_in", true);
  if (filter?.country) query = query.eq("country", filter.country);
  if (filter?.region) query = query.ilike("region", escapeLike(filter.region));
  if (filter?.city) query = query.ilike("city", escapeLike(filter.city));
  if (filter?.college) {
    query = query.eq("college_key", normalizeCollegeKey(filter.college));
  }
  if (!filter) {
    query = query.or("country.not.is.null,college.not.is.null");
  }
  const { data, error } = await query.limit(MAX_PLAYERS);
  if (error)
    throw new Error(`Failed to load leaderboard places: ${error.message}`);
  const rows = ((data ?? []) as PlaceRow[]).map(withoutHiddenNames);
  return filter?.region === ""
    ? rows.filter((row) => row.region === null)
    : rows;
}

/**
 * A row with any typed name that can't be shown (saved before the filter, or
 * hidden since) left out, so it opens no board and lists nowhere.
 */
export function withoutHiddenNames(row: PlaceRow): PlaceRow {
  const hide = (value: string | null) =>
    value && isBlockedPlaceName(value) ? null : value;
  return {
    ...row,
    region: hide(row.region),
    city: hide(row.city),
    college: hide(row.college),
  };
}

/** For ilike: the value matched literally, case-insensitively. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

const sameText = (a: string | null, b: string) =>
  a?.toLowerCase() === b.toLowerCase();

function matches(row: PlaceRow, filter?: PlaceFilter): boolean {
  if (!filter) return Boolean(row.country || row.college);
  if (filter.country && row.country !== filter.country) return false;
  if (filter.region === "" && row.region !== null) return false;
  if (filter.region && !sameText(row.region, filter.region)) return false;
  if (filter.city && !sameText(row.city, filter.city)) return false;
  if (
    filter.college &&
    (!row.college ||
      normalizeCollegeKey(row.college) !== normalizeCollegeKey(filter.college))
  ) {
    return false;
  }
  return true;
}

/** Usernames (lowercase) of the players in a place, cached for 10 minutes. */
export async function loadPlacePlayers(
  filter: PlaceFilter
): Promise<Set<string>> {
  const load = async () =>
    (await loadPlaceRows(filter)).map((row) => row.github_login.toLowerCase());
  const logins =
    process.env.PLAYWRIGHT_TEST === "true"
      ? await load()
      : await unstable_cache(
          load,
          ["leaderboard-place", placeFilterKey(filter)],
          {
            revalidate: PLACES_CACHE_SECONDS,
            tags: [LEADERBOARD_PLACES_TAG],
          }
        )();
  return new Set(logins);
}

/**
 * The board narrowed to players in `filter`, re-ranked from 1. Players are
 * matched by GitHub login, which every board entry carries.
 */
export async function filterLeaderboardByPlace(
  leaderboard: LeaderboardPayload,
  filter: PlaceFilter
): Promise<LeaderboardPayload> {
  if (!hasPlaceFilter(filter)) return leaderboard;
  return narrowToPlayers(leaderboard, await loadPlacePlayers(filter));
}

/** The board narrowed to `players` (lowercase logins), re-ranked from 1. */
export function narrowToPlayers(
  leaderboard: LeaderboardPayload,
  players: Set<string>
): LeaderboardPayload {
  const keep = (entries: LeaderboardEntry[]) =>
    entries
      .filter((entry) => players.has(entry.username.toLowerCase()))
      .map((entry, index) => ({ ...entry, rank: index + 1 }));
  return {
    ...leaderboard,
    leaders: {
      streak: keep(leaderboard.leaders.streak),
      commits: keep(leaderboard.leaders.commits),
      prs: keep(leaderboard.leaders.prs),
    },
  };
}

/** Counts by key, keeping the first spelling seen for each. */
class Tally<T> {
  private readonly items = new Map<string, T & { count: number }>();
  add(key: string, item: T) {
    const current = this.items.get(key);
    if (current) current.count += 1;
    else this.items.set(key, { ...item, count: 1 });
  }
  sorted(label: (item: T) => string): Array<T & { count: number }> {
    return [...this.items.values()].sort(
      (a, b) => b.count - a.count || label(a).localeCompare(label(b))
    );
  }
}

/**
 * Every country, state, city and college with at least one player, most
 * players first, for the scope menus and the settings suggestions. A college
 * is listed under the spelling most of its players use.
 */
export function summarizePlaces(rows: PlaceRow[]): BoardPlaces {
  const countries = new Tally<{ code: string }>();
  const regions = new Tally<{ country: string; region: string }>();
  const cities = new Tally<{
    country: string;
    region: string | null;
    city: string;
  }>();
  const colleges = new Map<
    string,
    { count: number; spellings: Map<string, number> }
  >();

  for (const row of rows) {
    if (row.country) {
      countries.add(row.country, { code: row.country });
      if (row.region) {
        regions.add(`${row.country}|${row.region.toLowerCase()}`, {
          country: row.country,
          region: row.region,
        });
      }
      if (row.city) {
        cities.add(
          `${row.country}|${row.region?.toLowerCase() ?? ""}|${row.city.toLowerCase()}`,
          { country: row.country, region: row.region, city: row.city }
        );
      }
    }
    if (row.college) {
      const key = normalizeCollegeKey(row.college);
      const current = colleges.get(key) ?? { count: 0, spellings: new Map() };
      current.count += 1;
      current.spellings.set(
        row.college,
        (current.spellings.get(row.college) ?? 0) + 1
      );
      colleges.set(key, current);
    }
  }

  return {
    countries: countries.sorted((c) => c.code),
    regions: regions.sorted((r) => r.region),
    cities: cities.sorted((c) => c.city),
    colleges: [...colleges.values()]
      .map(({ count, spellings }) => ({
        name: [...spellings].sort(
          (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
        )[0][0],
        count,
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

/**
 * The place a signed-in player set in settings, for their own boards and the
 * My ranks strip. null when none is set or the lookup fails.
 */
export async function loadViewerPlace(
  login: string
): Promise<PlaceFilter | null> {
  try {
    let row: Omit<PlaceRow, "id" | "github_login"> | undefined;
    if (process.env.PLAYWRIGHT_TEST === "true") {
      row = fixturePlaces()[login.toLowerCase()];
    } else {
      const { data, error } = await supabaseAdmin
        .from("users")
        .select("country, region, city, college")
        .ilike("github_login", escapeLike(login))
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      row = data ?? undefined;
    }
    if (!row) return null;
    // Same checks as a board link (parsePlaceFilter) plus the hidden-name
    // list, field by field: a name that opens no board (hidden, or a legacy
    // region the parser no longer knows) would send "Local" to World.
    const clean = withoutHiddenNames({ id: "", github_login: "", ...row });
    const country = clean.country ? parseCountry(clean.country) : null;
    const region =
      country && clean.region ? parseRegion(country, clean.region) : null;
    const city = country && clean.city ? parseCity(clean.city) : null;
    const college = clean.college ? parseCollege(clean.college) : null;
    if (!country && !college) return null;
    return {
      ...(country && { country }),
      ...(region && { region }),
      ...(city && { city }),
      ...(college && { college }),
    };
  } catch (error) {
    console.error("[Leaderboard] Viewer place unavailable:", error);
    return null;
  }
}

/** The places on the board right now, cached for 10 minutes. */
export async function loadBoardPlaces(): Promise<BoardPlaces> {
  const load = async () => summarizePlaces(await loadPlaceRows());
  try {
    if (process.env.PLAYWRIGHT_TEST === "true") return await load();
    return await unstable_cache(load, ["leaderboard-places-summary-v2"], {
      revalidate: PLACES_CACHE_SECONDS,
      tags: [LEADERBOARD_PLACES_TAG],
    })();
  } catch (error) {
    console.error("[Leaderboard] Places unavailable:", error);
    return EMPTY_BOARD_PLACES;
  }
}

export interface PlaceRank {
  /** 1-based position among the place's players (with the viewer added). */
  rank: number;
  /** Players counted, the viewer included. */
  total: number;
  /** Whether the viewer is in the place, or only measured against it. */
  inPlace: boolean;
}

/**
 * Where the viewer stands in a place: their real rank if they're in it, or
 * the rank they would have if they were. `ordered` is the full board in the
 * active tab's order, so ties break the same way they do on the board.
 * null when the viewer isn't on the board at all.
 */
export function rankInPlace(
  ordered: Array<Pick<LeaderboardEntry, "username">>,
  placeLogins: Set<string>,
  viewerLogin: string
): PlaceRank | null {
  const viewer = viewerLogin.toLowerCase();
  const inPlace = placeLogins.has(viewer);
  let rank = 0;
  let total = 0;
  let found = false;
  for (const entry of ordered) {
    const login = entry.username.toLowerCase();
    const isViewer = login === viewer;
    if (!isViewer && !placeLogins.has(login)) continue;
    total += 1;
    if (isViewer) {
      found = true;
      rank = total;
    }
  }
  return found ? { rank, total, inPlace } : null;
}

export interface MyRank {
  scope: PlaceScope;
  filter: PlaceFilter;
  rank: number;
  total: number;
}

/**
 * The viewer's rank on the world board and on each of their own boards, in
 * the active tab's order (`ordered` is the full board). Empty when the viewer
 * isn't on the board; a board whose players can't be loaded is skipped.
 */
export async function myRanks(
  ordered: Array<Pick<LeaderboardEntry, "username">>,
  viewerLogin: string,
  place: PlaceFilter | null
): Promise<MyRank[]> {
  const viewer = viewerLogin.toLowerCase();
  const worldIndex = ordered.findIndex(
    (entry) => entry.username.toLowerCase() === viewer
  );
  if (worldIndex === -1) return [];
  const ranks: MyRank[] = [
    { scope: "world", filter: {}, rank: worldIndex + 1, total: ordered.length },
  ];
  const groups = viewerGroups(place);
  const scoped = await Promise.all(
    (["country", "state", "city", "college"] as const).map(async (scope) => {
      const filter = groups[scope];
      if (!filter) return null;
      const players = await loadPlacePlayers(filter).catch(() => null);
      if (!players) return null;
      // The viewer set this place, but the cached list may predate it.
      players.add(viewer);
      const rank = rankInPlace(ordered, players, viewer);
      return rank
        ? { scope, filter, rank: rank.rank, total: rank.total }
        : null;
    })
  );
  for (const rank of scoped) if (rank) ranks.push(rank);
  return ranks;
}

/** The kinds of place that are ranked against each other. */
export type PlaceKind = Exclude<PlaceScope, "world">;
export const PLACE_KINDS: readonly PlaceKind[] = [
  "country",
  "state",
  "city",
  "college",
];

/**
 * How many of a place's best players count toward its score. Size helps up
 * to this many, so neither one star nor a crowd of light players wins alone.
 */
export const PLACE_TOP_PLAYERS = 5;

/**
 * Players a place needs on the board before it's ranked against others.
 * With one player a place's score is just that player's, and early on most
 * colleges and cities have one, which filled the ranking with them.
 */
export const PLACE_MIN_PLAYERS = 2;

/**
 * `standings` (best first, from rankPlaces) without the places that have
 * fewer than `min` players, ranked again; tied totals share a rank.
 */
export function qualifyingPlaces(
  standings: PlaceStanding[],
  min = PLACE_MIN_PLAYERS
): PlaceStanding[] {
  const kept = standings
    .filter((standing) => standing.players >= min)
    .map((standing) => ({ ...standing }));
  kept.forEach((standing, index) => {
    const previous = kept[index - 1];
    standing.rank =
      previous && previous.total === standing.total ? previous.rank : index + 1;
  });
  return kept;
}

export type PlaceMember = Omit<PlaceRow, "id">;

export interface PlaceStanding {
  /** placeFilterKey of `filter`: one per place. */
  key: string;
  /** Opens this place's player board. */
  filter: PlaceFilter;
  /** 1-based; places with the same total share a rank. */
  rank: number;
  /** The sum of its best PLACE_TOP_PLAYERS players' values. */
  total: number;
  /** Its players on the board. */
  players: number;
  /** Its best players, best first, at most PLACE_TOP_PLAYERS. */
  top: PlaceTopPlayer[];
}

export interface PlaceTopPlayer {
  username: string;
  value: number;
  avatarUrl?: string;
}

/** The place of `kind` a player belongs to, or null when it isn't set. */
function memberGroup(member: PlaceMember, kind: PlaceKind): PlaceFilter | null {
  const { country, region, city, college } = member;
  if (kind === "college") return college ? { college } : null;
  if (!country) return null;
  if (kind === "country") return { country };
  if (kind === "state") return region ? { country, region } : null;
  return city ? { country, region: region ?? "", city } : null;
}

/**
 * Every place of `kind` with players on the board, best first. A place
 * scores the sum of its best PLACE_TOP_PLAYERS players' `value`; ties keep
 * the same rank and list alphabetically. `ordered` is the board being ranked
 * (one tab, period and language), so places compete on the same stat.
 */
export function rankPlaces<
  E extends Pick<LeaderboardEntry, "username"> & { avatarUrl?: string },
>(
  ordered: E[],
  value: (entry: E) => number,
  members: PlaceMember[],
  kind: PlaceKind
): PlaceStanding[] {
  const placeOf = new Map(
    members.map((member) => [member.github_login.toLowerCase(), member])
  );
  const groups = new Map<
    string,
    { filter: PlaceFilter; values: PlaceTopPlayer[] }
  >();
  for (const entry of ordered) {
    const member = placeOf.get(entry.username.toLowerCase());
    const filter = member && memberGroup(member, kind);
    if (!filter) continue;
    const key = placeFilterKey(filter);
    const group = groups.get(key) ?? { filter, values: [] };
    group.values.push({
      username: entry.username,
      value: value(entry),
      ...(entry.avatarUrl && { avatarUrl: entry.avatarUrl }),
    });
    groups.set(key, group);
  }

  const standings = [...groups].map(([key, { filter, values }]) => {
    const top = values
      .sort((a, b) => b.value - a.value)
      .slice(0, PLACE_TOP_PLAYERS);
    return {
      key,
      filter,
      rank: 0,
      total: top.reduce((sum, player) => sum + player.value, 0),
      players: values.length,
      top,
    };
  });
  standings.sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
  standings.forEach((standing, index) => {
    const previous = standings[index - 1];
    standing.rank =
      previous && previous.total === standing.total ? previous.rank : index + 1;
  });
  return standings;
}

/**
 * Every player who set a place, for ranking places against each other,
 * cached for 10 minutes. Empty when the lookup fails.
 */
export async function loadPlaceMembers(): Promise<PlaceMember[]> {
  const load = async () =>
    (await loadPlaceRows()).map(({ id: _id, ...member }) => member);
  try {
    if (process.env.PLAYWRIGHT_TEST === "true") return await load();
    return await unstable_cache(load, ["leaderboard-place-members"], {
      revalidate: PLACES_CACHE_SECONDS,
      tags: [LEADERBOARD_PLACES_TAG],
    })();
  } catch (error) {
    console.error("[Leaderboard] Place members unavailable:", error);
    return [];
  }
}
