import {
  mergeTimeLabel,
  type PersonalityReportPromptParams,
} from "../../../src/lib/ai-prompts";
import { extractJson } from "../../../src/lib/llm-json";
import {
  normalizePersonalityStrength,
  parsePersonalityAiReport,
} from "../../../src/lib/personality-ai-report";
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
    params.prsReviewed,
    params.changesRequested,
    // Prompt period / scale constants (90d, 30d, 365d, 100 scale, 9pm/9am)
    90,
    30,
    365,
    100,
    9,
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

  if (params.workingStyle.includes("9-to-5")) {
    supported.add(5);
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
 * Grades a raw Personality Report model response against the prompt contract.
 * Returns one message per broken rule; an empty list means it passed.
 */
export function gradePersonalityReport(
  raw: string,
  params: PersonalityReportPromptParams
): string[] {
  const failures: string[] = [];
  const trimmed = raw.trim();
  if (!trimmed) return ["empty response"];

  if (/^```/m.test(trimmed)) {
    failures.push("contains markdown code fences");
  }

  const parsed = parsePersonalityAiReport(trimmed);
  if (!parsed) {
    failures.push("invalid or incomplete personality JSON");
    return failures;
  }

  const archetypeWords = parsed.archetype.trim().split(/\s+/).length;
  if (archetypeWords < 2 || archetypeWords > 5) {
    failures.push(`expected 2-5 word archetype, got ${archetypeWords}`);
  }

  if (!/[.!?]["')]?$/.test(parsed.description)) {
    failures.push("description does not end with a complete sentence");
  }

  const descSentences = parsed.description
    .split(/[.!?]+["')]?(?:\s+|$)/)
    .filter(Boolean);
  if (descSentences.length < 2 || descSentences.length > 3) {
    failures.push(
      `expected 2-3 sentences in description, got ${descSentences.length}`
    );
  }

  if (!/\byou(r|'re|'ve)?\b/i.test(parsed.description)) {
    failures.push("description does not address the developer as 'you'");
  }

  if (parsed.strengths.length < 1 || parsed.strengths.length > 4) {
    failures.push(`expected 1-4 strengths, got ${parsed.strengths.length}`);
  }

  // The parser deduplicates strengths for display; grade the raw reply so a
  // model that repeats itself still fails the eval instead of passing clean.
  const rawReport = extractJson<Record<string, unknown>>(trimmed, {
    expect: "object",
  });
  if (Array.isArray(rawReport?.strengths)) {
    const keys = rawReport.strengths
      .filter((s): s is string => typeof s === "string" && s.trim() !== "")
      .map((s) => normalizePersonalityStrength(s).toLowerCase());
    if (new Set(keys).size !== keys.length) {
      failures.push("duplicate strengths");
    }
  }

  const combinedProse = asciiHyphens(
    [
      parsed.archetype,
      parsed.tagline,
      parsed.description,
      ...parsed.strengths,
      parsed.funFact,
    ].join(" ")
  );

  if (/^\s*([-*•#]|\d+\.)\s|\*\*|`{3}|\[[^\]]+\]\(/m.test(combinedProse)) {
    failures.push("prose contains markdown or bullet points");
  }

  for (const [, name] of combinedProse.matchAll(/[`"“]([\w./-]+)[`"”]/g)) {
    if (name !== params.topRepoName) {
      failures.push(`unknown repository: ${name}`);
    }
  }

  const withoutRepo = params.topRepoName
    ? combinedProse.split(params.topRepoName).join(" ")
    : combinedProse;
  const supported = supportedNumbers(params);
  for (const n of statedNumbers(withoutRepo)) {
    if (!supported.has(n)) {
      failures.push(`unsupported number: ${n}`);
    }
  }

  return failures;
}
