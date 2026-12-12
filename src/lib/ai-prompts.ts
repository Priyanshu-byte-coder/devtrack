import type { AppLocale } from "@/i18n/config";
import { aiLanguageInstruction } from "@/lib/ai-language";

/**
 * Shown instead of a repository name when the user has no repository activity
 * in the window. Sending a placeholder such as "unknown" reads to the model as
 * a real repo name, and it then praises the user's work on "unknown".
 */
export const NO_TOP_REPO =
  "none (no repository activity in the last 90 days; do not name a repository)";

/**
 * The median merge time as both prompts state it. `days` comes from a median
 * in whole hours, so "x.x days" alone turned every median up to about an hour
 * into "0.0 days" and a few hours into "0.1 days". Under a day it is given in
 * hours instead.
 */
export function mergeTimeLabel(days: number): string {
  const hours = Math.round(days * 24);
  if (hours < 1) return "under 1 hour";
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  return `${days.toFixed(1)} days`;
}

export interface WeeklyProductivityPromptParams {
  /** Days with commits in the last 90 days. */
  activeDays: number;
  currentStreak: number;
  /** Commits in the last 90 days. */
  totalCommits: number;
  /** Pull requests merged in the last 30 days. */
  prsMerged: number;
  /** Pull requests open now. */
  prsOpen: number;
  /** Median days to merge over the last 30 days; null when none were merged. */
  medianMergeTimeDays: number | null;
  /** Repo with the most commits in the last 90 days; null when there is none. */
  topRepoName: string | null;
  /** Change in commits over the last 45 days against the 45 days before. */
  trendLabel: string;
  /** UI locale; the summary is written in this language. Defaults to English. */
  locale?: AppLocale;
}

export function weeklyProductivityPrompt(
  params: WeeklyProductivityPromptParams
): string {
  // Without merged PRs there is no merge time; sending 0 reads as instant merges
  const mergeTime =
    params.medianMergeTimeDays === null
      ? "no PRs merged"
      : mergeTimeLabel(params.medianMergeTimeDays);

  const languageInstruction = params.locale
    ? aiLanguageInstruction(params.locale)
    : "";

  return `You are a senior engineering mentor reviewing a developer's recent GitHub activity.

Here is their data:
- Active coding days (90d): ${params.activeDays}
- Current streak: ${params.currentStreak} days
- Total commits (90d): ${params.totalCommits}
- PRs merged (30d): ${params.prsMerged}, open now: ${params.prsOpen}
- Median PR merge time (30d): ${mergeTime}
- Top repository: ${params.topRepoName ?? NO_TOP_REPO}
- Activity trend (commits, last 45 days vs the 45 days before): ${params.trendLabel}

Write a warm, concise 3-sentence summary. Start with a highlight, add one observation, end with one actionable tip. Use only the figures above, for the periods they state. Address the developer as "you". No bullet points.${
    languageInstruction ? ` ${languageInstruction}` : ""
  }`;
}

export interface PersonalityReportPromptParams {
  workingStyle: string;
  commitPattern: string;
  collaborationStyle: string;
  perfectionismScore: number;
  /** Other people's PRs reviewed in the last 30 days. */
  prsReviewed: number;
  /** Reviews in the last 30 days that requested changes. */
  changesRequested: number;
  nightCommitPct: number;
  morningCommitPct: number;
  totalCommits: number;
  /** Days with commits in the last 365 days. */
  activeDays: number;
  /** Longest streak in the last 365 days. */
  longestStreak: number;
  prsMerged: number;
  /** Median days to merge over the last 30 days; null when none were merged. */
  medianMergeTimeDays: number | null;
  /** Repo with the most commits in the last 90 days; null when there is none. */
  topRepoName: string | null;
  repoCount: number;
  /** UI locale; the report prose is written in this language. Defaults to English. */
  locale?: AppLocale;
}

/**
 * Builds the prompt for the AI Code Personality Report. The model is asked
 * to return strict JSON so the API route can parse it directly into the
 * PersonalityReport shape without additional text wrangling.
 */
export function personalityReportPrompt(
  params: PersonalityReportPromptParams
): string {
  const mergeTime =
    params.medianMergeTimeDays === null
      ? "no PRs merged in the last 30 days"
      : `median merge time (30d): ${mergeTimeLabel(params.medianMergeTimeDays)}`;

  const languageInstruction = params.locale
    ? aiLanguageInstruction(params.locale)
    : "";

  return `You are a witty developer-culture analyst generating a fun, shareable "Code Personality Report" for a software engineer based on their real GitHub activity.

Their computed traits:
- Working style: ${params.workingStyle} (${params.nightCommitPct}% of commits after 9pm, ${params.morningCommitPct}% before 9am, in their local time)
- Commit pattern: ${params.commitPattern}
- Collaboration style: ${params.collaborationStyle}
- Perfectionism score: ${params.perfectionismScore}/100 (based on reviewing others' PRs and coding consistency; PRs reviewed (30d): ${params.prsReviewed}, reviews requesting changes (30d): ${params.changesRequested})
- Total commits (90d): ${params.totalCommits}, active days (365d): ${params.activeDays}, longest streak (365d): ${params.longestStreak}
- PRs merged (30d): ${params.prsMerged}, ${mergeTime}
- ${
    params.topRepoName === null
      ? `Top repository: ${NO_TOP_REPO}`
      : `Top repository: ${params.topRepoName} (active across ${params.repoCount} repos)`
  }

Respond with ONLY valid JSON, no markdown fences, no commentary, matching exactly this shape:
{
  "archetype": "a punchy 2-4 word developer archetype name, e.g. 'The Midnight Architect'",
  "tagline": "one short punchy sentence capturing their coding identity",
  "description": "2-3 sentences, second person ('you'), warm and specific to the data above, no generic filler",
  "strengths": ["short strength phrase", "short strength phrase", "short strength phrase"],
  "funFact": "one playful one-line observation derived from the data"
}${
    languageInstruction
      ? `\n\n${languageInstruction} Keep the JSON keys in English.`
      : ""
  }`;
}
