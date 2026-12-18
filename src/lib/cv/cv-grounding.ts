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
  /** Additions minus deletions, which only a "net" count can claim. */
  netLines: number[];
  commits: number[];
  reviews: number[];
  /** No count of repositories above this is true. */
  maxRepos: number;
  /** Numbers in repo descriptions, which the model sees. */
  quoted: number[];
  /** Lowercase tech names: a number after one is a version, not a count. */
  versioned: Set<string>;
}

// artifact nouns that can grammatically follow a version or label
// ("Vue 3 components", "Next.js 14 App Router pages", "level 2 issues").
const VERSION_COMPATIBLE_OTHER_RE =
  /^(?:components?|pages?|screens?|features?|tests?|test cases?|bugs?|issues?|tickets?|files?|modules?|apis?|endpoints?|services?|microservices?|queries)\b/;

// Pure quantity/scale/time nouns that never modify a library version.
const QUANTITY_OTHER_RE =
  /^(?:users?|customers?|clients?|people|developers?|engineers?|contributors?|members?|teammates?|stars?|downloads?|installs?|visitors?|requests?|transactions?|records?|ms|milliseconds?|seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b/;

// Units we send numbers for. Anything else ("users", "%", "years") never
// appears in the data, so it can only be true if the user's own repo text
// says it.
const UNITS: Array<[Kind, RegExp, boolean]> = [
  ["prs", /^(?:pull|merge) requests?\b|^prs?\b/, false],
  ["lines", /^(?:lines?|loc|sloc|additions?|deletions?)\b/, false],
  ["commits", /^commits?\b/, false],
  ["repos", /^(?:repositor(?:y|ies)|repos?|projects?|codebases?)\b/, false],
  ["reviews", /^(?:code )?reviews?\b/, false],
  ["other", VERSION_COMPATIBLE_OTHER_RE, true],
  ["other", QUANTITY_OTHER_RE, false],
];

// Words that end a run of describing words between a number and its unit.
const FUNCTION_WORDS = new Set(
  "a an the of to in on at for from by with and or but nor as than per via into onto over under across about after before during while that which who whose its it their our my his her your this these those".split(
    " "
  )
);

// Tech names that also appear as everyday lowercase English words ("next 6
// months", "on the go 5 days"); only treated as tech names when capitalized or
// punctuated (e.g. "Next", "Next.js", "Go", "C++", "ES6").
const AMBIGUOUS_TECH = new Set(["c", "es", "go", "next"]);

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
// "net increase of 360 lines", "netting +360 lines". Not ".NET" or "ASP.NET".
const NET_BEFORE = /(?<![.\w])net(?:s|ted|ting)?(?:[\s-]+\w+){0,3}\s+\+?$/i;
// "360 net new lines", "360 lines net", "360 lines of net new code".
const NET_AFTER = /^(?:\s+\w+){0,2}?\s+net\b/i;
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
      ...(scores.avgPRSize > 0 ? [scores.avgPRSize] : []),
    ],
    // Absolute, since a cleanup is a net reduction.
    netLines: [...repos, scores].map((s) =>
      Math.abs(s.totalAdditions - s.totalDeletions)
    ),
    commits: [scores.totalCommits],
    reviews: [scores.totalReviews],
    maxRepos: Math.max(scores.totalReposContributed, repos.length),
    // Quote only prose descriptions (not repo slugs/topics like "top-40" or "port-8080").
    quoted: repos.flatMap((r) => numbersIn(r.description ?? "")),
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
  if (actual === 0) return claim === 0 && !abbreviated;
  if (actual < 0 || claim <= 0) return false;
  if (claim > actual * (abbreviated ? 1.05 : 1)) return false;
  const magnitude = 10 ** Math.floor(Math.log10(actual));
  return claim >= Math.floor(actual / magnitude) * magnitude;
}

interface UnitMatch {
  kind: Kind;
  versionCompatible: boolean;
}

/** The quantity a number counts, read from the word or two after it. */
function matchUnit(rest: string): UnitMatch | null {
  const words: string[] = [];
  for (const token of rest.trimStart().split(/\s+/).slice(0, 5)) {
    if (/\d/.test(token)) break;
    const word = token.toLowerCase().replace(/[^a-z'’-]+$/, "");
    if (!word) break;
    words.push(word);
    if (word !== token.toLowerCase()) break; // punctuation ends the phrase
  }
  // The unit may follow describing words: "20 new unit tests". Past two of
  // them, only a run of describing words counts ("50 major open source
  // projects"): a function word means the phrase has moved on to something
  // else ("one of the first features"), so the unit isn't what was counted.
  for (let start = 0; start < words.length; start++) {
    if (start > 2 && words.slice(0, start).some((w) => FUNCTION_WORDS.has(w))) {
      break;
    }
    const phrase = words.slice(start).join(" ");
    for (const [kind, re, versionCompatible] of UNITS) {
      if (re.test(phrase)) return { kind, versionCompatible };
    }
  }
  return null;
}

const YEAR = /^(?:19[89]\d|20[0-4]\d)$/;

// Units that count the user's work. "2040 lines" is a count, not a year.
const COUNT_KINDS = new Set<Kind>([
  "prs",
  "lines",
  "commits",
  "repos",
  "reviews",
]);

// "in 2024 pull requests", "since 2021 commits": the year names a time.
const TIME_WORDS = new Set(
  "in since during from until till before after through circa".split(" ")
);

/**
 * Whether a year-shaped number ("2024") names a time rather than counting
 * something. Followed by a count unit it is a count ("Added 2040 lines"),
 * unless the word before it names a time or an event: "in 2024",
 * "GSSoC 2024 PRs", "merged Hacktoberfest 2024 pull requests".
 */
function isYear(
  digits: string,
  unit: UnitMatch | null,
  text: string,
  index: number
): boolean {
  if (!YEAR.test(digits)) return false;
  if (!unit || !COUNT_KINDS.has(unit.kind)) return true;

  const head = text.slice(0, index).trimEnd();
  const word = rawWordBefore(text, index);
  if (TIME_WORDS.has(word.toLowerCase())) return true;
  // An acronym or brand ("GSSoC", "WoC") names an event.
  if (/[A-Z]/.test(word.slice(1))) return true;
  // A capitalized word mid-sentence is a name ("Hacktoberfest"); at the start
  // of a sentence it is usually the verb ("Added 2040 lines").
  const prefix = head.slice(0, head.search(/\S+$/)).trimEnd();
  const atSentenceStart = prefix === "" || /[.!?:;]$/.test(prefix);
  return /^[A-Z]/.test(word) && !atSentenceStart;
}

function rawWordBefore(text: string, index: number): string {
  const before = text.slice(0, index).trimEnd().split(/\s+/).pop() ?? "";
  return before.replace(/^[^a-zA-Z0-9.+#]+|[^a-zA-Z0-9.+#]+$/g, "");
}

function isVersionOrLabelToken(
  rawBefore: string,
  whole: string,
  digits: string,
  suffix: string | undefined,
  pairDigits: string | undefined,
  ratio: string | undefined,
  unit: UnitMatch | null,
  facts: GroundingFacts
): boolean {
  // Suffixes ("10k"), ratios ("40%", "10x"), pluses ("5+"), commas ("10,000"),
  // and slash pairs ("3/5") are quantities, never version numbers or labels.
  if (
    suffix ||
    ratio ||
    pairDigits ||
    whole.trimEnd().endsWith("+") ||
    digits.includes(",")
  ) {
    return false;
  }

  const before = rawBefore.toLowerCase();
  const isTech =
    facts.versioned.has(before) &&
    (!AMBIGUOUS_TECH.has(before) || /[A-Z.#+]/.test(rawBefore));
  if (!isTech && !LABELS.includes(before)) {
    return false;
  }

  if (!unit) return true;
  if (!unit.versionCompatible) return false;
  // Unversioned large integers paired with artifact nouns ("React 500 components")
  // are counts rather than major release numbers.
  return digits.includes(".") || toNumber(digits) < 50;
}

function grounded(
  kind: Kind,
  claim: number,
  abbreviated: boolean,
  facts: GroundingFacts,
  allowQuoted: boolean
): boolean {
  switch (kind) {
    case "repos":
      return Number.isInteger(claim) && claim >= 1 && claim <= facts.maxRepos;
    case "other":
      return (
        allowQuoted && facts.quoted.some((q) => covers(claim, q, abbreviated))
      );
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
    const unit = matchUnit(normalized.slice(index + whole.length));
    const rawBefore = rawWordBefore(normalized, index);

    if (
      !currency &&
      isVersionOrLabelToken(
        rawBefore,
        whole,
        digits,
        suffix,
        pairDigits,
        ratio,
        unit,
        facts
      )
    ) {
      continue;
    }
    // A year ("GSSoC 2024 contributor") names a time, it doesn't count.
    if (
      !currency &&
      !suffix &&
      !ratio &&
      isYear(digits, unit, normalized, index)
    )
      continue;

    const abbreviated = Boolean(suffix);
    const claims = [toNumber(digits, suffix)];
    if (pairDigits) claims.push(toNumber(pairDigits));

    // %, x and money are never in the data, whatever word follows.
    const kind = currency || ratio ? "other" : (unit?.kind ?? null);
    if (!kind) continue;

    const allowQuoted = !currency;
    const isNetLines =
      kind === "lines" &&
      (NET_BEFORE.test(normalized.slice(0, index)) ||
        NET_AFTER.test(normalized.slice(index + whole.length)));
    const isGrounded = (claim: number) =>
      grounded(kind, claim, abbreviated, facts, allowQuoted) ||
      (isNetLines && facts.netLines.some((n) => covers(claim, n, abbreviated)));
    if (!claims.every(isGrounded)) ungrounded.push(whole.trim());
  }

  for (const m of normalized.matchAll(SPELLED_NUMBER)) {
    const index = m.index ?? 0;
    const unit = matchUnit(normalized.slice(index + m[0].length));
    const value = SPELLED.indexOf(m[1].toLowerCase()) + 1;
    if (
      !/^(?:\s+|-)(?:hundred|thousand|million|billion)\b/i.test(
        normalized.slice(index + m[0].length)
      ) &&
      isVersionOrLabelToken(
        rawWordBefore(normalized, index),
        m[0],
        String(value),
        undefined,
        undefined,
        undefined,
        unit,
        facts
      )
    )
      continue;
    if (unit && !grounded(unit.kind, value, false, facts, true))
      ungrounded.push(m[0]);
  }

  return ungrounded;
}
