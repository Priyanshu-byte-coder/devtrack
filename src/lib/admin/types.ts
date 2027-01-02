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
 * One row of admin_player_rows(). Stats are null for a player never ranked.
 * `commits`, `prs` and `reviews` are lifetime totals, `active_days` covers the
 * last year, and the rate and flags come from the *_30d numbers.
 */
export interface AdminPlayer {
  id: string;
  github_id: string;
  login: string;
  joined_at: string;
  country: string | null;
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
  | "link_restore";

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
  history: { day: string; rank: number; score: number; commits: number }[];
  actions: AdminAction[];
}

export interface PlayerList {
  total: number;
  rows: AdminPlayer[];
  countries: string[];
  /** Every source seen so far. */
  sources: string[];
}

export interface Overview {
  players: number;
  new_7: number;
  /** Sign-ups in the 7 days before those of new_7. */
  prev_7: number;
  /** The same 30 UTC days as `signups`. */
  new_30: number;
  listed: number;
  hidden: number;
  flagged: number;
  tiers: Partial<Record<Tier, number>>;
  signups: { day: string; count: number }[];
  /** 24 hours, oldest first. The last one is still running. */
  signups_24h: { hour: string; count: number }[];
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
  countries: { country: string | null; users: number; new_30d: number }[];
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
