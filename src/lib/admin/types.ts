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
}

export type AdminActionName = "hide" | "restore" | "export";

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
  listed: number;
  hidden: number;
  flagged: number;
  tiers: Partial<Record<Tier, number>>;
  signups: { day: string; count: number }[];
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
