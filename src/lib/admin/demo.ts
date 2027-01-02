import "server-only";
import { TIERS, tierForScore } from "@/lib/gamification/scoring";
import type { SavedBoard } from "./data";
import type { toQuery } from "./filters";
import type { Admin } from "./require-admin";
import type {
  ActionList,
  AdminAction,
  AdminActionName,
  AdminPlayer,
  Flag,
  JobRow,
  Overview,
  PlayerDetail,
  PlayerList,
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
const COUNTRIES = ["IN", "IN", "US", "DE", "BR", "IN", "GB", null];

type DemoPlayer = AdminPlayer & {
  block: PlayerDetail["block"];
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
        country: COUNTRIES[i % COUNTRIES.length],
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
        block: null,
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
  __adminDemo?: { players: DemoPlayer[]; actions: AdminAction[] };
};
const state = () =>
  (store.__adminDemo ??= { players: makePlayers(Date.now()), actions: [] });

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
  reason: string,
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
  rate: (p: AdminPlayer) => p.commits_per_day,
};

const withoutBlock = ({ block: _, ...player }: DemoPlayer): AdminPlayer =>
  player;

export const demoAdmin = {
  listPlayers(p: ReturnType<typeof toQuery>): PlayerList {
    const value = SORT_VALUE[p.sort];
    const rows = ranked()
      .filter(
        (r) =>
          (!p.q || r.login.includes(p.q.toLowerCase())) &&
          (!p.tiers || (r.tier !== null && p.tiers.includes(r.tier))) &&
          (!p.status || r.status === p.status) &&
          (!p.country || r.country === p.country) &&
          (!p.joined_from ||
            Date.parse(r.joined_at) >= Date.parse(p.joined_from)) &&
          (!p.joined_to ||
            Date.parse(r.joined_at) < Date.parse(p.joined_to) + DAY) &&
          within(r.score, p.score_min, p.score_max) &&
          within(r.commits, p.commits_min, p.commits_max) &&
          within(r.streak, p.streak_min, p.streak_max) &&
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
      rows: rows.slice(p.offset, p.offset + p.limit).map(withoutBlock),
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
      listed: listed.length,
      hidden: players.filter((p) => p.status === "hidden").length,
      flagged: listed.filter((p) => p.flags.length > 0).length,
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

  moderate(
    action: "hide" | "restore",
    id: string,
    reason: string,
    admin: Admin
  ) {
    const player = state().players.find((p) => p.id === id);
    if (!player) return null;
    const hidden = player.status === "hidden";
    if (hidden === (action === "hide"))
      return { changed: false, login: player.login };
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
    return {
      changed: true,
      login: player.login,
      listed: player.status === "listed",
    };
  },
};
