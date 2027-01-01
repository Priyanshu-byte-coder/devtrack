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

function roundedPercentages(now: number, before: number): number[] {
  if (before <= 0) return [];
  const percentage = (Math.abs(now - before) / before) * 100;
  return [Math.round(percentage), Math.round(percentage * 10) / 10];
}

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
    for (const percentage of roundedPercentages(now, before)) {
      supported.add(percentage);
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
 * Checks individual metric claims within weekly summaries.
 * Skips historical and comparative claims to avoid treating
 * previous values or differences as current-week counts.
 */
function metricMismatches(text: string, metrics: WeeklyMetrics): string[] {
  const failures: string[] = [];
  // Unlike general prose, an explicit metric count can safely include one or zero.
  const count = String.raw`(\d[\d,]*|${WRITTEN_NUMBER.source}|one|zero)`;
  const metricPattern = (prefix: string, suffix: string) =>
    new RegExp(String.raw`\b${prefix}\s+${count}${suffix}\b`, "gi");

  const rules: Array<[string, number, RegExp]> = [
    [
      "commits",
      metrics.commits.current,
      metricPattern("(?:made|pushed|recorded)", String.raw`\s+commits?`),
    ],
    [
      "merged PRs",
      metrics.prs.thisWeek.merged,
      metricPattern("merged", String.raw`\s+(?:PRs?|pull requests?)`),
    ],
    [
      "opened PRs",
      metrics.prs.thisWeek.opened,
      metricPattern("opened", String.raw`\s+(?:PRs?|pull requests?)`),
    ],
    [
      "active days",
      metrics.activeDays.thisWeek,
      metricPattern("(?:had|logged)", String.raw`\s+active days?`),
    ],
    [
      "streak",
      metrics.streak,
      metricPattern(String.raw`(?:kept|maintained)(?:\s+an?)?`, "-day streak"),
    ],
  ];

  // Remove parenthetical comparisons without skipping the
  // current-week metric claim that precedes them.
  const claimsText = text.replace(
    new RegExp(
      String.raw`\(\s*(?:${count}\s+)?(?:more|fewer|less)\s+than\s+(?:the\s+)?(?:last|previous)\s+week\s*\)`,
      "gi"
    ),
    ""
  );

  for (const sentence of claimsText.split(/[.!?]+(?:\s+|$)/)) {
    let historical = false;

    const clauses = sentence.split(/[,;]\s+|\b(?:and|but|while)\b/i);

    for (const clause of clauses) {
      // Comparisons should not change the time context
      // of subsequent metric claims.
      if (/\b(?:more|fewer|less) than\b/i.test(clause)) {
        continue;
      }

      if (/\bthis week\b/i.test(clause)) {
        historical = false;
      }

      if (/\b(?:last|previous) week\b/i.test(clause)) {
        historical = true;
      }

      if (historical) continue;

      for (const [metric, expected, pattern] of rules) {
        for (const match of clause.matchAll(pattern)) {
          const countText = match[1].toLowerCase();
          const actual =
            countText === "one"
              ? 1
              : countText === "zero"
                ? 0
                : statedNumbers(countText)[0];

          if (actual !== expected) {
            failures.push(`metric mismatch: ${metric}`);
          }
        }
      }
    }
  }

  return failures;
}

/**
 * Validate explicit current-week percentage claims for metrics with a prior
 * value in the prompt. Leave ambiguous and historical wording alone.
 */
function metricTrendMismatches(text: string, metrics: WeeklyMetrics): string[] {
  const failures: string[] = [];
  const rules: Array<[string, string, number, number]> = [
    ["commits", "commits", metrics.commits.current, metrics.commits.previous],
    [
      "merged PRs",
      "merged (?:PRs?|pull requests?)",
      metrics.prs.thisWeek.merged,
      metrics.prs.lastWeek.merged,
    ],
    [
      "active days",
      "active days",
      metrics.activeDays.thisWeek,
      metrics.activeDays.lastWeek,
    ],
  ];

  for (const [metric, subject, now, before] of rules) {
    const pattern = new RegExp(
      String.raw`\b${subject}\s+(?:(rose|increased|grew|went up)|fell|decreased|dropped|declined|went down)\s+(?:by\s+)?(\d+(?:\.\d+)?)\s*(?:%|percent\b)\s+this week\b`,
      "gi"
    );

    for (const [, increase, amount] of text.matchAll(pattern)) {
      const delta = now - before;
      if (
        (increase ? delta <= 0 : delta >= 0) ||
        !roundedPercentages(now, before).includes(Number(amount))
      ) {
        failures.push(`metric mismatch: ${metric} trend`);
      }
    }
  }

  return failures;
}

/**
 * Grades a weekly summary against the rules in the system prompt.
 * Returns one message per broken rule; an empty list means it passed.
 *
 * Metric attribution checks cover explicit current-week counts and percentage trends.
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
  failures.push(...metricTrendMismatches(withoutRepo, metrics));
  return failures;
}
