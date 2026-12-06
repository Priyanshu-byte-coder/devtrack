import type { PersonalityReportPromptParams } from "../../../src/lib/ai-prompts";
import { parsePersonalityAiReport } from "../../../src/lib/personality-ai-report";
import {
  addressesDeveloper,
  findUnknownRepos,
  findUnsupportedNumbers,
  hasMarkdownOrBullets,
  stripRepoTokens,
} from "../shared";

function supportedNumbers(params: PersonalityReportPromptParams): Set<number> {
  const supported = new Set<number>([
    params.perfectionismScore,
    params.nightCommitPct,
    params.morningCommitPct,
    params.totalCommits,
    params.activeDays,
    params.longestStreak,
    params.prsMerged,
    params.repoCount,
    365,
    90,
    30,
    100,
  ]);
  if (params.medianMergeTimeDays !== null) {
    supported.add(params.medianMergeTimeDays);
    supported.add(Number(params.medianMergeTimeDays.toFixed(1)));
    supported.add(Math.round(params.medianMergeTimeDays));
  }
  return supported;
}

/**
 * Strips explicit clock/schedule phrases mentioned in the prompt ("after 9pm",
 * "before 9am", "9-to-5") without globally whitelisting 9 or 5 for metrics.
 */
function stripClockPhrases(text: string): string {
  return text
    .replace(/\b9\s?(?:am|pm)\b/gi, " ")
    .replace(/\b9(?:\s*-\s*to\s*-\s*|\s+to\s+)5\b/gi, " ");
}

/**
 * Grades a raw LLM reply against the rules in `personalityReportPrompt`.
 * Returns one message per broken rule; an empty list means it passed.
 */
export function gradePersonalityReport(
  raw: string,
  params: PersonalityReportPromptParams
): string[] {
  const parsed = parsePersonalityAiReport(raw);
  if (!parsed) return ["invalid or incomplete JSON report"];

  const failures: string[] = [];

  if (!addressesDeveloper(parsed.description)) {
    failures.push("description does not address the developer as 'you'");
  }

  const combinedProse = [
    parsed.archetype,
    parsed.tagline,
    parsed.description,
    parsed.funFact,
  ].join(" ");

  if (hasMarkdownOrBullets(combinedProse)) {
    failures.push("contains markdown or bullet points");
  }

  failures.push(...findUnknownRepos(combinedProse, params.topRepoName));

  const withoutRepoAndClock = stripClockPhrases(
    stripRepoTokens(
      [parsed.tagline, parsed.description, parsed.funFact].join(" "),
      params.topRepoName
    )
  );
  failures.push(
    ...findUnsupportedNumbers(withoutRepoAndClock, supportedNumbers(params))
  );

  return failures;
}
