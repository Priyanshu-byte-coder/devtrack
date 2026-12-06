import type { WeeklyProductivityPromptParams } from "../../../src/lib/ai-prompts";
import {
  addressesDeveloper,
  extractDigits,
  findUnknownRepos,
  findUnsupportedNumbers,
  hasMarkdownOrBullets,
  stripRepoTokens,
} from "../shared";

function supportedNumbers(params: WeeklyProductivityPromptParams): Set<number> {
  const supported = new Set<number>([
    params.activeDays,
    params.currentStreak,
    params.totalCommits,
    params.prsMerged,
    params.prsOpen,
    90,
    30,
  ]);
  if (params.medianMergeTimeDays !== null) {
    supported.add(params.medianMergeTimeDays);
    supported.add(Number(params.medianMergeTimeDays.toFixed(1)));
    supported.add(Math.round(params.medianMergeTimeDays));
  }
  for (const n of extractDigits(params.trendLabel)) {
    supported.add(n);
  }
  return supported;
}

/**
 * Grades an AI Mentor summary against the rules in `weeklyProductivityPrompt`.
 * Returns one message per violated rule; an empty array means it passed.
 */
export function gradeMentorSummary(
  summary: string,
  params: WeeklyProductivityPromptParams
): string[] {
  const failures: string[] = [];
  const text = summary.trim();
  if (!text) return ["empty summary"];

  if (!/[.!?]["')]?$/.test(text)) {
    failures.push("does not end with a complete sentence");
  }

  const sentences = text.split(/[.!?]+["')]?(?:\s+|$)/).filter(Boolean);
  if (sentences.length < 2 || sentences.length > 3) {
    failures.push(`expected 2-3 sentences, got ${sentences.length}`);
  }

  if (hasMarkdownOrBullets(text)) {
    failures.push("contains markdown or bullet points");
  }

  if (!addressesDeveloper(text)) {
    failures.push("does not address the developer as 'you'");
  }

  failures.push(...findUnknownRepos(text, params.topRepoName));

  const withoutRepo = stripRepoTokens(text, params.topRepoName);
  failures.push(
    ...findUnsupportedNumbers(withoutRepo, supportedNumbers(params))
  );

  return failures;
}
