/**
 * Checks the numbers in AI-written text against the data the model was given.
 *
 * A prompt can tell a model to "only use the metrics provided", but nothing
 * makes it comply: models invent impact figures ("cut latency by 40%",
 * "10k users") and copy the numbers from a prompt's own examples. This module
 * finds the numeric claims in a piece of text and returns the ones no fact
 * supports, so the caller can drop that text and use its fallback.
 *
 * It is conservative about what counts as a claim. A number is a claim when it
 * is a percentage, a multiplier ("3x"), a score out of 100 or is followed by a
 * unit this module knows ("pull requests", "30-day", "users"), optionally with
 * up to two words in between ("4 merged PRs"). Bare numbers, years, clock
 * times ("2 AM", "9:30"), ordinals ("1st"), version numbers ("React 18",
 * "ES2022") and targets ("aim for 20 commits", "try to merge 3 PRs") are not
 * claims. Numbers written as words ("five") are not detected.
 *
 * A claim is supported by a fact with the same unit that matches it as
 * displayed: "1.2k lines" by 1,234 lines, "40+ PRs" or "over 40 PRs" by any
 * count of at least 40, "about 50 commits" by one within 10%.
 */

/** Facts the text may quote, by unit (see UNITS). */
export type GroundingFacts = Partial<Record<string, number[]>>;

export interface NumericClaim {
  /** The claim as written, e.g. "1.2k lines". */
  text: string;
  /** Its value, with k/M applied. */
  value: number;
  unit: string;
  bound: "exact" | "atLeast" | "approx";
  /** Smallest step the written number can express, e.g. 100 for "1.2k". */
  precision: number;
}

/**
 * Units a claim can carry. The first group are things DevTrack measures; the
 * rest are units no DevTrack data provides, so a number with one of them is
 * a figure the model cannot have been given.
 */
const UNITS: Array<{ unit: string; pattern: RegExp }> = [
  { unit: "prs", pattern: /^(?:pull[- ]requests?|merge[- ]requests?|prs?)\b/ },
  { unit: "commits", pattern: /^commits?\b/ },
  { unit: "lines", pattern: /^(?:lines?(?: of code)?|loc)\b/ },
  { unit: "files", pattern: /^files?\b/ },
  {
    unit: "repos",
    pattern: /^(?:repositor(?:y|ies)|repos?|projects?|codebases?)\b/,
  },
  { unit: "reviews", pattern: /^(?:code[- ])?reviews?\b/ },
  { unit: "issues", pattern: /^issues?\b/ },
  { unit: "stars", pattern: /^stars?\b/ },
  { unit: "forks", pattern: /^forks?\b/ },
  { unit: "languages", pattern: /^(?:programming[- ])?languages?\b/ },
  {
    unit: "technologies",
    pattern: /^(?:technologies|tools|frameworks|libraries)\b/,
  },
  { unit: "days", pattern: /^days?\b/ },
  { unit: "hours", pattern: /^(?:hours?|hrs?)\b/ },
  {
    unit: "users",
    pattern:
      /^(?:users?|customers?|clients?|visitors?|downloads?|installs?|requests?|transactions?|members?)\b/,
  },
  {
    unit: "time",
    pattern:
      /^(?:ms|milliseconds?|seconds?|secs?|minutes?|mins?|weeks?|months?|years?)\b/,
  },
  {
    unit: "deliverables",
    pattern:
      /^(?:services?|microservices?|endpoints?|apis?|components?|modules?|features?|pages?|screens?|tests?|test cases?|bugs?|teams?|engineers?|developers?|countries|companies)\b/,
  },
];

/** Words that may sit between a number and its unit ("4 merged PRs"). */
const MAX_FILLER_WORDS = 2;
const NOT_FILLER = new Set([
  "a",
  "an",
  "and",
  "or",
  "the",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "from",
  "with",
  "using",
  "by",
  "as",
  "via",
  "into",
  "across",
  "per",
  "over",
  "than",
  "its",
  "their",
  "your",
  "our",
]);

/** Technologies whose names are followed by a version number. */
const VERSIONED = new Set([
  "react",
  "vue",
  "angular",
  "svelte",
  "node",
  "python",
  "java",
  "php",
  "ruby",
  "rails",
  "django",
  "go",
  "rust",
  "swift",
  "kotlin",
  "scala",
  "dart",
  "flutter",
  "typescript",
  "javascript",
  "es",
  "ecmascript",
  "html",
  "css",
  "tailwind",
  "bootstrap",
  "webpack",
  "vite",
  "jest",
  "vitest",
  "postgres",
  "postgresql",
  "mysql",
  "mongodb",
  "redis",
  "ios",
  "android",
  "ubuntu",
  "windows",
  "macos",
  "laravel",
  "spring",
  "unity",
  "gpt",
  "llama",
  "version",
]);

const NUMBER = /(?<![\w.:])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?/g;

/**
 * "Aim for 20 commits", "try to merge 3 PRs", "a goal of 30 minutes": advice
 * about the future, not a statement about the data. Matches the sentence so
 * far, up to the number.
 */
const TARGET =
  /\b(?:aim(?:ing)?|target(?:ing)?|goal|shoot(?:ing)? for|try(?:ing)?|strive)\b[^.!?]{0,30}$/i;

/** "2 AM", "11pm", "9:30": a time of day, not a count. */
const CLOCK_TIME = /^(?::\d{2}|\s?[ap]\.?m\.?(?![a-z]))/i;

/** The unit at the start of `rest` (after up to two filler words), and its end. */
function unitAfter(rest: string): { unit: string; end: number } | null {
  const lower = rest.toLowerCase();
  let offset = 0;
  for (let i = 0; i <= MAX_FILLER_WORDS; i++) {
    const text = lower.slice(offset);
    for (const { unit, pattern } of UNITS) {
      const match = pattern.exec(text);
      if (match) return { unit, end: offset + match[0].length };
    }
    const filler = /^([a-z][a-z-]*)\s+/.exec(text);
    if (!filler || NOT_FILLER.has(filler[1])) return null;
    offset += filler[0].length;
  }
  return null;
}

/** The numeric claims in `text`, in order. */
export function extractNumericClaims(text: string): NumericClaim[] {
  const claims: NumericClaim[] = [];

  // "+1,234/-567 lines": the diff-stat form the CV prompts themselves use.
  const diffStat = /\+(\d[\d,]*)\s*\/\s*-(\d[\d,]*)\s*lines?\b/gi;
  const covered: Array<[number, number]> = [];
  for (const m of text.matchAll(diffStat)) {
    for (const part of [m[1], m[2]]) {
      claims.push({
        text: `${part} lines`,
        value: Number(part.replace(/,/g, "")),
        unit: "lines",
        bound: "exact",
        precision: 1,
      });
    }
    covered.push([m.index!, m.index! + m[0].length]);
  }

  for (const m of text.matchAll(NUMBER)) {
    const start = m.index!;
    if (covered.some(([a, b]) => start >= a && start < b)) continue;

    const before = text.slice(0, start);
    const previousWord = /([A-Za-z][\w.+#-]*)\s*$/.exec(before)?.[1] ?? "";
    if (
      VERSIONED.has(previousWord.toLowerCase()) ||
      /\.js$/i.test(previousWord)
    )
      continue;

    const decimals = m[2]?.length ?? 0;
    let value = Number(`${m[1].replace(/,/g, "")}${m[2] ? `.${m[2]}` : ""}`);
    let end = start + m[0].length;

    if (CLOCK_TIME.test(text.slice(end)) || TARGET.test(before)) continue;

    let multiplier = 1;
    const suffix = /^([kKmM])(?![a-zA-Z])/.exec(text.slice(end));
    if (suffix) {
      multiplier = /k/i.test(suffix[1]) ? 1_000 : 1_000_000;
      end += 1;
    }
    let bound: NumericClaim["bound"] = "exact";
    if (text[end] === "+") {
      bound = "atLeast";
      end += 1;
    }
    const lead = before.toLowerCase();
    if (/(?:over|more than|at least|upwards of)\s*$/.test(lead)) {
      bound = "atLeast";
    } else if (
      /(?:about|around|approximately|roughly|nearly|almost|close to|~)\s*$/.test(
        lead
      )
    ) {
      bound = "approx";
    }

    const rest = text.slice(end);
    let unit: string;
    const symbol = /^\s?(%|percent\b|x(?![a-zA-Z])|×|\/\s?100\b)/i.exec(rest);
    if (symbol) {
      unit = /^(?:x|×)/i.test(symbol[1])
        ? "multiplier"
        : symbol[1].startsWith("/")
          ? "score"
          : "percent";
      end += symbol[0].length;
    } else {
      // "1st", "3rd": a letter right after the digits makes it a word.
      if (/^[a-z]/i.test(rest)) continue;
      // "30-day streak" reads as "30 day streak".
      const space = /^(?:-|\s*)/.exec(rest)![0].length;
      const found = unitAfter(rest.slice(space));
      if (!found) continue;
      unit = found.unit;
      end += space + found.end;
    }

    value *= multiplier;
    claims.push({
      text: text.slice(start, end),
      value,
      unit,
      bound,
      precision: multiplier * 10 ** -decimals,
    });
  }

  return claims;
}

function supports(fact: number, claim: NumericClaim): boolean {
  if (!Number.isFinite(fact)) return false;
  switch (claim.bound) {
    case "atLeast":
      return fact >= claim.value;
    case "approx":
      return Math.abs(fact - claim.value) <= Math.max(1, claim.value * 0.1);
    default:
      return Math.abs(fact - claim.value) <= claim.precision / 2 + 1e-9;
  }
}

/** The claims in `text` that no fact of the same unit supports. */
export function unsupportedClaims(
  text: string,
  facts: GroundingFacts
): NumericClaim[] {
  return extractNumericClaims(text).filter(
    (claim) => !(facts[claim.unit] ?? []).some((f) => supports(f, claim))
  );
}

/** Merges fact sets, keeping every value of every unit. */
export function mergeFacts(...sets: GroundingFacts[]): GroundingFacts {
  const merged: GroundingFacts = {};
  for (const set of sets) {
    for (const [unit, values] of Object.entries(set)) {
      merged[unit] = [...(merged[unit] ?? []), ...(values ?? [])];
    }
  }
  return merged;
}
