import type { PersonalityReportPromptParams } from "../../../src/lib/ai-prompts";
import {
  parsePersonalityAiReport,
  type PersonalityAiProse,
} from "../../../src/lib/personality-ai-report";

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

/** Every number the report may cite: prompt inputs plus fixed prompt constants (9pm/9am, 9-to-5, 30d, /100). */
function supportedNumbers(params: PersonalityReportPromptParams): Set<number> {
  const supported = new Set<number>([
    0,
    1,
    5,
    9,
    30,
    100,
    params.perfectionismScore,
    params.nightCommitPct,
    params.morningCommitPct,
    params.totalCommits,
    params.activeDays,
    params.longestStreak,
    params.prsMerged,
    params.repoCount,
  ]);
  if (params.medianMergeTimeDays !== null) {
    supported.add(Number(params.medianMergeTimeDays.toFixed(1)));
    supported.add(Math.round(params.medianMergeTimeDays));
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

function stripRepoName(text: string, repoName: string): string {
  return repoName ? text.split(repoName).join(" ") : text;
}

/**
 * Grades parsed Personality Report prose against the prompt's formatting,
 * voice, and grounding rules. Returns one message per broken rule.
 */
export function gradePersonalityProse(
  prose: PersonalityAiProse,
  params: PersonalityReportPromptParams
): string[] {
  const failures: string[] = [];

  const archetypeWords = prose.archetype.trim().split(/\s+/).filter(Boolean);
  if (archetypeWords.length < 2 || archetypeWords.length > 6) {
    failures.push(`expected 2-6 word archetype, got ${archetypeWords.length}`);
  }

  const description = prose.description.trim();
  if (!/[.!?]["')]?$/.test(description)) {
    failures.push("description does not end with a complete sentence");
  }

  const sentences = description.split(/[.!?]+["')]?(?:\s+|$)/).filter(Boolean);
  if (sentences.length < 2 || sentences.length > 3) {
    failures.push(
      `expected 2-3 description sentences, got ${sentences.length}`
    );
  }

  if (!/\byou(r|'re|'ve)?\b/i.test(description)) {
    failures.push("description does not address the developer as 'you'");
  }

  if (prose.strengths.length < 2 || prose.strengths.length > 4) {
    failures.push(`expected 2-4 strengths, got ${prose.strengths.length}`);
  }

  const allText = [
    prose.archetype,
    prose.tagline,
    description,
    ...prose.strengths,
    prose.funFact,
  ].join("\n");

  if (/^\s*([-*•#]|\d+\.)\s|\*\*|`{3}|\[[^\]]+\]\(/m.test(allText)) {
    failures.push("contains markdown or bullet points");
  }

  const supported = supportedNumbers(params);
  for (const n of statedNumbers(stripRepoName(allText, params.topRepoName))) {
    if (!supported.has(n)) {
      failures.push(`unsupported number: ${n}`);
    }
  }

  return failures;
}

/**
 * Grades a raw model reply end-to-end: enforces JSON-only response without
 * fences/commentary, parses it with `parsePersonalityAiReport`, and grades
 * the resulting prose against `gradePersonalityProse`.
 */
export function gradeRawPersonalityReply(
  raw: string,
  params: PersonalityReportPromptParams
): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return ["empty reply"];

  if (
    /```/.test(trimmed) ||
    !trimmed.startsWith("{") ||
    !trimmed.endsWith("}")
  ) {
    return ["reply is not raw JSON without fences or commentary"];
  }

  const parsed = parsePersonalityAiReport(trimmed);
  if (!parsed) return ["invalid personality report JSON"];

  return gradePersonalityProse(parsed, params);
}
