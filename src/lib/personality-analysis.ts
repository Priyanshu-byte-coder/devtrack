import { defaultLocale, type AppLocale } from "@/i18n/config";
import { getMessagesForLocale } from "@/i18n/messages";
import { STREAK_LOOKBACK_DAYS } from "./streak-config";

/**
 * Deterministic scoring for the AI Code Personality Report.
 *
 * Every dimension here is computed directly from metrics DevTrack already
 * gathers (no new GitHub API calls). This module is the single source of
 * truth for the *numbers* — the Groq prompt only ever turns these numbers
 * into prose/an archetype name. If Groq is unavailable, `buildFallbackReport`
 * produces a complete report from these same dimensions so the page never
 * dead-ends on a missing AI key or a rate limit.
 */

export interface PersonalityTimeBlocks {
  morning: number;
  afternoon: number;
  evening: number;
  night: number;
}

export interface PersonalityInputMetrics {
  timeBlocks: PersonalityTimeBlocks;
  /** Commits at 05:00–08:59 and 21:00–04:59, the ranges the prompt names. Absent in older cached responses. */
  edgeHours?: { before9am: number; after9pm: number };
  totalCommits: number;
  activeDays: number;
  longestStreak: number;
  currentStreak: number;
  prsMerged: number;
  prsOpen: number;
  avgMergeTimeDays: number;
  /** Repo with the most commits in the window; null when there is none. */
  topRepoName: string | null;
  repoCount: number;
  /**
   * Repos in repoCount owned by another user or an organization. Committing
   * to your own repos is not collaboration, so only these count towards it.
   * Defaults to 0.
   */
  externalRepoCount?: number;
  /** Merged PRs in repos owned by others, for the same reason. Defaults to 0. */
  externalPrsMerged?: number;
  /**
   * Other people's pull requests the user reviewed in the PR window (30
   * days). Reviews on the user's own PRs, such as replies to review
   * comments, don't count. Defaults to 0.
   */
  prsReviewed?: number;
  /**
   * Reviews in which the user requested changes. GitHub doesn't allow this
   * on your own PR, so these are always reviews of someone else's work.
   * Defaults to 0.
   */
  changesRequested?: number;
  commitsByDay: { date: string; count: number }[];
  /**
   * Number of days the commitsByDay window covers. The contributions API
   * only returns days that have commits, so days missing from
   * commitsByDay are treated as zero-commit days. Defaults to
   * commitsByDay.length (no padding).
   */
  windowDays?: number;
}

export type WorkingStyle = "Night Owl" | "Early Bird" | "9-to-5 Developer";
export type CommitPattern = "Sprinter" | "Marathoner";
export type CollaborationStyle =
  "Solo Coder" | "Team Player" | "Open Source Hero";

export interface PersonalityDimensions {
  workingStyle: WorkingStyle;
  commitPattern: CommitPattern;
  collaborationStyle: CollaborationStyle;
  perfectionismScore: number; // 0-100
  nightCommitPct: number; // 0-100
  morningCommitPct: number; // 0-100
}

export interface PersonalityReport extends PersonalityDimensions {
  archetype: string;
  tagline: string;
  description: string;
  strengths: string[];
  funFact: string;
  source: "ai" | "fallback";
  locale?: AppLocale;
  timeZone?: string;
}

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}

/**
 * Standard deviation of daily commit counts, normalised against the mean,
 * gives a simple "burstiness" signal: a high coefficient of variation means
 * a few huge days (Sprinter), a low one means steady daily output (Marathoner).
 */
function commitBurstiness(
  commitsByDay: { count: number }[],
  windowDays: number = commitsByDay.length
): number {
  const counts = commitsByDay.map((d) => d.count);
  // commitsByDay is sparse (only days with commits), so every day in the
  // window that is missing from it counts as a zero-commit day.
  const n = Math.max(windowDays, counts.length);
  if (n === 0) return 0;

  const mean = counts.reduce((s, c) => s + c, 0) / n;
  if (mean === 0) return 0;

  const zeroDays = n - counts.length;
  const variance =
    (counts.reduce((s, c) => s + (c - mean) ** 2, 0) + zeroDays * mean ** 2) /
    n;
  const stdDev = Math.sqrt(variance);

  return stdDev / mean; // coefficient of variation
}

/** Repos owned by others a user must commit to for "Open Source Hero". */
const OPEN_SOURCE_HERO_EXTERNAL_REPOS = 3;

/** Other people's PRs reviewed in 30 days for the full review volume. */
const REVIEWED_PRS_FOR_FULL_SCORE = 10;

/** Fewest commits in the window before a working style can be read. */
export const MIN_PERSONALITY_COMMITS = 10;

/** Fewest distinct days with commits; one busy day says nothing about rhythm. */
export const MIN_PERSONALITY_ACTIVE_DAYS = 3;

/**
 * Whether the commit window holds enough activity to describe a working
 * style. With no or almost no commits every dimension falls through to its
 * default ("9-to-5 Developer", "Marathoner"), which reads as a confident
 * "The Steady Builder" for someone who hasn't committed at all.
 *
 * Uses the 90-day commitsByDay rather than activeDays, which comes from the
 * 365-day streak window.
 */
export function hasEnoughActivityForPersonality(
  metrics: Pick<PersonalityInputMetrics, "commitsByDay">
): boolean {
  let commits = 0;
  let activeDays = 0;
  for (const day of metrics.commitsByDay) {
    if (day.count > 0) {
      commits += day.count;
      activeDays += 1;
    }
  }
  return (
    commits >= MIN_PERSONALITY_COMMITS &&
    activeDays >= MIN_PERSONALITY_ACTIVE_DAYS
  );
}

export function computePersonalityDimensions(
  metrics: PersonalityInputMetrics
): PersonalityDimensions {
  const { timeBlocks, activeDays, totalCommits } = metrics;

  const totalTimedCommits =
    timeBlocks.morning +
    timeBlocks.afternoon +
    timeBlocks.evening +
    timeBlocks.night;

  // The prompt and labels promise "after 9pm" / "before 9am", which the 6/12/18/22
  // blocks do not measure, so prefer edgeHours when the contributions route sent it.
  const nightCount = metrics.edgeHours?.after9pm ?? timeBlocks.night;
  const morningCount = metrics.edgeHours?.before9am ?? timeBlocks.morning;
  const nightCommitPct = pct(nightCount, totalTimedCommits);
  const morningCommitPct = pct(morningCount, totalTimedCommits);

  const meetsThreshold = (count: number) =>
    totalTimedCommits > 0 && count * 100 >= totalTimedCommits * 35;

  let workingStyle: WorkingStyle = "9-to-5 Developer";
  // When both shares pass the threshold, the larger one decides (a tie stays Night Owl).
  if (meetsThreshold(nightCount) && nightCount >= morningCount) {
    workingStyle = "Night Owl";
  } else if (meetsThreshold(morningCount)) {
    workingStyle = "Early Bird";
  }

  const burstiness = commitBurstiness(metrics.commitsByDay, metrics.windowDays);
  const commitPattern: CommitPattern =
    burstiness >= 1.1 ? "Sprinter" : "Marathoner";

  // Only repos owned by others count: committing to many of your own repos
  // says nothing about working with other people.
  const externalRepoCount = metrics.externalRepoCount ?? 0;
  const externalPrsMerged = metrics.externalPrsMerged ?? 0;
  let collaborationStyle: CollaborationStyle = "Solo Coder";
  if (
    externalRepoCount >= OPEN_SOURCE_HERO_EXTERNAL_REPOS ||
    externalPrsMerged >= 15
  ) {
    collaborationStyle = "Open Source Hero";
  } else if (externalRepoCount >= 1 || externalPrsMerged >= 4) {
    collaborationStyle = "Team Player";
  }

  // Perfectionism proxy: reviewing other people's work carefully + a
  // consistent daily cadence, scaled to a 0-100 band. The review half used to
  // come from how long the user's own PRs took to merge, which is mostly time
  // spent waiting for someone else and says nothing about how they review.
  const prsReviewed = Math.max(metrics.prsReviewed ?? 0, 0);
  const reviewVolume = Math.min(prsReviewed / REVIEWED_PRS_FOR_FULL_SCORE, 1);
  // Share of reviewed PRs where the user asked for changes rather than only
  // approving; scaled by volume so one review can't earn the bonus.
  const changesRequestedShare =
    prsReviewed > 0
      ? Math.min(Math.max(metrics.changesRequested ?? 0, 0) / prsReviewed, 1)
      : 0;
  const reviewThoroughness = reviewVolume * (40 + 20 * changesRequestedShare); // up to 60 pts
  const consistency = Math.min(activeDays / STREAK_LOOKBACK_DAYS, 1) * 40; // up to 40 pts
  const perfectionismScore = Math.round(reviewThoroughness + consistency);

  return {
    workingStyle,
    commitPattern,
    collaborationStyle,
    perfectionismScore: Math.max(0, Math.min(100, perfectionismScore)),
    nightCommitPct,
    morningCommitPct,
  };
}

interface PersonalityCatalog {
  personality: {
    fallback: {
      archetypes: Record<string, string>;
      tagline: string;
      description: string;
      streakClause: string;
      days: { one: string; other: string };
      funFactMerged: { one: string; other: string };
      funFactNone: string;
      strengths: {
        fastUnderPressure: string;
        steadyOutput: string;
        deepFocus: string;
        strongCollaborator: string;
        thoroughReviewer: string;
        shipsQuickly: string;
      };
    };
    enums: {
      workingStyle: Record<WorkingStyle, string>;
      commitPattern: Record<CommitPattern, string>;
      collaborationStyle: Record<CollaborationStyle, string>;
    };
  };
}

/** The request locale's catalog, with English filling any missing keys. */
async function loadPersonalityCatalog(
  locale: AppLocale
): Promise<PersonalityCatalog["personality"]> {
  const messages = await getMessagesForLocale(locale);
  return (messages as unknown as PersonalityCatalog).personality;
}

/** Replaces `{name}` placeholders in a message-catalog template. */
function fillTemplate(
  template: string,
  values: Record<string, string | number>
): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match
  );
}

const ARCHETYPE_BY_STYLE: Record<
  WorkingStyle,
  Record<CommitPattern, string>
> = {
  "Night Owl": {
    Sprinter: "The Midnight Architect",
    Marathoner: "The Nocturnal Craftsman",
  },
  "Early Bird": {
    Sprinter: "The Dawn Raider",
    Marathoner: "The Sunrise Strategist",
  },
  "9-to-5 Developer": {
    Sprinter: "The Deadline Sprinter",
    Marathoner: "The Steady Builder",
  },
};

/**
 * Used when Groq is not configured, rate-limited, or returns malformed
 * output. Keeps the dimensions identical to the AI path — only the prose
 * is templated instead of generated — so the report is never empty.
 */
export async function buildFallbackReport(
  dims: PersonalityDimensions,
  metrics: Pick<PersonalityInputMetrics, "longestStreak" | "prsMerged">,
  locale: AppLocale = defaultLocale
): Promise<PersonalityReport> {
  const archetype = ARCHETYPE_BY_STYLE[dims.workingStyle][dims.commitPattern];
  const { longestStreak, prsMerged } = metrics;
  const { fallback: copy, enums } = await loadPersonalityCatalog(locale);

  const streakClause =
    longestStreak > 0
      ? fillTemplate(copy.streakClause, {
          streak: longestStreak,
          days: longestStreak === 1 ? copy.days.one : copy.days.other,
        })
      : "";

  // prsMerged counts pull requests opened in the metrics window (30 days by
  // default), not lifetime merges, so zero means none in this period.
  const funFact =
    prsMerged > 0
      ? fillTemplate(
          prsMerged === 1 ? copy.funFactMerged.one : copy.funFactMerged.other,
          { count: prsMerged }
        )
      : copy.funFactNone;

  const workingStyleLabel = enums.workingStyle[dims.workingStyle];
  // English and Hindi taglines open with the label. Spanish and Portuguese
  // place it mid-sentence, so it is lowercased there. Devanagari is unchanged
  // by toLowerCase(); the description always uses it mid-sentence.
  const taglineWorkingStyle =
    locale === "es" || locale === "pt-BR"
      ? workingStyleLabel.toLowerCase()
      : workingStyleLabel;

  return {
    ...dims,
    archetype: copy.archetypes[archetype] ?? archetype,
    tagline: fillTemplate(copy.tagline, {
      workingStyle: taglineWorkingStyle,
      commitPattern: enums.commitPattern[dims.commitPattern].toLowerCase(),
    }),
    description: fillTemplate(copy.description, {
      workingStyle: workingStyleLabel.toLowerCase(),
      commitPattern: enums.commitPattern[dims.commitPattern].toLowerCase(),
      collaborationStyle: enums.collaborationStyle[dims.collaborationStyle],
      streakClause,
    }),
    strengths: [
      dims.commitPattern === "Sprinter"
        ? copy.strengths.fastUnderPressure
        : copy.strengths.steadyOutput,
      dims.collaborationStyle === "Solo Coder"
        ? copy.strengths.deepFocus
        : copy.strengths.strongCollaborator,
      dims.perfectionismScore >= 50
        ? copy.strengths.thoroughReviewer
        : copy.strengths.shipsQuickly,
    ],
    funFact,
    source: "fallback",
  };
}
