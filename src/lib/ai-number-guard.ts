/**
 * Keeps numbers the user's data does not contain out of the AI Mentor summary
 * and the Personality report.
 *
 * Both features show Groq-written text: the mentor summary on the dashboard,
 * the personality report on the dashboard and on a card users download as a
 * PNG and share. Their routes only checked the shape of the reply, so a reply
 * saying "1,000 late-night commits put you in the top 1%" was shown as is for
 * someone with 214 commits.
 *
 * The facts for each prompt are the numbers that prompt states, built from
 * the same params object the prompt is built from. When a prompt changes what
 * it sends, its facts change with it.
 *
 * @module ai-number-guard
 */

import {
  unsupportedClaims,
  type GroundingFacts,
  type NumericClaim,
} from "@/lib/ai-grounding";
import type {
  PersonalityReportPromptParams,
  WeeklyProductivityPromptParams,
} from "@/lib/ai-prompts";
import type { PersonalityReport } from "@/lib/personality-analysis";

/** Both prompts label commit totals "(90d)" and pull request figures "(30d)". */
const WINDOW_DAYS = [90, 30];

/** Commits per active day: arithmetic on two numbers the prompts give. */
function perActiveDay(commits: number, activeDays: number): number[] {
  return activeDays > 0 ? [commits / activeDays] : [];
}

/**
 * The median merge time as the prompts print it (one decimal), in days and
 * hours. None when no PRs were merged: the prompt then says so in words.
 */
function mergeTimeFacts(medianMergeTimeDays: number | null): GroundingFacts {
  if (medianMergeTimeDays === null) return {};
  const days = Number(medianMergeTimeDays.toFixed(1));
  return { days: [days], hours: [days * 24] };
}

function combine(...sets: GroundingFacts[]): GroundingFacts {
  const merged: GroundingFacts = {};
  for (const set of sets)
    for (const [unit, values] of Object.entries(set))
      merged[unit] = [...(merged[unit] ?? []), ...(values ?? [])];
  return merged;
}

/** The numbers weeklyProductivityPrompt states. */
export function weeklyProductivityFacts(
  p: WeeklyProductivityPromptParams
): GroundingFacts {
  // "+12%" or "-5%"; "up from zero commits" states no percentage.
  const trend = /\d+(?:\.\d+)?/.exec(p.trendLabel);
  return combine(
    {
      days: [p.activeDays, p.currentStreak, ...WINDOW_DAYS],
      commits: [p.totalCommits, ...perActiveDay(p.totalCommits, p.activeDays)],
      prs: [p.prsMerged, p.prsOpen, p.prsMerged + p.prsOpen],
      percent: trend ? [Number(trend[0])] : [],
    },
    mergeTimeFacts(p.medianMergeTimeDays)
  );
}

/** The numbers personalityReportPrompt states. */
export function personalityReportFacts(
  p: PersonalityReportPromptParams
): GroundingFacts {
  return combine(
    {
      percent: [
        p.nightCommitPct,
        p.morningCommitPct,
        // "the other 30% land during the day"
        100 - p.nightCommitPct - p.morningCommitPct,
        p.perfectionismScore,
      ],
      score: [p.perfectionismScore],
      commits: [p.totalCommits, ...perActiveDay(p.totalCommits, p.activeDays)],
      days: [p.activeDays, p.longestStreak, ...WINDOW_DAYS],
      prs: [p.prsMerged],
      repos: [p.repoCount],
    },
    mergeTimeFacts(p.medianMergeTimeDays)
  );
}

/**
 * The claims in `text` that `facts` don't support. Repository names are
 * masked first: a repo called "advent-of-code-2024" is the user's data, not
 * a claim.
 */
function unsupported(
  text: string,
  facts: GroundingFacts,
  names: string[]
): NumericClaim[] {
  const masked = names
    .filter((name) => name.length > 0)
    .reduce((t, name) => t.split(name).join("the repo"), text);
  return unsupportedClaims(masked, facts);
}

function warn(what: string, claims: NumericClaim[]): void {
  console.warn(
    `[ai] Dropped ${what} quoting numbers that are not in the user's data: ${claims
      .map((c) => `"${c.text}"`)
      .join(", ")}`
  );
}

/**
 * The mentor summary if every number in it is one the prompt gave, otherwise
 * null: the route's existing "no AI summary" result.
 */
export function groundMentorSummary(
  summary: string | null,
  params: WeeklyProductivityPromptParams
): string | null {
  if (!summary) return summary;
  const claims = unsupported(summary, weeklyProductivityFacts(params), [
    params.topRepoName,
  ]);
  if (claims.length === 0) return summary;
  warn("AI Mentor summary", claims);
  return null;
}

type ReportText = Pick<
  PersonalityReport,
  "archetype" | "tagline" | "description" | "strengths" | "funFact"
>;

/**
 * The AI report with every field that quotes an unsupported number (or is
 * missing) swapped for the rule-based report's field, and such strengths
 * removed. `aiFields` counts the fields that are still the model's; at 0 the
 * caller keeps the rule-based report.
 */
export function groundPersonalityReport(
  ai: Partial<ReportText>,
  fallback: ReportText,
  params: PersonalityReportPromptParams
): { report: ReportText; aiFields: number } {
  const facts = personalityReportFacts(params);
  const grounded = (text: string, what: string) => {
    const claims = unsupported(text, facts, [params.topRepoName]);
    if (claims.length > 0) warn(`personality ${what}`, claims);
    return claims.length === 0;
  };

  let aiFields = 0;
  const pick = (field: "archetype" | "tagline" | "description" | "funFact") => {
    const text = ai[field];
    if (typeof text !== "string" || !grounded(text, field))
      return fallback[field];
    aiFields += 1;
    return text;
  };

  const report: ReportText = {
    archetype: pick("archetype"),
    tagline: pick("tagline"),
    description: pick("description"),
    funFact: pick("funFact"),
    strengths: (ai.strengths ?? []).filter((s) => grounded(s, "strength")),
  };
  if (report.strengths.length > 0) aiFields += 1;
  else report.strengths = fallback.strengths;

  return { report, aiFields };
}
