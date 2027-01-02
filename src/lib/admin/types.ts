import type { Tier } from "@/lib/gamification/scoring";

export const STATUSES = ["listed", "opted_out", "hidden"] as const;
export type PlayerStatus = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<PlayerStatus, string> = {
  listed: "Listed",
  opted_out: "Not listed",
  hidden: "Hidden",
};

/** Set by admin_player_flags() in the database, which holds the limits. */
export type Flag = "commit_rate" | "pr_rate" | "burst";

export const FLAG_TEXT: Record<Flag, { label: string; rule: string }> = {
  commit_rate: {
    label: "Commit rate",
    rule: "More than 100 commits per active day",
  },
  pr_rate: {
    label: "PR rate",
    rule: "More than 20 pull requests per active day",
  },
  burst: {
    label: "Burst",
    rule: "Over 1,000 commits in under 10 active days, with no reviews",
  },
};

/** One row of admin_player_rows(). Stats are null for a player never ranked. */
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
  commits_per_day: number | null;
  flags: Flag[];
  /** An admin looked at these flags, and the numbers are still much the same. */
  checked: boolean;
}

export type AdminActionName =
  | "hide"
  | "restore"
  | "export"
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
  target_login: string | null;
  reason: string | null;
  created_at: string;
}

export interface PlayerDetail extends AdminPlayer {
  block: { reason: string; created_at: string; was_opted_in: boolean } | null;
  review: { note: string | null; created_at: string } | null;
  history: { day: string; rank: number; score: number; commits: number }[];
  actions: AdminAction[];
}

export interface PlayerList {
  total: number;
  rows: AdminPlayer[];
  countries: string[];
}

export interface Overview {
  players: number;
  new_7: number;
  new_30: number;
  previous_7: number;
  previous_30: number;
  listed: number;
  hidden: number;
  flagged: number;
  tiers: Partial<Record<Tier, number>>;
  signups: { day: string; count: number }[];
}

export const PLACE_KINDS = ["country", "region", "city", "college"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** A country, state, city or college. `name` is a code for a country. */
export interface PlaceStats {
  key: string;
  name: string;
  country: string | null;
  region: string | null;
  players: number;
  listed: number;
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
  /** Only days that were saved. */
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
  updated_at: string;
  running: boolean;
  unfinished: boolean;
  stopped: boolean;
}
