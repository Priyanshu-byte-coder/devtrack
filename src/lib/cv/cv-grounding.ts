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

import type {
  ContributionClassification,
  RepositoryAnalysis,
} from "@/types/cv-types";

type Kind = "prs" | "lines" | "commits" | "repos" | "reviews" | "other";
type LineCounts = Pick<RepositoryAnalysis, "totalAdditions" | "totalDeletions">;
export type ClaimKind = Kind | "netLines" | keyof LineCounts;

interface QuotedQuantity {
  value: number;
  unit: string;
}

export interface GroundingFacts {
  prs: number[];
  lines: number[];
  /** Keep the two sides of each diff together for explicit additions and removals. */
  lineCounts: LineCounts[];
  /** Additions minus deletions, which only a "net" count can claim. */
  netLines: number[];
  commits: number[];
  reviews: number[];
  /** No count of repositories above this is true. */
  maxRepos: number;
  /** Quantities in repo descriptions, with their unit (not reusable as other metrics). */
  quoted: QuotedQuantity[];
  /** Lowercase tech names: a number after one is a version, not a count. */
  versioned: Set<string>;
}

/** A number the text attaches to a quantity, and whether the data backs it. */
export interface NumberClaim {
  /** The number as written, e.g. "1.2K" or "twenty-five". */
  text: string;
  /** Offset of the number in the text. */
  index: number;
  /** Usually one; a pair such as "+420/-60" has two. */
  values: number[];
  kind: ClaimKind;
  /** The first value has a K or M suffix, so it may be rounded. */
  abbreviated: boolean;
  /** A signed "+420/-60" diff: both values must come from the same one. */
  isDiff: boolean;
  /** For "other" claims, the unit a description has to quote it with. */
  quoteUnit: string | null;
  supported: boolean;
}

// artifact nouns that can grammatically follow a version or label
// ("Vue 3 components", "Next.js 14 App Router pages", "level 2 issues").
const VERSION_COMPATIBLE_OTHER_RE =
  /^(?:components?|pages?|screens?|features?|test cases?|tests?|bugs?|issues?|tickets?|files?|modules?|apis?|endpoints?|services?|microservices?|queries)\b/;

// Pure quantity/scale/time nouns that never modify a library version.
const QUANTITY_OTHER_RE =
  /^(?:users?|customers?|clients?|people|developers?|engineers?|contributors?|members?|teammates?|stars?|forks?|followers?|subscribers?|views?|impressions?|downloads?|installs?|visitors?|requests?|transactions?|records?|dollars?|rupees?|euros?|ms|milliseconds?|seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b/;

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

// Spelled-out quantities ("thirty pull requests", "two hundred fifty
// users") are checked like digits. The word list used to stop at "twenty",
// so a larger number written in words was never checked at all, and a
// compound such as "twenty-five" was read as its parts instead of 25.
const SPELLED_ONES = new Map<string, number>(
  Object.entries({
    zero: 0,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    thirteen: 13,
    fourteen: 14,
    fifteen: 15,
    sixteen: 16,
    seventeen: 17,
    eighteen: 18,
    nineteen: 19,
  })
);

const SPELLED_TENS = new Map<string, number>(
  Object.entries({
    twenty: 20,
    thirty: 30,
    forty: 40,
    fifty: 50,
    sixty: 60,
    seventy: 70,
    eighty: 80,
    ninety: 90,
  })
);

const SPELLED_SCALES = new Map<string, number>(
  Object.entries({
    thousand: 1_000,
    million: 1_000_000,
    billion: 1_000_000_000,
  })
);

interface SpelledNumber {
  value: number;
  /** The phrase as written, e.g. "twenty-five" or "two hundred fifty". */
  phrase: string;
  index: number;
  /** Offset just past the phrase. */
  end: number;
}

/**
 * Every spelled-out number in `text`, parsed as the quantity it names:
 * "twenty-five" is 25, "one hundred and twenty-three" is 123, "a hundred"
 * is 100. Words that cannot continue a number end the phrase, so "one of
 * the first features" is just "one" and "two-factor" is just "two".
 */
function spelledNumbers(text: string): SpelledNumber[] {
  const tokens = [...text.matchAll(/[A-Za-z]+/g)].map((m) => ({
    word: m[0].toLowerCase(),
    index: m.index ?? 0,
    end: (m.index ?? 0) + m[0].length,
  }));
  const joined = (a: number, b: number) =>
    /^[\s-]+$/.test(text.slice(tokens[a].end, tokens[b].index));

  const numbers: SpelledNumber[] = [];
  for (let start = 0; start < tokens.length; start++) {
    const first = tokens[start].word;
    // "a hundred users" names 100 the way "one hundred" does.
    const article =
      (first === "a" || first === "an") &&
      start + 1 < tokens.length &&
      joined(start, start + 1) &&
      (tokens[start + 1].word === "hundred" ||
        SPELLED_SCALES.has(tokens[start + 1].word));
    if (!article && !SPELLED_ONES.has(first) && !SPELLED_TENS.has(first)) {
      continue;
    }

    let total = 0;
    let current = article ? 1 : 0;
    let last: "start" | "ones" | "tens" | "hundred" | "scale" | "and" = article
      ? "ones"
      : "start";
    let i = article ? start + 1 : start;
    for (; i < tokens.length; i++) {
      if (i > start && !joined(i - 1, i)) break;
      const word = tokens[i].word;
      if (SPELLED_ONES.has(word)) {
        if (last === "ones") break;
        current += SPELLED_ONES.get(word) ?? 0;
        last = "ones";
      } else if (SPELLED_TENS.has(word)) {
        if (last === "ones" || last === "tens") break;
        current += SPELLED_TENS.get(word) ?? 0;
        last = "tens";
      } else if (word === "hundred") {
        if (last !== "ones" || current >= 100) break;
        current *= 100;
        last = "hundred";
      } else if (SPELLED_SCALES.has(word)) {
        if (last !== "ones" && last !== "tens" && last !== "hundred") break;
        total += current * (SPELLED_SCALES.get(word) ?? 1);
        current = 0;
        last = "scale";
      } else if (word === "and") {
        const next = tokens[i + 1]?.word;
        if (
          (last !== "hundred" && last !== "scale") ||
          next === undefined ||
          !(SPELLED_ONES.has(next) || SPELLED_TENS.has(next))
        ) {
          break;
        }
        last = "and";
      } else {
        break;
      }
    }
    // A trailing "and" was not part of the number after all.
    if (last === "and") i -= 1;
    if (i === start) continue;
    numbers.push({
      value: total + current,
      phrase: text.slice(tokens[start].index, tokens[i - 1].end),
      index: tokens[start].index,
      end: tokens[i - 1].end,
    });
    start = i - 1;
  }
  return numbers;
}

// "twenty percent" and the hyphenated "twenty-percent" are the same claim,
// so the separator before "percent" may be a hyphen as well as whitespace.
const PERCENT_SUFFIX = /^[\s-]*(?:%|per\s*cent\b(?!-[a-z]))/i;
const NUMBER =
  /(?<![\w.#/])([$₹€£])?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)([km](?![a-z]))?\+?(?:\s*\/\s*-?(\d{1,3}(?:,\d{3})+|\d+))?(\s*(?:%|per\s*cent\b(?!-[a-z]))|[x×](?![\w]))?/gi;
// Keep "net" local to one count. In "360 net lines from 420 additions"
// it belongs to 360, as it does in "480 lines with net growth of 360 lines".
const NET_BEFORE =
  /(?<![.\w])net(?:s|ted|ting)?(?:[\s-]+(?!(?:lines?|s?loc|with|and)\b)[a-z]+){0,3}\s+\+?$/i;
// "360 net new lines", "360 lines net", "360 lines of net new code".
const NET_AFTER = /^(?:\s+(?!(?:and|with|for)\b)[a-z]+){0,2}?\s+net\b/i;
function toNumber(digits: string, suffix = ""): number {
  const n = Number(digits.replace(/,/g, ""));
  const s = suffix.toLowerCase();
  return s === "k" ? n * 1_000 : s === "m" ? n * 1_000_000 : n;
}

/** Description numbers with no identifiable quantity unit (e.g. a version
 * or a date) are not evidence of a scale or performance claim. */
function quotedQuantitiesIn(
  text: string,
  versioned: Set<string>
): QuotedQuantity[] {
  const normalized = text.replace(/(\d)-(?=[a-z])/gi, "$1 ");
  const quantities: QuotedQuantity[] = [];

  for (const m of normalized.matchAll(NUMBER)) {
    const [whole, currency, digits, suffix, pairDigits, ratio] = m;
    const index = m.index ?? 0;
    const unit = matchUnit(normalized.slice(index + whole.length));
    const metric = quotedUnit(unit, ratio);
    if (
      !metric ||
      currency ||
      pairDigits ||
      isVersionOrLabelToken(
        rawWordBefore(normalized, index),
        whole,
        digits,
        suffix,
        pairDigits,
        ratio,
        unit,
        { versioned }
      ) ||
      (!ratio && !suffix && isYear(digits, unit, normalized, index))
    ) {
      continue;
    }
    quantities.push({ value: toNumber(digits, suffix), unit: metric });
  }

  for (const spelled of spelledNumbers(normalized)) {
    if (PERCENT_SUFFIX.test(normalized.slice(spelled.end)))
      quantities.push({ value: spelled.value, unit: "percent" });
  }

  return quantities;
}

/**
 * Resolves a model-supplied repository name. A full owner/name must match
 * exactly; a short name resolves only when exactly one repository has it.
 */
export function resolveRepo(
  classification: ContributionClassification,
  name: string
): RepositoryAnalysis | null {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  const repos = classification.repositoryAnalyses;
  const full = repos.find((r) => r.nameWithOwner.toLowerCase() === key);
  if (full) return full;
  if (key.includes("/")) return null;
  const byName = repos.filter((r) => r.name.toLowerCase() === key);
  return byName.length === 1 ? byName[0] : null;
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
  const versioned = new Set([
    ...COMMON_TECH,
    ...tech,
    ...repos.flatMap((r) => r.languages.map((l) => l.toLowerCase())),
  ]);
  const totals = {
    totalAdditions: sum((r) => r.totalAdditions),
    totalDeletions: sum((r) => r.totalDeletions),
  };

  return {
    prs: [
      ...repos.map((r) => r.prsMerged),
      sum((r) => r.prsMerged),
      scores.totalPRsMerged,
    ],
    lines: [
      ...repos.flatMap((r) => [
        r.totalAdditions,
        r.totalDeletions,
        r.totalAdditions + r.totalDeletions,
      ]),
      totals.totalAdditions,
      totals.totalDeletions,
      scores.totalAdditions,
      scores.totalDeletions,
      scores.totalAdditions + scores.totalDeletions,
      ...(scores.avgPRSize > 0 ? [scores.avgPRSize] : []),
    ],
    lineCounts: [...repos, totals, scores],
    // Absolute, since a cleanup is a net reduction.
    netLines: [...repos, scores].map((s) =>
      Math.abs(s.totalAdditions - s.totalDeletions)
    ),
    commits: [scores.totalCommits],
    reviews: [scores.totalReviews],
    maxRepos: Math.max(scores.totalReposContributed, repos.length),
    // Quote only prose descriptions (not repo slugs/topics like "top-40" or "port-8080").
    quoted: repos.flatMap((r) =>
      quotedQuantitiesIn(r.description ?? "", versioned)
    ),
    versioned,
  };
}

/** A project can only claim numbers supported by its own repository. */
export function buildProjectGroundingFacts(
  repo: RepositoryAnalysis,
  profile: GroundingFacts
): GroundingFacts {
  const { totalAdditions, totalDeletions } = repo;
  return {
    prs: [repo.prsMerged],
    lines: [totalAdditions, totalDeletions, totalAdditions + totalDeletions],
    lineCounts: [repo],
    netLines: [Math.abs(totalAdditions - totalDeletions)],
    // Commit and review counts are only available for the whole profile.
    commits: [],
    reviews: [],
    maxRepos: 1,
    quoted: quotedQuantitiesIn(repo.description ?? "", profile.versioned),
    versioned: profile.versioned,
  };
}

// Cross-repo summary bullets (such as "Merged 16 pull requests across 2
// repositories") can still carry a primary repository field for display, so
// they keep profile-wide totals instead of being limited to one repository.
const MULTI_REPO_BULLET_RE =
  /\b(?:across|spanning)\s+(?:\d+|[a-z-]+)\s+(?:repositor(?:y|ies)|repos?|projects?|codebases?)\b|\bmultiple\s+(?:repositor(?:y|ies)|repos?|projects?|codebases?)\b/i;

/**
 * Grounding facts for a resume bullet point.
 *
 * When a multi-repository profile attributes a bullet to a single repository
 * (without describing work across multiple repositories), numeric claims are
 * restricted to that repository's own metrics so one repo cannot borrow
 * another repo's PRs, line counts, or description numbers.
 */
export function buildBulletGroundingFacts(
  text: string,
  repo: RepositoryAnalysis | null,
  profile: GroundingFacts,
  repoCount: number
): GroundingFacts {
  if (!repo || repoCount <= 1 || MULTI_REPO_BULLET_RE.test(text)) {
    return profile;
  }
  return buildProjectGroundingFacts(repo, profile);
}

/**
 * True when `claim` is an honest way to write `actual`: exact, or rounded
 * down to its leading digit ("1,000+" or "1.2K" for 1,234). "1.3K" for 1,250
 * also passes, since abbreviations round, but a plain "47" for 45 doesn't.
 */
export function covers(
  claim: number,
  actual: number,
  abbreviated: boolean
): boolean {
  if (actual === 0) return claim === 0 && !abbreviated;
  if (actual < 0 || claim <= 0) return false;
  if (claim > actual * (abbreviated ? 1.05 : 1)) return false;
  const magnitude = 10 ** Math.floor(Math.log10(actual));
  return claim >= Math.floor(actual / magnitude) * magnitude;
}

interface UnitMatch {
  kind: Kind;
  versionCompatible: boolean;
  /** The unit as written, normalized for singular/plural and common aliases. */
  unit: string;
}

function normalizeUnit(unit: string): string {
  if (unit === "ms" || unit === "milliseconds") return "millisecond";
  if (unit === "queries") return "query";
  return unit.replace(/s$/, "");
}

/** Counts, percentages and multipliers are distinct evidence categories. */
function quotedUnit(unit: UnitMatch | null, ratio?: string): string | null {
  if (ratio) {
    return /%|per\s*cent/i.test(ratio) ? "percent" : "multiplier";
  }
  return unit?.kind === "other" ? unit.unit : null;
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
      const match = phrase.match(re);
      if (match) {
        return { kind, versionCompatible, unit: normalizeUnit(match[0]) };
      }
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
  facts: Pick<GroundingFacts, "versioned">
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

function resolveClaimKind(
  unit: UnitMatch | null,
  text: string,
  index: number,
  length: number
): ClaimKind | null {
  if (unit?.kind !== "prs" && unit?.kind !== "lines") {
    return unit?.kind ?? null;
  }

  const before = text.slice(0, index);
  const after = text.slice(index + length);

  if (unit.kind === "lines") {
    if (NET_BEFORE.test(before) || NET_AFTER.test(after)) return "netLines";
    if (unit.unit === "addition") return "totalAdditions";
    if (unit.unit === "deletion") return "totalDeletions";

    // Only use a verb next to this count: "added 420 lines and removed 60 lines".
    const verb =
      before.match(
        /\b(added|adding|removed|removing|deleted|deleting)(?:\s+(?:at least|over|about|roughly))?\s+\+?$/i
      )?.[1] ??
      after.match(/^\s+(added|removed|deleted)\s+(?:lines?|s?loc)\b/i)?.[1] ??
      after.match(
        /^\s+(?:lines?(?: of code)?|s?loc)\s+(?:were\s+)?(added|removed|deleted)\b/i
      )?.[1];
    if (verb) return /^add/i.test(verb) ? "totalAdditions" : "totalDeletions";
    return "lines";
  }

  if (/\b(?:merged|merging)\s*$/i.test(before)) {
    return "prs";
  }

  const reviewBefore =
    /\b(?:reviewed|reviewing)(?:\s+(?:a total of|at least|over|about|approximately|roughly))?\s*$/i;

  const reviewAfter =
    /^\s+(?:reviewed\s+(?:pull requests?|prs?)|(?:pull requests?|prs?)(?:\s+were)?\s+reviewed(?!\s+(?:by|and\s+merged)\b))\b/i;

  if (reviewBefore.test(before) || reviewAfter.test(after)) {
    return "reviews";
  }

  return "prs";
}

function grounded(
  kind: ClaimKind,
  claim: number,
  abbreviated: boolean,
  facts: GroundingFacts,
  quoteUnit: string | null
): boolean {
  switch (kind) {
    case "totalAdditions":
    case "totalDeletions":
      return facts.lineCounts.some((diff) =>
        covers(claim, diff[kind], abbreviated)
      );
    case "repos":
      return Number.isInteger(claim) && claim >= 1 && claim <= facts.maxRepos;
    case "other":
      return (
        quoteUnit !== null &&
        facts.quoted.some(
          (q) => q.unit === quoteUnit && covers(claim, q.value, abbreviated)
        )
      );
    default:
      return facts[kind].some((actual) => covers(claim, actual, abbreviated));
  }
}

/**
 * Every quantity in `text`, with what it counts and whether the data supports
 * it. Versions, labels and years aren't quantities, so they are left out.
 */
export function findNumberClaims(
  text: string,
  facts: GroundingFacts
): NumberClaim[] {
  // "30-day", "5-person": read the hyphen as a space.
  const normalized = text.replace(/(\d)-(?=[a-z])/gi, "$1 ");
  const found: NumberClaim[] = [];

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
    const kind =
      currency || ratio
        ? "other"
        : resolveClaimKind(unit, normalized, index, whole.length);

    if (!kind) continue;

    const claim = {
      text: whole.trim(),
      index,
      values: claims,
      kind,
      abbreviated,
    };

    // Both sides of a signed diff must come from the same repository or aggregate.
    if (
      unit?.kind === "lines" &&
      kind !== "other" &&
      pairDigits &&
      /\/\s*-/.test(whole)
    ) {
      const supported = facts.lineCounts.some(
        (diff) =>
          covers(claims[0], diff.totalAdditions, abbreviated) &&
          covers(claims[1], diff.totalDeletions, false)
      );
      found.push({ ...claim, isDiff: true, quoteUnit: null, supported });
      continue;
    }

    const quoteUnit = currency ? null : quotedUnit(unit, ratio);
    const isGrounded = (claim: number) =>
      grounded(kind, claim, abbreviated, facts, quoteUnit);
    found.push({
      ...claim,
      isDiff: false,
      quoteUnit,
      supported: claims.every(isGrounded),
    });
  }

  for (const spelled of spelledNumbers(normalized)) {
    const add = (kind: ClaimKind, quoteUnit: string | null) =>
      found.push({
        text: spelled.phrase,
        index: spelled.index,
        values: [spelled.value],
        kind,
        abbreviated: false,
        isDiff: false,
        quoteUnit,
        supported: grounded(kind, spelled.value, false, facts, quoteUnit),
      });
    const rest = normalized.slice(spelled.end);
    if (PERCENT_SUFFIX.test(rest)) {
      add("other", "percent");
      continue;
    }
    const unit = matchUnit(rest);
    if (
      isVersionOrLabelToken(
        rawWordBefore(normalized, spelled.index),
        spelled.phrase,
        String(spelled.value),
        undefined,
        undefined,
        undefined,
        unit,
        facts
      )
    )
      continue;
    const kind = resolveClaimKind(
      unit,
      normalized,
      spelled.index,
      spelled.end - spelled.index
    );

    if (kind) add(kind, quotedUnit(unit));
  }

  return found;
}

/**
 * Returns the quantities in `text` that the data doesn't support, such as
 * "40%" or "10,000 users". An empty array means every number checks out.
 */
export function findUngroundedClaims(
  text: string,
  facts: GroundingFacts
): string[] {
  return findNumberClaims(text, facts)
    .filter((claim) => !claim.supported)
    .map((claim) => claim.text);
}
