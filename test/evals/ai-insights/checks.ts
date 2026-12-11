import type { WeeklyProductivityPromptParams } from "../../../src/lib/ai-prompts";
import { asciiHyphens } from "../text";

const NUMBER_WORDS = [
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

function supportedNumbers(params: WeeklyProductivityPromptParams): Set<number> {
  const supported = new Set<number>([
    params.activeDays,
    params.currentStreak,
    params.totalCommits,
    params.prsMerged,
    params.prsOpen,
    // Prompt period labels (90d, 30d, 45-day trend periods)
    90,
    30,
    45,
  ]);

  if (params.medianMergeTimeDays !== null) {
    supported.add(Number(params.medianMergeTimeDays.toFixed(1)));
    supported.add(Math.round(params.medianMergeTimeDays));
  }

  for (const m of params.trendLabel.matchAll(/\d+/g)) {
    supported.add(Number(m[0]));
  }

  return supported;
}

function statedNumbers(text: string): number[] {
  const digits = (text.match(/\d[\d,]*(\.\d+)?/g) ?? []).map((n) =>
    Number(n.replace(/,/g, ""))
  );
  const words = (text.toLowerCase().match(/[a-z]+/g) ?? [])
    .map((w) => NUMBER_WORDS.indexOf(w) + 2)
    .filter((n) => n >= 2);
  return [...digits, ...words];
}

/**
 * Grades an AI Mentor summary against the rules in `weeklyProductivityPrompt`.
 * Returns one message per broken rule; an empty list means it passed.
 */
export function gradeMentorSummary(
  summary: string,
  params: WeeklyProductivityPromptParams
): string[] {
  const failures: string[] = [];
  const text = asciiHyphens(summary.trim());
  if (!text) return ["empty summary"];

  if (!/[.!?]["')]?$/.test(text)) {
    failures.push("does not end with a complete sentence");
  }

  const sentences = text.split(/[.!?]+["')]?(?:\s+|$)/).filter(Boolean);
  if (sentences.length !== 3) {
    failures.push(`expected 3 sentences, got ${sentences.length}`);
  }

  if (/^\s*([-*•#]|\d+\.)\s|\*\*|`{3}|\[[^\]]+\]\(/m.test(text)) {
    failures.push("contains markdown or bullet points");
  }

  if (!/\byou(r|'re|'ve)?\b/i.test(text)) {
    failures.push("does not address the developer as 'you'");
  }

  for (const [, name] of text.matchAll(/[`"“]([\w./-]+)[`"”]/g)) {
    if (name !== params.topRepoName) {
      failures.push(`unknown repository: ${name}`);
    }
  }

  const withoutRepo = params.topRepoName
    ? text.split(params.topRepoName).join(" ")
    : text;
  const supported = supportedNumbers(params);
  for (const n of statedNumbers(withoutRepo)) {
    if (!supported.has(n)) {
      failures.push(`unsupported number: ${n}`);
    }
  }

  return failures;
}
