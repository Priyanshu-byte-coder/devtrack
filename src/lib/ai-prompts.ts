import {
  sanitizePromptValue,
  UNTRUSTED_DATA_NOTICE,
} from "@/lib/ai-input-safety";

/**
 * A prompt split into a trusted `system` instruction and an untrusted `data`
 * message. Callers send these as separate chat roles so user-controlled values
 * (repository names, etc.) are treated as data, not instructions. This mirrors
 * the hardened pattern already used in `lib/anthropic.ts`.
 */
export interface PromptMessages {
  /** Trusted instruction text. Contains no user-controlled values. */
  system: string;
  /** Untrusted metrics encoded as JSON, sent as a separate `user` message. */
  data: string;
}

export interface WeeklyProductivityPromptParams {
  activeDays: number;
  currentStreak: number;
  totalCommits: number;
  prsMerged: number;
  prsOpen: number;
  avgMergeTimeDays: number;
  topRepoName: string;
  trendLabel: string;
}

export const WEEKLY_INSIGHT_SYSTEM_PROMPT = `You are a senior engineering mentor reviewing a developer's GitHub activity from the past week.

${UNTRUSTED_DATA_NOTICE}

Write a warm, concise 3-sentence weekly summary. Start with a highlight, add one observation, end with one actionable tip. Address the developer as "you". No bullet points.`;

export function weeklyProductivityPrompt(
  params: WeeklyProductivityPromptParams
): PromptMessages {
  const data = {
    activeCodingDays: params.activeDays,
    currentStreakDays: params.currentStreak,
    totalCommits90d: params.totalCommits,
    prsMerged: params.prsMerged,
    prsOpen: params.prsOpen,
    avgPrMergeTimeDays: Number(params.avgMergeTimeDays.toFixed(1)),
    topRepository: sanitizePromptValue(params.topRepoName),
    activityTrendVsPriorPeriod: sanitizePromptValue(params.trendLabel, 20),
  };

  return {
    system: WEEKLY_INSIGHT_SYSTEM_PROMPT,
    data: JSON.stringify(data, null, 2),
  };
}

export interface PersonalityReportPromptParams {
  workingStyle: string;
  commitPattern: string;
  collaborationStyle: string;
  perfectionismScore: number;
  nightCommitPct: number;
  morningCommitPct: number;
  totalCommits: number;
  activeDays: number;
  longestStreak: number;
  prsMerged: number;
  avgMergeTimeDays: number;
  topRepoName: string;
  repoCount: number;
}

export const PERSONALITY_SYSTEM_PROMPT = `You are a witty developer-culture analyst generating a fun, shareable "Code Personality Report" for a software engineer based on their real GitHub activity.

${UNTRUSTED_DATA_NOTICE}

Respond with ONLY valid JSON, no markdown fences, no commentary, matching exactly this shape:
{
  "archetype": "a punchy 2-4 word developer archetype name, e.g. 'The Midnight Architect'",
  "tagline": "one short punchy sentence capturing their coding identity",
  "description": "2-3 sentences, second person ('you'), warm and specific to the data provided, no generic filler",
  "strengths": ["short strength phrase", "short strength phrase", "short strength phrase"],
  "funFact": "one playful one-line observation derived from the data"
}`;

/**
 * Builds the system instruction and untrusted data message for the AI Code
 * Personality Report. The model is asked to return strict JSON so the API route
 * can parse it directly into the PersonalityReport shape. User-controlled values
 * (the repository name) are sanitized and placed only inside the JSON data
 * message, never in the instruction text.
 */
export function personalityReportPrompt(
  params: PersonalityReportPromptParams
): PromptMessages {
  const data = {
    workingStyle: params.workingStyle,
    commitsAfter9pmPct: params.nightCommitPct,
    commitsBefore9amPct: params.morningCommitPct,
    commitPattern: params.commitPattern,
    collaborationStyle: params.collaborationStyle,
    perfectionismScore: params.perfectionismScore,
    totalCommits90d: params.totalCommits,
    activeDays: params.activeDays,
    longestStreak: params.longestStreak,
    prsMerged: params.prsMerged,
    avgPrMergeTimeDays: Number(params.avgMergeTimeDays.toFixed(1)),
    topRepository: sanitizePromptValue(params.topRepoName),
    repoCount: params.repoCount,
  };

  return {
    system: PERSONALITY_SYSTEM_PROMPT,
    data: JSON.stringify(data, null, 2),
  };
}
