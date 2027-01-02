import type { Tier } from "@/lib/gamification/scoring";

export const STATUSES = ["listed", "opted_out", "hidden"] as const;
export type PlayerStatus = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<PlayerStatus, string> = {
  listed: "Listed",
  opted_out: "Not listed",
  hidden: "Hidden",
};

/**
 * Set by admin_player_flags() in the database, which holds the limits. Judged
 * on the last 30 days.
 */
export type Flag = "commit_rate" | "pr_rate" | "burst";

export const FLAG_TEXT: Record<Flag, { label: string; rule: string }> = {
  commit_rate: {
    label: "Commit rate",
    rule: "More than 100 commits per active day in the last 30 days",
  },
  pr_rate: {
    label: "PR rate",
    rule: "More than 20 pull requests per active day in the last 30 days",
  },
  burst: {
    label: "Burst",
    rule: "Over 300 commits on fewer than 7 days of the last 30, with no reviews",
  },
};

/**
 * One row of admin_players(). Stats are null for a player never ranked.
 * `commits`, `prs` and `reviews` are lifetime totals, `active_days` covers the
 * last year, and the rate and flags come from the *_30d numbers.
 */
export interface AdminPlayer {
  id: string;
  github_id: string;
  login: string;
  joined_at: string;
  country: string | null;
  region: string | null;
  city: string | null;
  college: string | null;
  /** One key per college, whatever the spelling (users.college_key). */
  college_key: string | null;
  is_sponsor: boolean;
  has_email: boolean;
  is_public: boolean;
  status: PlayerStatus;
  rank: number | null;
  score: number | null;
  tier: Tier | null;
  streak: number | null;
  commits: number | null;
  prs: number | null;
  reviews: number | null;
  active_days: number | null;
  repos: number | null;
  stats_on: string | null;
  level: number | null;
  xp: number | null;
  commits_30d: number | null;
  prs_30d: number | null;
  reviews_30d: number | null;
  active_days_30d: number | null;
  /** Null without active days in the last 30. */
  commits_per_day: number | null;
  flags: Flag[];
  /**
   * An admin looked at these flags. Ends after 30 days, and before that when a
   * new kind of flag appears or the number a flag judges is over half as high
   * again as it was then: the rate, or for `burst` the commits.
   */
  checked: boolean;
  /** First known source. Null when unknown, which is not "direct". */
  source: string | null;
  campaign: string | null;
  /** The member whose page or link brought them here. */
  via_login: string | null;
}

export type AdminActionName =
  | "hide"
  | "restore"
  | "export"
  | "link_create"
  | "link_archive"
  | "link_restore"
  | "review"
  | "unreview"
  | "save_view"
  | "delete_view";

export interface AdminAction {
  id: string;
  actor_id: string;
  actor_login: string;
  action: AdminActionName;
  target_id: string | null;
  /** Stays the same when the player deletes their account and comes back. */
  target_github_id: string | null;
  target_login: string | null;
  reason: string | null;
  created_at: string;
}

export interface PlayerDetail extends AdminPlayer {
  block: { reason: string; created_at: string; was_opted_in: boolean } | null;
  /** The last mark, also when `checked` has ended since. */
  review: { note: string | null; created_at: string } | null;
  history: { day: string; rank: number; score: number; commits: number }[];
  actions: AdminAction[];
}

export interface PlayerList {
  total: number;
  rows: AdminPlayer[];
  /** Every source seen so far. */
  sources: string[];
}

export interface Overview {
  players: number;
  /** The last 7 times 24 hours, and the 7 before those. */
  new_7: number;
  previous_7: number;
  /** The same 30 UTC days as `signups`, and the 30 before those. */
  new_30: number;
  previous_30: number;
  listed: number;
  hidden: number;
  /** Listed, flagged and not checked: the players on the Review page. */
  flagged: number;
  tiers: Partial<Record<Tier, number>>;
  signups: { day: string; count: number }[];
  /** 24 hours, oldest first. The last one is still running. */
  signups_24h: { hour: string; count: number }[];
}

export const PLACE_KINDS = ["country", "region", "city", "college"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** A country, state, city or college. `name` is a code for a country. */
export interface PlaceStats {
  key: string;
  name: string;
  /** For a college, the country the list is filtered by. */
  country: string | null;
  region: string | null;
  players: number;
  listed: number;
  /** UTC days, like the overview. */
  new_30: number;
  previous_30: number;
  average_score: number | null;
  top: { id: string; login: string; score: number } | null;
}

export interface PlaceList {
  total: number;
  rows: PlaceStats[];
}

/** What the place filters offer, most players first. */
export interface PlaceOptions {
  countries: { country: string; players: number }[];
  regions: { country: string; region: string; players: number }[];
  cities: {
    country: string;
    region: string | null;
    city: string;
    players: number;
  }[];
  colleges: { key: string; name: string; players: number }[];
}

export type BoardDay = {
  day: string;
  listed: number;
  streaking: number;
} & Record<Tier, number>;

interface PlaceCount {
  key: string;
  name: string;
  players: number;
}

export interface Insights {
  players: number;
  signups: number;
  previous_signups: number;
  growth: { day: string; signups: number; total: number }[];
  /**
   * Every `step` days back from the newest saved day, oldest first. Days that
   * weren't saved are missing; zeros are real.
   */
  board: BoardDay[];
  /** Listed players per 100 points; the last one includes 1000. */
  scores: { from: number; count: number }[];
  steps: { public: number; listed: number; place: number; college: number };
  countries: PlaceCount[];
  states: PlaceCount[];
  colleges: PlaceCount[];
}

export interface SavedView {
  id: string;
  name: string;
  query: string;
  owner_login: string;
  created_at: string;
}

export interface ActionList {
  total: number;
  rows: AdminAction[];
}

export interface JobRow {
  name: string;
  /** Last start or stop, whatever the result. */
  updated_at: string;
  /** Last run that finished its work. Null until the first one is recorded. */
  succeeded_at: string | null;
  /** UTC day of the newest saved ranks. Only on `gamification`. */
  saved_on: string | null;
  running: boolean;
  unfinished: boolean;
  stopped: boolean;
}

/**
 * `came_back` counts visits 7 or more days after joining. Only the accounts in
 * `could_return` can have one: they joined at least 7 days ago, and not before
 * visits were recorded. Say "3 of 11" with both, and nothing when it is 0.
 */
interface Returning {
  could_return: number;
  came_back: number;
}

export interface GrowthSource extends Returning {
  /** Null when unknown, which is not "direct". */
  source: string | null;
  campaign: string | null;
  signups: number;
  /** Ever set a goal that still exists. */
  set_goal: number;
}

export interface GrowthWeek {
  /** Monday, UTC. */
  week: string;
  joined: number;
  /** Finished or closed the tour. */
  toured: number;
  /** Set a goal within 7 days of joining. Still rising for the newest two. */
  goal_7d: number;
  /**
   * Took themselves off the leaderboard. Null for weeks before new accounts
   * joined it by default.
   */
  left_board: number | null;
  /**
   * Visited on days 7 to 13 after joining. Null until those days are over for
   * the whole week, and for weeks that began before visits were recorded.
   */
  back_week_2: number | null;
}

/** What a member has used or connected. */
export const FEATURE_LABEL = {
  goals: "Goals",
  linked_accounts: "Linked GitHub accounts",
  pinned_repos: "Pinned repositories",
  discord: "Discord reminders",
  wakatime: "WakaTime",
  jira: "Jira",
  webhooks: "Webhooks",
  insights: "Summaries and insights",
  resume: "Resume",
} as const;
export type Feature = keyof typeof FEATURE_LABEL;

/**
 * admin_growth(). `signups`, `known_source`, `sources`, `members` and
 * `deleted_in_period` cover the last `days` UTC days including today; the rest
 * doesn't depend on the period. Only accounts that still exist are counted,
 * so past numbers fall when someone deletes theirs.
 */
export interface Growth {
  days: number;
  signups: number;
  known_source: number;
  /** When the first sign-up was recorded with or without a source. */
  tracking_since: string | null;
  /** Most sign-ups first. */
  sources: GrowthSource[];
  /** The 20 members who brought the most people. */
  members: { id: string; login: string; github_id: string; signups: number }[];
  /** The last 12 weeks, oldest first. */
  weeks: GrowthWeek[];
  /**
   * People who visited in the 7 days up to and including `day`, for up to 30
   * days. Empty until visits have been recorded for 7 days.
   */
  active: { day: string; active_7d: number }[];
  /** First day with a recorded visit. */
  active_since: string | null;
  digest: {
    reachable: number;
    no_email: number;
    off: number;
    got_one_7d: number;
    /** Reachable and active, but nothing sent for over 8 days. */
    overdue: number;
    last_sent_at: string | null;
  };
  deleted_in_period: number;
  /** Members since 4 November 2026 who took themselves off the leaderboard. */
  left_board_total: number;
  /** Everyone with an account, for the share in `features`. */
  members_total: number;
  features: { name: Feature; users: number }[];
}

/** One row of admin_list_links(). */
export interface AdminLink extends Returning {
  code: string;
  name: string;
  destination: string;
  source: string;
  medium: string;
  campaign: string;
  note: string | null;
  created_by_login: string;
  created_at: string;
  archived_at: string | null;
  clicks: number;
  clicks_7d: number;
  last_click_on: string | null;
  signups: number;
}

export type CreateLinkResult =
  { ok: true; link: AdminLink } | { ok: false; reason: "taken" };
