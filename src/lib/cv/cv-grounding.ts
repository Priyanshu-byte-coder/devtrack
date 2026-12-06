/**
 * cv-grounding.ts
 *
 * The CV prompts tell the model to use only the numbers we give it, but a
 * prompt is a request, not a guarantee. This checks the text that ends up
 * on the resume: every number the AI attaches to a quantity ("12 pull
 * requests", "40%", "3x", "10,000 users", "5+ years") has to trace back to
 * the user's GitHub data, or the caller drops that line.
 *
 * Only quantities are checked. Version numbers ("React 18", "Python 3.11")
 * and labels ("level 2") are left alone, so honest lines aren't dropped.
 *
 * @module cv-grounding
 */

import type { ContributionClassification } from "@/types/cv-types";

type Kind = "prs" | "lines" | "commits" | "repos" | "reviews" | "other";

export interface GroundingFacts {
  prs: number[];
  lines: number[];
  commits: number[];
  reviews: number[];
  /** No count of repositories above this is true. */
  maxRepos: number;
  /** Numbers in repo names, descriptions and topics, which the model sees. */
  quoted: number[];
  /** Lowercase tech names: a number after one is a version, not a count. */
  versioned: Set<string>;
}

// Units we send numbers for. Anything else ("users", "%", "years") never
// appears in the data, so it can only be true if the user's own repo text
// says it.
const UNITS: Array<[Kind, RegExp]> = [
  ["prs", /^(?:pull|merge) requests?\b|^prs?\b/],
  ["lines", /^(?:lines?|loc|sloc|additions?|deletions?)\b/],
  ["commits", /^commits?\b/],
  ["repos", /^(?:repositor(?:y|ies)|repos?|projects?|codebases?)\b/],
  ["reviews", /^(?:code )?reviews?\b/],
  [
    "other",
    /^(?:users?|customers?|clients?|people|developers?|engineers?|contributors?|members?|teammates?|stars?|downloads?|installs?|visitors?|requests?|endpoints?|apis?|services?|microservices?|components?|pages?|screens?|features?|tests?|test cases?|bugs?|issues?|tickets?|files?|modules?|queries|transactions?|records?|ms|milliseconds?|seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b/,
  ],
];

const COMMON_TECH =
  "angular android bootstrap c c# c++ css django docker ecmascript es express gpt go html http ios java javascript kotlin laravel llama mongodb mysql next next.js node node.js nuxt oauth php postgres postgresql python rails react redis ruby rust spring svelte swift tailwind typescript ubuntu unity vite vue vue.js webpack".split(
    " "
  );

// "version 2", "level 2": the number names something, it doesn't count it.
const LABELS =
  "v version level tier phase step stage sprint week day part round gen generation milestone".split(
    " "
  );

// one..twenty, valued by position.
const SPELLED =
  "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(
    " "
  );

const NUMBER =
  /(?<![\w.#/])([$₹€£])?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)([km](?![a-z]))?\+?(?:\s*\/\s*-?(\d{1,3}(?:,\d{3})+|\d+))?(\s*(?:%|percent\b)|[x×](?![\w]))?/gi;
const SPELLED_NUMBER = new RegExp(`\\b(${SPELLED.join("|")})\\b`, "gi");

function toNumber(digits: string, suffix = ""): number {
  const n = Number(digits.replace(/,/g, ""));
  const s = suffix.toLowerCase();
  return s === "k" ? n * 1_000 : s === "m" ? n * 1_000_000 : n;
}

function numbersIn(text: string): number[] {
  return [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*([km](?![a-z]))?/gi)].map(
    (m) => toNumber(m[1], m[2])
  );
}

/** Collects what the prompts tell the model, so its claims can be checked. */
export function buildGroundingFacts(
  classification: ContributionClassification
): GroundingFacts {
  const repos = classification.repositoryAnalyses;
  const scores = classification.contributionScores;
  const sum = (pick: (r: (typeof repos)[number]) => number) =>
    repos.reduce((total, r) => total + pick(r), 0);

  const tech = [
    ...classification.techStack.languages,
    ...classification.techStack.frameworks,
    ...classification.techStack.tools,
  ].map((t) => t.name.toLowerCase());

  return {
    prs: [
      ...repos.map((r) => r.prsMerged),
      sum((r) => r.prsMerged),
      scores.totalPRsMerged,
      // "Reviewed 6 pull requests" counts reviews.
      scores.totalReviews,
    ],
    lines: [
      ...repos.flatMap((r) => [
        r.totalAdditions,
        r.totalDeletions,
        r.totalAdditions + r.totalDeletions,
      ]),
      sum((r) => r.totalAdditions),
      sum((r) => r.totalDeletions),
      scores.totalAdditions,
      scores.totalDeletions,
      scores.totalAdditions + scores.totalDeletions,
      scores.avgPRSize,
    ],
    commits: [scores.totalCommits],
    reviews: [scores.totalReviews],
    maxRepos: Math.max(scores.totalReposContributed, repos.length),
    quoted: repos.flatMap((r) =>
      numbersIn([r.nameWithOwner, r.description ?? "", ...r.topics].join(" "))
    ),
    versioned: new Set([
      ...COMMON_TECH,
      ...tech,
      ...repos.flatMap((r) => r.languages.map((l) => l.toLowerCase())),
    ]),
  };
}

/**
 * True when `claim` is an honest way to write `actual`: exact, or rounded
 * down to its leading digit ("1,000+" or "1.2K" for 1,234). "1.3K" for 1,250
 * also passes, since abbreviations round, but a plain "47" for 45 doesn't.
 */
function covers(claim: number, actual: number, abbreviated: boolean): boolean {
  if (actual <= 0 || claim <= 0) return false;
  if (claim > actual * (abbreviated ? 1.05 : 1)) return false;
  const magnitude = 10 ** Math.floor(Math.log10(actual));
  return claim >= Math.floor(actual / magnitude) * magnitude;
}

/** The quantity a number counts, read from the word or two after it. */
function unitAfter(rest: string): Kind | null {
  const words: string[] = [];
  for (const token of rest.trimStart().split(/\s+/).slice(0, 4)) {
    if (/\d/.test(token)) break;
    const word = token.toLowerCase().replace(/[^a-z'’-]+$/, "");
    if (!word) break;
    words.push(word);
    if (word !== token.toLowerCase()) break; // punctuation ends the phrase
  }
  // The unit may follow describing words: "20 new unit tests".
  for (const start of [0, 1, 2]) {
    const phrase = words.slice(start).join(" ");
    for (const [kind, re] of UNITS) if (re.test(phrase)) return kind;
  }
  return null;
}

function wordBefore(text: string, index: number): string {
  const before = text.slice(0, index).trimEnd().split(/\s+/).pop() ?? "";
  return before.toLowerCase().replace(/^[^a-z0-9.+#]+|[^a-z0-9.+#]+$/g, "");
}

function grounded(
  kind: Kind,
  claim: number,
  abbreviated: boolean,
  facts: GroundingFacts
): boolean {
  if (facts.quoted.some((q) => covers(claim, q, abbreviated))) return true;
  switch (kind) {
    case "repos":
      return Number.isInteger(claim) && claim >= 1 && claim <= facts.maxRepos;
    case "other":
      return false;
    default:
      return facts[kind].some((actual) => covers(claim, actual, abbreviated));
  }
}

/**
 * Returns the quantities in `text` that the data doesn't support, such as
 * "40%" or "10,000 users". An empty array means every number checks out.
 */
export function findUngroundedClaims(
  text: string,
  facts: GroundingFacts
): string[] {
  // "30-day", "5-person": read the hyphen as a space.
  const normalized = text.replace(/(\d)-(?=[a-z])/gi, "$1 ");
  const ungrounded: string[] = [];

  for (const m of normalized.matchAll(NUMBER)) {
    const [whole, currency, digits, suffix, pairDigits, ratio] = m;
    const index = m.index ?? 0;
    const before = wordBefore(normalized, index);
    if (!currency && (facts.versioned.has(before) || LABELS.includes(before)))
      continue;
    // A year ("GSSoC 2024 contributor") names a time, it doesn't count.
    if (
      !currency &&
      !suffix &&
      !ratio &&
      /^(?:19[89]\d|20[0-4]\d)$/.test(digits)
    )
      continue;

    const abbreviated = Boolean(suffix);
    const claims = [toNumber(digits, suffix)];
    if (pairDigits) claims.push(toNumber(pairDigits));

    // %, x and money are never in the data, whatever word follows.
    const kind =
      currency || ratio
        ? "other"
        : unitAfter(normalized.slice(index + whole.length));
    if (!kind) continue;

    if (claims.some((c) => !grounded(kind, c, abbreviated, facts)))
      ungrounded.push(whole.trim());
  }

  for (const m of normalized.matchAll(SPELLED_NUMBER)) {
    const index = m.index ?? 0;
    const kind = unitAfter(normalized.slice(index + m[0].length));
    if (
      kind &&
      !grounded(kind, SPELLED.indexOf(m[1].toLowerCase()) + 1, false, facts)
    )
      ungrounded.push(m[0]);
  }

  return ungrounded;
}
