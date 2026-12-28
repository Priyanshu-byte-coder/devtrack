import {
  mergeTimeLabel,
  type WeeklyProductivityPromptParams,
} from "../../../src/lib/ai-prompts";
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

// Restrict metric-specific checks to explicit numeric claims. This is an
// offline diagnostic, not a parser for arbitrary prose or a runtime guard.
const COUNT_WORDS = ["zero", "one", ...NUMBER_WORDS];
const COUNT = String.raw`(?:\d[\d,]*(?:\.\d+)?|${COUNT_WORDS.join("|")})`;
const PRS = String.raw`(?:PRs?|pull requests?)`;

function countValue(value: string): number {
  const word = COUNT_WORDS.indexOf(value.toLowerCase());
  return word >= 0 ? word : Number(value.replace(/,/g, ""));
}

function explicitMetricFailures(
  text: string,
  params: WeeklyProductivityPromptParams
): string[] {
  const checks = [
    {
      metric: "commits",
      expected: params.totalCommits,
      window:
        /^(?:\s+(?:in|over|during|across|for))?\s+(?:the\s+)?(?:last|past|previous)\s+90\s+days\b/i,
      pattern: String.raw`\b(?:you (?:made|logged|recorded)|your) (${COUNT}) commits?\b`,
    },
    {
      metric: "merged PRs",
      expected: params.prsMerged,
      window:
        /^(?:\s+(?:in|over|during|across|for))?\s+(?:the\s+)?(?:last|past|previous)\s+30\s+days\b/i,
      pattern: String.raw`\b(?:you merged (${COUNT}) ${PRS}|your (${COUNT}) (?:merged ${PRS}|${PRS} merged))\b`,
    },
    {
      metric: "open PRs",
      expected: params.prsOpen,
      window: /^\s+(?:right now|now|currently|today)\b/i,
      pattern: String.raw`\b(?:you have|your) (${COUNT}) (?:open ${PRS}|${PRS} open)\b`,
    },
  ];

  const failures: string[] = [];
  for (const { metric, expected, pattern, window } of checks) {
    for (const match of text.matchAll(new RegExp(pattern, "gi"))) {
      // A subset (for example, commits last week or in one repository)
      // cannot be compared directly to an aggregate without its own data.
      const suffix = text.slice(match.index + match[0].length);
      if (
        /^\s+(?:in|over|during|across|on|for|since|last|this|yesterday|today)\b/i.test(
          suffix
        ) &&
        !window.test(suffix)
      ) {
        continue;
      }
      const actual = countValue(match[1] ?? match[2]);
      if (actual !== expected) {
        failures.push(`incorrect ${metric}: ${actual} (expected ${expected})`);
      }
    }
  }
  return failures;
}

/**
 * A suggested future target is not a claim about recorded activity. Remove
 * only the count in an explicit "aim/try to make or merge N ..." instruction,
 * at a sentence boundary; do not ignore the rest of the sentence.
 */
function withoutExplicitTargets(text: string): string {
  const target = new RegExp(
    String.raw`(^|[.!?]\s+)((?:aim|try) to )(?:(make|log) (${COUNT}) (commits?)|(merge) (${COUNT}) (${PRS}))\b`,
    "gi"
  );
  return text.replace(target, "$1$2$3$6 $5$8");
}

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
    // The figure as the prompt states it: hours under a day, else days.
    const label = mergeTimeLabel(params.medianMergeTimeDays);
    for (const m of label.matchAll(/\d+(\.\d+)?/g)) {
      supported.add(Number(m[0]));
    }
    if (label.endsWith("days")) {
      supported.add(Math.round(params.medianMergeTimeDays));
    }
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
  const factualText = withoutExplicitTargets(withoutRepo);
  failures.push(...explicitMetricFailures(factualText, params));
  const supported = supportedNumbers(params);
  for (const n of statedNumbers(factualText)) {
    if (!supported.has(n)) {
      failures.push(`unsupported number: ${n}`);
    }
  }

  return failures;
}
