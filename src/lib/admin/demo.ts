import "server-only";
import { TIERS, tierForScore } from "@/lib/gamification/scoring";
import { normalizeCollegeKey } from "@/lib/places";
import type { ModerationResult, SavedBoard } from "./data";
import type {
  InsightFilters,
  PlaceFilters,
  PlacesFilters,
  toQuery,
} from "./filters";
import type { Admin } from "./require-admin";
import type {
  ActionList,
  AdminAction,
  AdminActionName,
  AdminPlayer,
  Flag,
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

type DemoPlayer = AdminPlayer & {
  block: PlayerDetail["block"];
  review: PlayerDetail["review"];
};

function makePlayers(now: number): DemoPlayer[] {
  const today = new Date(now).toISOString().slice(0, 10);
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
      const days = flags.includes("burst") ? 6 : active_days;
      const [country, region, city, college] = PLACES[i % PLACES.length];
      const commits = flags.includes("commit_rate")
        ? days * 940
        : 4200 - i * 65;
      return {
        id: `demo-${i + 1}`,
        // Far above any real account id.
        github_id: String(900_000_000_000_001 + i),
        login: `${name}_${suffix}`,
        joined_at: new Date(
          now - ((i * 37) % 120) * DAY - 3_600_000
        ).toISOString(),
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
        commits,
        prs: flags.includes("pr_rate") ? days * 32 : 380 - i * 6,
        reviews: flags.includes("burst") ? 0 : 90 - i,
        active_days: days,
        repos: 24 - (i % 20),
        stats_on: today,
        level: Math.max(1, 60 - i),
        xp: 90_000 - i * 1_400,
        commits_per_day: Math.floor(commits / days),
        flags,
        checked: false,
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
    commits_per_day: null,
  });
  return players;
}

// Pages and route handlers can be separate copies of this module.
const store = globalThis as typeof globalThis & {
  __adminDemo?: {
    players: DemoPlayer[];
    actions: AdminAction[];
    views: SavedView[];
  };
};
const state = () =>
  (store.__adminDemo ??= {
    players: makePlayers(Date.now()),
    actions: [],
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

const plain = ({
  block: _block,
  review: _review,
  ...player
}: DemoPlayer): AdminPlayer => player;

const inPlace = (r: AdminPlayer, p: PlaceFilters) =>
  (!p.countries || (r.country !== null && p.countries.includes(r.country))) &&
  (!p.region || r.region?.toLowerCase() === p.region.toLowerCase()) &&
  (!p.city || r.city?.toLowerCase() === p.city.toLowerCase()) &&
  (!p.college || r.college_key === p.college);

const joinedAgo = (p: AdminPlayer) =>
  (Date.now() - Date.parse(p.joined_at)) / DAY;

/** Places with their players. The demo types a place one way, bar a college. */
function groupPlaces(
  players: AdminPlayer[],
  kind: PlacesFilters["kind"]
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
      country: kind === "college" ? null : members[0].country,
      region: kind === "region" || kind === "city" ? members[0].region : null,
      players: members.length,
      listed: members.filter((p) => p.status === "listed").length,
      new_30: members.filter((p) => joinedAgo(p) <= 30).length,
      previous_30: members.filter(
        (p) => joinedAgo(p) > 30 && joinedAgo(p) <= 60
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
      countries: ["BR", "DE", "GB", "IN", "US"],
    };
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
              day: new Date(Date.now() - (59 - i) * DAY)
                .toISOString()
                .slice(0, 10),
              rank: Math.max(
                1,
                base + Math.round((59 - i) / 4 + 3 * Math.sin(i / 5))
              ),
              score: player.score!,
              commits: player.commits!,
            })),
      actions: state().actions.filter((a) => a.target_id === id),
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
      p.kind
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
    const dayOf = (ago: number) =>
      new Date(Date.now() - ago * DAY).toISOString().slice(0, 10);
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
    const since = (days: number) =>
      players.filter((p) => Date.parse(p.joined_at) >= Date.now() - days * DAY)
        .length;
    return {
      players: players.length,
      new_7: since(7),
      new_30: since(30),
      previous_7: since(14) - since(7),
      previous_30: since(60) - since(30),
      listed: listed.length,
      hidden: players.filter((p) => p.status === "hidden").length,
      flagged: listed.filter((p) => p.flags.length > 0 && !p.checked).length,
      tiers: Object.fromEntries(
        TIERS.map((t) => [t, listed.filter((p) => p.tier === t).length])
      ),
      signups: Array.from({ length: 30 }, (_, i) => {
        const day = new Date(Date.now() - (29 - i) * DAY)
          .toISOString()
          .slice(0, 10);
        return {
          day,
          count: players.filter((p) => p.joined_at.startsWith(day)).length,
        };
      }),
    };
  },

  jobs(): JobRow[] {
    const row = (name: string, hours: number, more?: Partial<JobRow>) => ({
      name,
      updated_at: new Date(Date.now() - hours * 3_600_000).toISOString(),
      running: false,
      unfinished: false,
      stopped: false,
      ...more,
    });
    return [
      row("leaderboard-refresh", 0.05, { running: true }),
      row("gamification", 9),
      row("goals-sync", 26),
      row("open-source", 9, { unfinished: true }),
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

  review(id: string, checked: boolean, note: string | null, admin: Admin) {
    const player = state().players.find((p) => p.id === id);
    if (!player) return null;
    if (player.checked === checked || player.flags.length === 0)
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
};
