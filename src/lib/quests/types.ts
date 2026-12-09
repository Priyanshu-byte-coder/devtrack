import type { GoalSyncUnit } from "@/lib/goals-sync-utils";

export type QuestUnit = GoalSyncUnit;

/** What's open right now that the player could act on (public repos only). */
export interface Opportunity {
  count: number;
  /** The public repo holding the most of these items, from the sampled page. */
  topRepo: string | null;
  topRepoCount: number;
}

export interface QuestSignals {
  /** Counts over the last 28 days, using goal sync's own queries. */
  baseline: Record<QuestUnit, number>;
  reviewsWaiting: Opportunity;
  assignedOpen: Opportunity;
  /** Open PRs in the player's own repos. */
  ownOpenPRs: Opportunity;
  /** Open PRs in other people's repos. */
  ossOpenPRs: Opportunity;
}

export type QuestId =
  | "review-queue"
  | "land-pr"
  | "close-assigned"
  | "oss-merge"
  | "steady-commits"
  | "warm-up"
  | "first-review"
  | "report-issue";

export type QuestDifficulty = "easy" | "normal" | "stretch";

/**
 * A fact a quest is built on. The model may only quote numbers and repos
 * that appear in its quest's facts or target.
 */
export type QuestFact =
  | {
      kind: "waiting";
      what: "reviews" | "assigned" | "ownPrs" | "ossPrs";
      count: number;
      repo?: string;
      repoCount?: number;
    }
  | { kind: "recent"; unit: QuestUnit; count: number };

export interface QuestCandidate {
  id: QuestId;
  unit: QuestUnit;
  target: number;
  repo: string | null;
  difficulty: QuestDifficulty;
  /** XP the activity already earns (XP_PER). Shown, never added. */
  xp: number;
  facts: QuestFact[];
}

/** A quest on the board. `title` and `why` are set only when the model wrote them. */
export interface Quest extends QuestCandidate {
  title?: string;
  why?: string;
}

export type QuestIntroKey =
  "reviews" | "landPr" | "issues" | "openSource" | "steady" | "fresh" | "empty";

export type QuestFallbackReason =
  | "no-key"
  | "quota"
  | "http"
  | "timeout"
  | "truncated"
  | "invalid"
  | "no-candidates";

export interface QuestBoard {
  version: 1;
  /** ISO week, e.g. "2026-W49". */
  week: string;
  weekNumber: number;
  /** Sunday of this week (YYYY-MM-DD), the quests' deadline. */
  deadline: string;
  generatedAt: string;
  source: "ai" | "template";
  fallbackReason?: QuestFallbackReason;
  model?: string;
  /** Bit's line, when the model wrote it; otherwise the client renders `introKey`. */
  intro?: string;
  introKey: QuestIntroKey;
  quests: Quest[];
  /** questId -> goal id, for quests the player accepted. */
  accepted: Partial<Record<QuestId, string>>;
  lastWeek?: { offered: number; accepted: number; completed: number };
}
