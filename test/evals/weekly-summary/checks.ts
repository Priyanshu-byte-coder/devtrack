import type { WeeklyMetrics } from "../../../src/lib/anthropic";
import { asciiHyphens } from "../text";

const NUMBER_WORDS = [
  "one",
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
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];

const TENS = [
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

// "one" is a unit in "twenty-one", but not a claim in "one of your best weeks".
const UNITS = NUMBER_WORDS.slice(0, 9);
const standalone = NUMBER_WORDS.slice(1).join("|");
const tensWithUnit = String.raw`(${TENS.join("|")})(?:(?:-|\s+)(${UNITS.join("|")}))?`;
const WRITTEN_NUMBER = new RegExp(
  String.raw`\b(?:${tensWithUnit}|${standalone})\b`,
  "g"
);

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
      supported
        .add(Math.round(percentage))
        .add(Math.round(percentage * 10) / 10);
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
  const words: number[] = [];
  for (const [word, tens, unit] of text
    .toLowerCase()
    .matchAll(WRITTEN_NUMBER)) {
    if (tens) {
      const base = (TENS.indexOf(tens) + 2) * 10;
      words.push(base + (unit ? UNITS.indexOf(unit) + 1 : 0));
    } else {
      words.push(NUMBER_WORDS.indexOf(word) + 1);
    }
  }
  return [...digits, ...words];
}

/**
 * Checks explicit current-week counts against their own metrics.
 * Leaves historical, comparative and ambiguous wording to the
 * existing supported-number checks.
 */
function metricMismatches(text: string, metrics: WeeklyMetrics): string[] {
  const failures: string[] = [];

  const rules: Array<[string, number, RegExp]> = [
    [
      "commits",
      metrics.commits.current,
      /^you (?:made|pushed|recorded) (\d[\d,]*) commits?$/i,
    ],
    [
      "merged PRs",
      metrics.prs.thisWeek.merged,
      /^you merged (\d[\d,]*) (?:PRs?|pull requests?)$/i,
    ],
    [
      "opened PRs",
      metrics.prs.thisWeek.opened,
      /^you opened (\d[\d,]*) (?:PRs?|pull requests?)$/i,
    ],
    [
      "active days",
      metrics.activeDays.thisWeek,
      /^you (?:had|logged) (\d[\d,]*) active days?$/i,
    ],
    [
      "streak",
      metrics.streak,
      /^you (?:kept|maintained) (?:a |an )?(\d[\d,]*)-day streak$/i,
    ],
  ];

  for (const sentence of text.split(/[.!?]+(?:\s+|$)/)) {
    if (!/^this week,? | this week$/i.test(sentence)) {
      continue;
    }

    const claim = sentence.replace(/^this week,? | this week$/gi, "");

    for (const [metric, expected, pattern] of rules) {
      const match = claim.match(pattern);

      if (!match) continue;

      const actual = Number(match[1].replace(/,/g, ""));

      if (actual !== expected) {
        failures.push(`metric mismatch: ${metric}`);
      }
    }
  }

  return failures;
}

/**
 * Grades a weekly summary against the rules in the system prompt.
 * Returns one message per broken rule; an empty list means it passed.
 *
 * Metric attribution checks cover explicit current-week count patterns.
 * Ambiguous phrasing may escape detection, and invented repository
 * names are only detected when quoted.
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
  failures.push(...metricMismatches(withoutRepo, metrics));
  return failures;
}
