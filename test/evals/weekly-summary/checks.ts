import type { WeeklyMetrics } from "../../../src/lib/anthropic";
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

/**
 * Every number a summary may state: inputs sent to the prompt and simple
 * differences of them. Excludes `prs.lastWeek.opened` because `buildUserMessage`
 * never sends it, while including `daysIntoWeek` when provided.
 */
function supportedNumbers({
  commits,
  prs,
  activeDays,
  streak,
  daysIntoWeek,
}: WeeklyMetrics): Set<number> {
  const pairs: Array<[number, number]> = [
    [commits.current, commits.previous],
    [prs.thisWeek.merged, prs.lastWeek.merged],
    [activeDays.thisWeek, activeDays.lastWeek],
  ];
  const supported = new Set<number>([
    streak,
    Math.abs(commits.delta),
    prs.thisWeek.opened,
    7,
  ]);
  if (daysIntoWeek !== undefined) {
    supported.add(daysIntoWeek);
  }
  for (const [now, before] of pairs) {
    supported
      .add(now)
      .add(before)
      .add(Math.abs(now - before));
    if (before > 0) {
      const percentage = (Math.abs(now - before) / before) * 100;
      supported.add(Math.round(percentage)).add(Math.round(percentage * 10) / 10);
    }
  }
  return supported;
}

function repoTokens(topRepo: string | null): string[] {
  if (!topRepo) return [];
  const trimmed = asciiHyphens(topRepo.trim());
  if (!trimmed) return [];
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx > 0 && slashIdx < trimmed.length - 1) {
    return [trimmed, trimmed.slice(slashIdx + 1)];
  }
  return [trimmed];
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
 * Grades a weekly summary against the rules in the system prompt.
 * Returns one message per broken rule; an empty list means it passed.
 *
 * Limits: this cannot tell whether a supported number is attached to the right
 * metric, and it only spots invented repository names when they are quoted.
 */
export function gradeSummary(
  summary: string,
  metrics: WeeklyMetrics
): string[] {
  const failures: string[] = [];
  const text = asciiHyphens(summary.trim());
  if (!text) return ["empty summary"];

  if (!/[.!?]["')]?$/.test(text))
    failures.push("does not end with a complete sentence");

  const sentences = text.split(/[.!?]+["')]?(?:\s+|$)/).filter(Boolean);
  if (sentences.length < 2 || sentences.length > 3) {
    failures.push(`expected 2-3 sentences, got ${sentences.length}`);
  }

  if (/^\s*([-*•#]|\d+\.)\s|\*\*|`{3}|\[[^\]]+\]\(/m.test(text)) {
    failures.push("contains markdown or bullet points");
  }

  if (!/\byou(r|'re|'ve)?\b/i.test(text))
    failures.push("does not address the developer as 'you'");

  const allowedRepos = new Set(repoTokens(metrics.topRepo));
  for (const [, name] of text.matchAll(/[`"“]([\w./-]+)[`"”]/g)) {
    if (!allowedRepos.has(name)) failures.push(`unknown repository: ${name}`);
  }

  // Digits inside the repository name (full or short owner/repo form) are not claims about activity.
  let withoutRepo = text;
  for (const token of repoTokens(metrics.topRepo)) {
    withoutRepo = withoutRepo.split(token).join(" ");
  }
  const supported = supportedNumbers(metrics);
  for (const n of statedNumbers(withoutRepo)) {
    if (!supported.has(n)) failures.push(`unsupported number: ${n}`);
  }

  return failures;
}
