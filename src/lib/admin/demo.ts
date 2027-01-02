import "server-only";
import { TIERS, tierForScore } from "@/lib/gamification/scoring";
import { normalizeCollegeKey } from "@/lib/places";
import type { ModerationResult, SavedBoard } from "./data";
import {
  NO_REGION,
  type InsightFilters,
  type PlaceFilters,
  type PlacesFilters,
  type toQuery,
} from "./filters";
import type { LinkInput } from "./links";
import type { Admin } from "./require-admin";
import type {
  ActionList,
  AdminAction,
  AdminActionName,
  AdminLink,
  AdminPlayer,
  CreateLinkResult,
  Flag,
  Growth,
  Insights,
  JobRow,
  Overview,
  PlaceList,
  PlaceOptions,
  PlayerDetail,
  PlayerList,
  SavedView,
} from "./types";

/**
 * Made-up players for the end-to-end tests and local work on /admin. Used
 * only with PLAYWRIGHT_TEST=true and the placeholder Supabase address, so an
 * installation with a real database can never show or change them. Admins are
 * still checked.
 *
 * Every username has an underscore, which GitHub doesn't allow, so none of
 * them is a real account.
 */
export const isAdminDemo = () =>
  process.env.PLAYWRIGHT_TEST === "true" &&
  process.env.NEXT_PUBLIC_SUPABASE_URL === "https://placeholder.supabase.co";

const DAY = 86_400_000;
const NAMES =
  "asha,ben,chen,diya,eli,fatima,goro,hana,ivan,jaya,kofi,lena,mateo,noor,omar,priya,quinn,ravi,sofia,tariq".split(
    ","
  );
const SUFFIXES = ["dev", "codes", "builds"];
type Place = [
  country: string | null,
  region: string | null,
  city: string | null,
  college: string | null,
];
const PLACES: Place[] = [
  ["IN", "Gujarat", "Ahmedabad", "Nirma University"],
  ["IN", "Gujarat", "Surat", "SVNIT Surat"],
  ["US", "California", "San Francisco", null],
  ["DE", "Berlin", "Berlin", null],
  ["BR", null, null, null],
  ["IN", "Maharashtra", "Mumbai", "IIT Bombay"],
  ["GB", "England", "London", null],
  ["IN", "Gujarat", "Gandhinagar", "nirma  university"],
  [null, null, null, null],
  ["IN", "Karnataka", "Bengaluru", "RV College of Engineering"],
  ["IN", "Sikkim", "Majitar", "SMIT Sikkim"],
];

/** Sources and visits are only known for this long. */
const TRACKED_DAYS = 60;
// Source, campaign and whether a member's page brought them.
const SOURCES: [string | null, string | null, boolean][] = [
  ["whatsapp", "winter-of-code", false],
  ["linkedin", "top-devs", false],
  [null, null, false],
  ["whatsapp", "winter-of-code", false],
  ["whatsapp", "share", true],
  ["google", null, false],
  ["linkedin", "top-devs", false],
  [null, null, false],
  ["referral", null, true],
  ["github", "share-card", true],
  ["instagram", "year-in-code", false],
];

type DemoPlayer = AdminPlayer & {
  block: PlayerDetail["block"];
  review: PlayerDetail["review"];
};

const utcDay = (time: number) => new Date(time).toISOString().slice(0, 10);

function makePlayers(now: number): DemoPlayer[] {
  const today = utcDay(now);
  const players = SUFFIXES.flatMap((suffix, s) =>
    NAMES.map((name, n): DemoPlayer => {
      const i = s * NAMES.length + n;
      const listed = i % 9 !== 8;
      const score = Math.max(40, 985 - i * 16);
      const active_days = Math.max(2, 300 - i * 5);
      // Three players whose numbers the database would flag.
      const flags: Flag[] =
        i === 4
          ? ["commit_rate"]
          : i === 17
            ? ["pr_rate"]
            : i === 31
              ? ["commit_rate", "burst"]
              : [];
      const active_days_30d = flags.includes("burst")
        ? 6
        : Math.max(1, 26 - Math.floor(i / 2.5));
      const commits_30d = flags.includes("commit_rate")
        ? active_days_30d * 164
        : active_days_30d * (9 - (i % 5));
      const prs_30d = flags.includes("pr_rate")
        ? active_days_30d * 32
        : 14 - (i % 13);
      const joined = now - ((i * 37) % 120) * DAY - 3_600_000;
      const [source, campaign, via] =
        now - joined < TRACKED_DAYS * DAY
          ? SOURCES[i % SOURCES.length]
          : [null, null, false];
      const [country, region, city, college] = PLACES[i % PLACES.length];
      return {
        id: `demo-${i + 1}`,
        // Far above any real account id.
        github_id: String(900_000_000_000_001 + i),
        login: `${name}_${suffix}`,
        joined_at: new Date(joined).toISOString(),
        country,
        region,
        city,
        college,
        college_key: college && normalizeCollegeKey(college),
        is_sponsor: i % 20 === 2,
        has_email: i % 4 !== 3,
        is_public: listed,
        status: listed ? "listed" : "opted_out",
        rank: null,
        score,
        tier: tierForScore(score),
        streak: (i * 13) % 90,
        commits: 4200 - i * 65 + commits_30d,
        prs: 380 - i * 6 + prs_30d,
        reviews: flags.includes("burst") ? 0 : 90 - i,
        active_days,
        repos: 24 - (i % 20),
        stats_on: today,
        level: Math.max(1, 60 - i),
        xp: 90_000 - i * 1_400,
        commits_30d,
        prs_30d,
        reviews_30d: flags.includes("burst") ? 0 : 8 - (i % 8),
        active_days_30d,
        commits_per_day: Math.floor(commits_30d / active_days_30d),
        flags,
        checked: false,
        source,
        campaign,
        via_login: via ? `${NAMES[i % 3]}_dev` : null,
        block: null,
        review: null,
      };
    })
  );
  // Signed up today: no stats yet.
  Object.assign(players[players.length - 1], {
    joined_at: new Date(now - 600_000).toISOString(),
    rank: null,
    score: null,
    tier: null,
    streak: null,
    commits: null,
    prs: null,
    reviews: null,
    active_days: null,
    repos: null,
    stats_on: null,
    level: null,
    xp: null,
    commits_30d: null,
    prs_30d: null,
    reviews_30d: null,
    active_days_30d: null,
    commits_per_day: null,
  });
  return players;
}

/** What the store keeps of a link. Sign-ups are counted from the players. */
type DemoLink = Omit<AdminLink, "signups" | "could_return" | "came_back">;

function makeLinks(now: number): DemoLink[] {
  const link = (
    code: string,
    name: string,
    destination: string,
    tags: [source: string, medium: string, campaign: string],
    age: number,
    clicks: number,
    more?: Partial<DemoLink>
  ): DemoLink => ({
    code,
    name,
    destination,
    source: tags[0],
    medium: tags[1],
    campaign: tags[2],
    note: null,
    created_by_login: "asha_dev",
    created_at: new Date(now - age * DAY).toISOString(),
    archived_at: null,
    clicks,
    clicks_7d: Math.round(clicks / 9),
    last_click_on: utcDay(now),
    ...more,
  });
  return [
    link(
      "top-devs",
      "Top developers post",
      "/leaderboard",
      ["linkedin", "social", "top-devs"],
      12,
      184
    ),
    link(
      "woc-group",
      "Winter of Code group",
      "/",
      ["whatsapp", "community", "winter-of-code"],
      31,
      263,
      { note: "Pinned in the announcements group" }
    ),
    link(
      "year-in-code",
      "Year in code story",
      "/wrapped",
      ["instagram", "social", "year-in-code"],
      40,
      71,
      {
        archived_at: new Date(now - 2 * DAY).toISOString(),
        clicks_7d: 0,
        last_click_on: utcDay(now - 9 * DAY),
      }
    ),
  ];
}

// Pages and route handlers can be separate copies of this module.
const store = globalThis as typeof globalThis & {
  __adminDemo?: {
    players: DemoPlayer[];
    actions: AdminAction[];
    links: DemoLink[];
    views: SavedView[];
  };
};
const state = () =>
  (store.__adminDemo ??= {
    players: makePlayers(Date.now()),
    actions: [],
    links: makeLinks(Date.now()),
    views: [],
  });

function ranked(): DemoPlayer[] {
  const listed = state()
    .players.filter((p) => p.status === "listed" && p.score !== null)
    .sort((a, b) => b.score! - a.score!);
  return state().players.map((player) => ({
    ...player,
    rank: listed.indexOf(player) + 1 || null,
  }));
}

function log(
  admin: Admin,
  action: AdminActionName,
  reason: string | null,
  target?: DemoPlayer
) {
  state().actions.unshift({
    id: crypto.randomUUID(),
    actor_id: admin.githubId,
    actor_login: admin.login,
    action,
    target_id: target?.id ?? null,
    target_github_id: target?.github_id ?? null,
    target_login: target?.login ?? null,
    reason,
    created_at: new Date().toISOString(),
  });
}

const within = (value: number | null, min?: number, max?: number) =>
  (min === undefined || (value !== null && value >= min)) &&
  (max === undefined || (value !== null && value <= max));

const SORT_VALUE = {
  joined: (p: AdminPlayer) => Date.parse(p.joined_at),
  login: (p: AdminPlayer) => p.login,
  rank: (p: AdminPlayer) => p.rank,
  score: (p: AdminPlayer) => p.score,
  streak: (p: AdminPlayer) => p.streak,
  commits: (p: AdminPlayer) => p.commits,
  prs: (p: AdminPlayer) => p.prs,
  reviews: (p: AdminPlayer) => p.reviews,
  level: (p: AdminPlayer) => p.level,
  rate: (p: AdminPlayer) => p.commits_per_day,
};

/** The number in the player's id: made-up answers that stay the same. */
const seed = (p: AdminPlayer) => Number(p.id.slice(5));
const setGoal = (p: AdminPlayer) => seed(p) % 5 < 2;
const couldReturn = (p: AdminPlayer, now = Date.now()) => {
  const joined = Date.parse(utcDay(Date.parse(p.joined_at)));
  const today = Date.parse(utcDay(now));
  return joined <= today - 7 * DAY && joined >= today - TRACKED_DAYS * DAY;
};
const cameBack = (p: AdminPlayer) => couldReturn(p) && seed(p) % 7 < 3;

function counts(players: AdminPlayer[]) {
  return {
    signups: players.length,
    could_return: players.filter((p) => couldReturn(p)).length,
    came_back: players.filter(cameBack).length,
  };
}

const withResults = (link: DemoLink): AdminLink => ({
  ...link,
  ...counts(
    state().players.filter(
      (p) => p.source === link.source && p.campaign === link.campaign
    )
  ),
});

function groupBy<T>(items: T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items)
    groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

/** As in the Players table, which has neither. */
const plain = ({
  block: _block,
  review: _review,
  ...player
}: DemoPlayer): AdminPlayer => player;

const inPlace = (r: AdminPlayer, p: PlaceFilters) =>
  (!p.countries || (r.country !== null && p.countries.includes(r.country))) &&
  (!p.region ||
    (r.region ?? NO_REGION).toLowerCase() === p.region.toLowerCase()) &&
  (!p.city || r.city?.toLowerCase() === p.city.toLowerCase()) &&
  (!p.college || r.college_key === p.college);

/** UTC days since they joined: 0 is today. */
const joinedAgo = (p: AdminPlayer) =>
  (Date.parse(utcDay(Date.now())) - Date.parse(p.joined_at.slice(0, 10))) / DAY;

/** Places with their players. The demo types a place one way, bar a college. */
function groupPlaces(
  players: AdminPlayer[],
  kind: PlacesFilters["kind"],
  country?: string
): PlaceList["rows"] {
  const groups = new Map<string, AdminPlayer[]>();
  for (const player of players) {
    const key = kind === "college" ? player.college_key : player[kind];
    if (key) groups.set(key, [...(groups.get(key) ?? []), player]);
  }
  return [...groups].map(([key, members]) => {
    const listed = members
      .filter((p) => p.status === "listed" && p.score !== null)
      .sort((a, b) => b.score! - a.score!);
    const [top] = listed;
    return {
      key,
      name: members[0][kind]!,
      country: kind === "college" ? (country ?? null) : members[0].country,
      region: kind === "region" || kind === "city" ? members[0].region : null,
      players: members.length,
      listed: members.filter((p) => p.status === "listed").length,
      new_30: members.filter((p) => joinedAgo(p) < 30).length,
      previous_30: members.filter(
        (p) => joinedAgo(p) >= 30 && joinedAgo(p) < 60
      ).length,
      average_score: top
        ? Math.round(
            listed.reduce((sum, p) => sum + p.score!, 0) / listed.length
          )
        : null,
      top: top && { id: top.id, login: top.login, score: top.score! },
    };
  });
}

const PLACE_SORT = {
  players: "players",
  listed: "listed",
  new: "new_30",
  score: "average_score",
  name: "name",
} as const;

export const demoAdmin = {
  listPlayers(p: ReturnType<typeof toQuery>): PlayerList {
    const value = SORT_VALUE[p.sort];
    const rows = ranked()
      .filter(
        (r) =>
          (!p.q || r.login.includes(p.q.toLowerCase())) &&
          (!p.tiers || (r.tier !== null && p.tiers.includes(r.tier))) &&
          (!p.status || r.status === p.status) &&
          inPlace(r, p) &&
          (!p.place ||
            (p.place === "college"
              ? r.college !== null
              : (r.country !== null) === (p.place === "set"))) &&
          (!p.source || r.source === p.source) &&
          (p.checked === undefined || r.checked === p.checked) &&
          (!p.joined_from ||
            Date.parse(r.joined_at) >= Date.parse(p.joined_from)) &&
          (!p.joined_to ||
            Date.parse(r.joined_at) < Date.parse(p.joined_to) + DAY) &&
          within(r.score, p.score_min, p.score_max) &&
          within(r.commits, p.commits_min, p.commits_max) &&
          within(r.streak, p.streak_min, p.streak_max) &&
          within(r.prs, p.prs_min, p.prs_max) &&
          within(r.reviews, p.reviews_min, p.reviews_max) &&
          within(r.active_days, p.active_min, p.active_max) &&
          within(r.commits_per_day, p.rate_min, p.rate_max) &&
          within(r.level, p.level_min, p.level_max) &&
          within(r.rank, undefined, p.rank_max) &&
          (!p.flagged || r.flags.length > 0) &&
          (!p.sponsor || r.is_sponsor)
      )
      .sort((a, b) => {
        const [x, y] = [value(a), value(b)];
        if (x === null || y === null)
          return Number(x === null) - Number(y === null);
        const order = x < y ? -1 : x > y ? 1 : 0;
        return p.dir === "asc" ? order : -order;
      });
    return {
      total: rows.length,
      rows: rows.slice(p.offset, p.offset + p.limit).map(plain),
      sources: [
        ...new Set(state().players.flatMap((r) => r.source ?? [])),
      ].sort(),
    };
  },

  findPlayer(login: string): AdminPlayer | null {
    const wanted = login.toLowerCase();
    const player = ranked().find((p) => p.login.toLowerCase() === wanted);
    return player ? plain(player) : null;
  },

  getPlayer(id: string): PlayerDetail | null {
    const player = ranked().find((p) => p.id === id);
    if (!player) return null;
    const base = player.rank ?? 40;
    return {
      ...player,
      history:
        player.score === null
          ? []
          : Array.from({ length: 60 }, (_, i) => ({
              day: utcDay(Date.now() - (59 - i) * DAY),
              rank: Math.max(
                1,
                base + Math.round((59 - i) / 4 + 3 * Math.sin(i / 5))
              ),
              score: player.score!,
              commits: player.commits!,
            })),
      actions: state().actions.filter(
        (a) => a.target_github_id === player.github_id
      ),
    };
  },

  placeOptions(): PlaceOptions {
    const players = ranked();
    const most = (kind: PlacesFilters["kind"]) =>
      groupPlaces(players, kind).sort((a, b) => b.players - a.players);
    return {
      countries: most("country").map((p) => ({ ...p, country: p.name })),
      regions: most("region").map((p) => ({
        ...p,
        country: p.country!,
        region: p.name,
      })),
      cities: most("city").map((p) => ({
        ...p,
        country: p.country!,
        city: p.name,
      })),
      colleges: most("college"),
    };
  },

  listPlaces(
    p: Omit<PlacesFilters, "page"> & { limit: number; offset: number }
  ): PlaceList {
    const sort = PLACE_SORT[p.sort];
    const rows = groupPlaces(
      ranked().filter((r) => !p.country || r.country === p.country),
      p.kind,
      p.country
    )
      .filter((r) => !p.q || r.name.toLowerCase().includes(p.q.toLowerCase()))
      .sort((a, b) => {
        const order = (a[sort] ?? -1) < (b[sort] ?? -1) ? -1 : 1;
        return p.dir === "asc" ? order : -order;
      });
    return {
      total: rows.length,
      rows: rows.slice(p.offset, p.offset + p.limit),
    };
  },

  insights({
    days,
    step,
    ...place
  }: InsightFilters & { step: number }): Insights {
    const players = ranked().filter((r) => inPlace(r, place));
    const listed = players.filter((p) => p.status === "listed");
    const dayOf = (ago: number) => utcDay(Date.now() - ago * DAY);
    const daysAgo = Array.from({ length: days }, (_, i) => days - 1 - i);
    const top = (kind: PlacesFilters["kind"], from = players) =>
      groupPlaces(from, kind)
        .sort((a, b) => b.players - a.players)
        .slice(0, 10);
    const joined = (from: number, to: number) =>
      players.filter((p) => joinedAgo(p) >= from && joinedAgo(p) < to).length;
    return {
      players: players.length,
      signups: joined(0, days),
      previous_signups: joined(days, 2 * days),
      growth: daysAgo.map((ago) => {
        const day = dayOf(ago);
        return {
          day,
          signups: players.filter((p) => p.joined_at.startsWith(day)).length,
          total: players.filter((p) => p.joined_at.slice(0, 10) <= day).length,
        };
      }),
      // Snapshots began 50 days ago here: longer ranges have a start.
      board: daysAgo
        .filter((ago) => ago % step === 0 && ago < 50)
        .map((ago) => {
          const on = listed.filter(
            (p) => p.score !== null && p.joined_at.slice(0, 10) <= dayOf(ago)
          );
          const tiers = TIERS.map((tier) => [
            tier,
            on.filter((p) => tierForScore(p.score! - ago * 2) === tier).length,
          ]);
          return {
            day: dayOf(ago),
            listed: on.length,
            streaking: on.filter((p) => p.streak! > ago % 9).length,
            ...Object.fromEntries(tiers),
          };
        }),
      scores: Array.from({ length: 10 }, (_, i) => ({
        from: i * 100,
        count: listed.filter(
          (p) =>
            p.score !== null && Math.min(9, Math.floor(p.score / 100)) === i
        ).length,
      })),
      steps: {
        public: players.filter((p) => p.is_public).length,
        listed: listed.length,
        place: players.filter((p) => p.country || p.college).length,
        college: players.filter((p) => p.college).length,
      },
      countries: top("country"),
      states: top(
        "region",
        players.filter((p) => p.country === "IN")
      ),
      colleges: top("college"),
    };
  },

  overview(): Overview {
    const players = ranked();
    const listed = players.filter((p) => p.status === "listed");
    const now = Date.now();
    const since = (days: number) =>
      players.filter((p) => Date.parse(p.joined_at) >= now - days * DAY).length;
    const signups = Array.from({ length: 30 }, (_, i) => {
      const day = utcDay(now - (29 - i) * DAY);
      return {
        day,
        count: players.filter((p) => p.joined_at.startsWith(day)).length,
      };
    });
    return {
      players: players.length,
      new_7: since(7),
      previous_7: since(14) - since(7),
      new_30: signups.reduce((sum, { count }) => sum + count, 0),
      previous_30: players.filter(
        (p) => joinedAgo(p) >= 30 && joinedAgo(p) < 60
      ).length,
      listed: listed.length,
      hidden: players.filter((p) => p.status === "hidden").length,
      flagged: listed.filter((p) => p.flags.length > 0 && !p.checked).length,
      tiers: Object.fromEntries(
        TIERS.map((t) => [t, listed.filter((p) => p.tier === t).length])
      ),
      signups,
      signups_24h: Array.from({ length: 24 }, (_, i) => {
        // "2027-01-02T09"
        const hour = new Date(now - (23 - i) * 3_600_000)
          .toISOString()
          .slice(0, 13);
        return {
          hour: `${hour}:00:00+00:00`,
          count: players.filter((p) => p.joined_at.startsWith(hour)).length,
        };
      }),
    };
  },

  jobs(): JobRow[] {
    const ago = (hours: number) =>
      new Date(Date.now() - hours * 3_600_000).toISOString();
    const row = (name: string, hours: number, more?: Partial<JobRow>) => ({
      name,
      updated_at: ago(hours),
      succeeded_at: ago(hours),
      saved_on: null,
      running: false,
      unfinished: false,
      stopped: false,
      ...more,
    });
    return [
      row("leaderboard-refresh", 0.05, { running: true, succeeded_at: ago(5) }),
      row("gamification", 9, { saved_on: utcDay(Date.now()) }),
      row("goals-sync", 26),
      row("open-source", 9, { unfinished: true, succeeded_at: ago(57) }),
      row("weekly-webhooks", 9),
    ];
  },

  boards(): SavedBoard[] {
    return (["all", "month", "week"] as const).map((period, i) => ({
      period,
      generatedAt: new Date(Date.now() - (i + 1) * 5_400_000).toISOString(),
      players: 52 - i,
      outdated: i === 2,
    }));
  },

  listActions(
    limit: number,
    offset: number,
    action?: AdminActionName
  ): ActionList {
    const rows = state().actions.filter((a) => !action || a.action === action);
    return { total: rows.length, rows: rows.slice(offset, offset + limit) };
  },

  logExport(admin: Admin, note: string) {
    log(admin, "export", note);
  },

  githubIds(ids: readonly string[]): string[] {
    return state()
      .players.filter((p) => ids.includes(p.id))
      .map((p) => p.github_id);
  },

  moderate(
    action: "hide" | "restore",
    ids: readonly string[],
    reason: string,
    admin: Admin
  ): ModerationResult[] {
    return state()
      .players.filter((p) => ids.includes(p.id))
      .map((player) => {
        const { id, login } = player;
        if ((player.status === "hidden") === (action === "hide"))
          return { id, login, changed: false };
        if (action === "hide") {
          player.block = {
            reason,
            created_at: new Date().toISOString(),
            was_opted_in: player.status === "listed",
          };
          player.status = "hidden";
        } else {
          player.status = player.block?.was_opted_in ? "listed" : "opted_out";
          player.block = null;
        }
        log(admin, action, reason, player);
        return { id, login, changed: true, listed: player.status === "listed" };
      });
  },

  review(
    id: string,
    checked: boolean,
    seen: Flag[] | null,
    note: string | null,
    admin: Admin
  ) {
    const player = state().players.find((p) => p.id === id);
    if (!player) return null;
    if (player.checked === checked || player.flags.length === 0)
      return { changed: false };
    if (checked && !player.flags.every((flag) => seen?.includes(flag)))
      return { changed: false };
    player.checked = checked;
    player.review = checked
      ? { note, created_at: new Date().toISOString() }
      : null;
    log(admin, checked ? "review" : "unreview", note, player);
    return { changed: true };
  },

  listViews: (): SavedView[] =>
    state().views.toSorted((a, b) => a.name.localeCompare(b.name)),

  saveView(name: string, query: string, admin: Admin): boolean {
    const { views } = state();
    if (views.some((v) => v.name.toLowerCase() === name.toLowerCase()))
      return false;
    views.push({
      id: crypto.randomUUID(),
      name,
      query,
      owner_login: admin.login,
      created_at: new Date().toISOString(),
    });
    log(admin, "save_view", name);
    return true;
  },

  deleteView(id: string, admin: Admin): boolean {
    const { views } = state();
    const index = views.findIndex((v) => v.id === id);
    if (index < 0) return false;
    log(admin, "delete_view", views[index].name);
    views.splice(index, 1);
    return true;
  },

  growth(days: number): Growth {
    const now = Date.now();
    const today = Date.parse(utcDay(now));
    const trackedFrom = today - TRACKED_DAYS * DAY;
    const players = state().players;
    const joinedOn = (p: AdminPlayer) => Date.parse(p.joined_at.slice(0, 10));
    const recent = players.filter((p) => joinedOn(p) > today - days * DAY);
    const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * DAY;
    // New accounts join the leaderboard by default since this day.
    const listedFrom = Date.parse("2026-11-04");
    const leftBoard = (p: AdminPlayer) => p.status === "opted_out";
    return {
      days,
      signups: recent.length,
      known_source: recent.filter((p) => p.source !== null).length,
      tracking_since: new Date(trackedFrom + 36_000_000).toISOString(),
      sources: groupBy(recent, (p) => `${p.source} ${p.campaign}`).map(
        (group) => ({
          source: group[0].source,
          campaign: group[0].campaign,
          ...counts(group),
          set_goal: group.filter(setGoal).length,
        })
      ),
      members: groupBy(
        recent.filter((p) => p.via_login !== null),
        (p) => p.via_login!
      ).map((group) => {
        const member = players.find((p) => p.login === group[0].via_login)!;
        return {
          id: member.id,
          login: member.login,
          github_id: member.github_id,
          signups: group.length,
        };
      }),
      weeks: Array.from({ length: 12 }, (_, i) => {
        const week = monday - (11 - i) * 7 * DAY;
        const joined = players.filter(
          (p) => joinedOn(p) >= week && joinedOn(p) < week + 7 * DAY
        );
        const count = (test: (p: AdminPlayer) => boolean) =>
          joined.filter(test).length;
        return {
          week: utcDay(week),
          joined: joined.length,
          toured: count((p) => seed(p) % 4 !== 0),
          goal_7d: count(setGoal),
          left_board: week >= listedFrom ? count(leftBoard) : null,
          back_week_2:
            week >= trackedFrom && week + 20 * DAY <= today
              ? count(cameBack)
              : null,
        };
      }),
      active: Array.from({ length: 30 }, (_, i) => ({
        day: utcDay(today - (29 - i) * DAY),
        active_7d: 17 + Math.round(i / 4 + 2 * Math.sin(i / 3)),
      })),
      active_since: utcDay(trackedFrom),
      digest: {
        reachable: 41,
        no_email: 15,
        off: 4,
        got_one_7d: 36,
        overdue: 2,
        last_sent_at: new Date(now - 7 * 3_600_000).toISOString(),
      },
      deleted_in_period: Math.ceil(Math.min(days, TRACKED_DAYS) / 20),
      left_board_total: players.filter(
        (p) => leftBoard(p) && joinedOn(p) >= listedFrom
      ).length,
      members_total: players.length,
      features: [
        { name: "goals", users: players.filter(setGoal).length },
        { name: "insights", users: 19 },
        { name: "pinned_repos", users: 14 },
        { name: "linked_accounts", users: 8 },
        { name: "wakatime", users: 5 },
        { name: "discord", users: 4 },
        { name: "resume", users: 3 },
        { name: "webhooks", users: 2 },
        { name: "jira", users: 0 },
      ],
    };
  },

  listLinks(): AdminLink[] {
    return state()
      .links.map(withResults)
      .sort(
        (a, b) =>
          Number(a.archived_at !== null) - Number(b.archived_at !== null) ||
          Date.parse(b.created_at) - Date.parse(a.created_at)
      );
  },

  createLink(input: LinkInput, admin: Admin): CreateLinkResult {
    const { links } = state();
    if (links.some(({ code }) => code === input.code))
      return { ok: false, reason: "taken" };
    const link: DemoLink = {
      ...input,
      created_by_login: admin.login,
      created_at: new Date().toISOString(),
      archived_at: null,
      clicks: 0,
      clicks_7d: 0,
      last_click_on: null,
    };
    links.push(link);
    log(admin, "link_create", `/go/${link.code} to ${link.destination}`);
    return { ok: true, link: withResults(link) };
  },

  setLinkArchived(
    code: string,
    archived: boolean,
    admin: Admin
  ): AdminLink | null {
    const link = state().links.find((l) => l.code === code);
    if (!link) return null;
    if ((link.archived_at !== null) !== archived) {
      link.archived_at = archived ? new Date().toISOString() : null;
      log(
        admin,
        archived ? "link_archive" : "link_restore",
        `/go/${link.code} to ${link.destination}`
      );
    }
    return withResults(link);
  },
};
