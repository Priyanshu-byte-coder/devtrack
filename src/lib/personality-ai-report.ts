import { extractJson } from "@/lib/llm-json";
import type {
  PersonalityDimensions,
  PersonalityReport,
} from "@/lib/personality-analysis";

/** The prose a model writes for the report; everything else is computed. */
export type PersonalityAiProse = Pick<
  PersonalityReport,
  "archetype" | "tagline" | "description" | "strengths" | "funFact"
>;

export interface PersonalityValidationContext {
  dimensions: Pick<
    PersonalityDimensions,
    | "workingStyle"
    | "commitPattern"
    | "collaborationStyle"
    | "perfectionismScore"
    | "nightCommitPct"
    | "morningCommitPct"
  >;
  metrics: {
    totalCommits: number;
    activeDays: number;
    longestStreak: number;
    prsMerged: number;
    medianMergeTimeDays: number | null;
    repoCount: number;
    topRepoName?: string;
  };
}

export interface PersonalityValidationResult {
  valid: boolean;
  reasons: string[];
}

const MAX_STRENGTHS = 4;
const MAX_ARCHETYPE_LEN = 80;
const MAX_TAGLINE_LEN = 220;
const MAX_DESCRIPTION_LEN = 1000;
const MAX_FUN_FACT_LEN = 320;
const MAX_STRENGTH_LEN = 80;

const PLACEHOLDER_PATTERN =
  /\{\{[^}]+\}\}|\[(?:repo|username|repository|name|insert[^\]]*)\]|<(?:username|repo|repository)>|a punchy 2-4 word developer archetype name/i;

const NEGATION_PREFIX =
  /(?:not|never|hardly|rarely|unlike|rather than|instead of|far from)\s+(?:a\s+|an\s+)?$/i;

const NIGHT_OWL_PATTERNS = [
  /\bnight owl\b/gi,
  /\bnocturnal\b/gi,
  /\bmidnight\b/gi,
  /\blate[- ]night\b/gi,
  /\bafter (?:9\s*pm|midnight|dark)\b/gi,
  /\b(?:1[12]|0?[1-4])(?::\d{2})?\s*am\b/gi,
];

const EARLY_BIRD_PATTERNS = [
  /\bearly bird\b/gi,
  /\bsunrise\b/gi,
  /\bdawn\b/gi,
  /\bbefore (?:9\s*am|dawn|sunrise)\b/gi,
];

const NINE_TO_FIVE_PATTERNS = [
  /\b9[- ]to[- ]5\b/gi,
  /\bnine[- ]to[- ]five\b/gi,
];

function nonBlank(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function hasUnnegatedMatch(text: string, patterns: RegExp[]): boolean {
  for (const base of patterns) {
    const regex = new RegExp(base.source, base.flags);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const before = text.slice(Math.max(0, match.index - 24), match.index);
      if (!NEGATION_PREFIX.test(before)) {
        return true;
      }
    }
  }
  return false;
}

function collectAllowedNumbers(context: PersonalityValidationContext): {
  exact: Set<number>;
  percentages: Set<number>;
  repoTokens: Set<string>;
} {
  const { dimensions, metrics } = context;
  const exact = new Set<number>([
    // Prompt-fixed window & schedule constants ("90d", "30d", "9pm", "9am", "9-to-5", "/100")
    5,
    9,
    30,
    90,
    100,
    dimensions.perfectionismScore,
    dimensions.nightCommitPct,
    dimensions.morningCommitPct,
    metrics.totalCommits,
    metrics.activeDays,
    metrics.longestStreak,
    metrics.prsMerged,
    metrics.repoCount,
  ]);

  if (metrics.medianMergeTimeDays !== null) {
    const days = metrics.medianMergeTimeDays;
    exact.add(days);
    exact.add(Number(days.toFixed(1)));
    exact.add(Math.round(days));
    exact.add(Math.floor(days));
    exact.add(Math.ceil(days));

    const hours = days * 24;
    exact.add(Number(hours.toFixed(1)));
    exact.add(Math.round(hours));
  }

  const percentages = new Set<number>([
    dimensions.nightCommitPct,
    dimensions.morningCommitPct,
    dimensions.perfectionismScore,
  ]);

  const repoTokens = new Set<string>();
  if (metrics.topRepoName) {
    for (const token of metrics.topRepoName.match(/\d+/g) ?? []) {
      repoTokens.add(token);
    }
  }

  return { exact, percentages, repoTokens };
}

function isSupportedNumber(
  value: number,
  rawToken: string,
  isPct: boolean,
  allowed: ReturnType<typeof collectAllowedNumbers>
): boolean {
  if (allowed.repoTokens.has(rawToken)) {
    return true;
  }
  if (isPct) {
    for (const pct of allowed.percentages) {
      if (Math.abs(value - pct) <= 1) return true;
    }
    return false;
  }
  for (const candidate of allowed.exact) {
    if (Math.abs(value - candidate) < 0.05) return true;
  }
  return false;
}

function checkNumericGrounding(
  prose: PersonalityAiProse,
  context: PersonalityValidationContext
): string[] {
  const reasons: string[] = [];
  const allowed = collectAllowedNumbers(context);
  const combined = [
    prose.archetype,
    prose.tagline,
    prose.description,
    ...prose.strengths,
    prose.funFact,
  ].join(" ");

  // Zero-metric contradictions (e.g. claiming merged PRs when prsMerged === 0)
  if (context.metrics.prsMerged === 0) {
    const prClaim = combined.match(
      /\b(\d{1,3}(?:,\d{3})*|\d+)\s+(?:merged\s+)?(?:prs?|pull requests?)\b/i
    );
    if (prClaim && Number(prClaim[1].replace(/,/g, "")) > 0) {
      reasons.push("claims_merged_prs_when_zero");
    }
  }
  if (context.metrics.longestStreak === 0) {
    const streakClaim = combined.match(
      /\b(\d{1,3}(?:,\d{3})*|\d+)[- ]day\s+(?:coding\s+)?streak\b/i
    );
    if (streakClaim && Number(streakClaim[1].replace(/,/g, "")) > 0) {
      reasons.push("claims_streak_when_zero");
    }
  }

  // Strip clock times (e.g. "1am", "9:30pm") and hyphenated "9-to-5" before
  // checking metric numbers; schedule consistency is handled separately.
  const withoutClockTimes = combined
    .replace(/\b9[- ]to[- ]5\b/gi, " ")
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, " ");

  const numberPattern = /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(%|percent)?/gi;
  let match: RegExpExecArray | null;
  while ((match = numberPattern.exec(withoutClockTimes)) !== null) {
    const rawNum = match[1].replace(/,/g, "");
    const value = Number(rawNum);
    if (!Number.isFinite(value)) continue;
    const isPct = Boolean(match[2]);
    if (!isSupportedNumber(value, rawNum, isPct, allowed)) {
      reasons.push(`unsupported_number:${match[0].trim()}`);
      break;
    }
  }

  return reasons;
}

function checkDimensionConsistency(
  prose: PersonalityAiProse,
  context: PersonalityValidationContext
): string[] {
  const reasons: string[] = [];
  const { workingStyle, commitPattern, collaborationStyle } =
    context.dimensions;
  const combined = [
    prose.archetype,
    prose.tagline,
    prose.description,
    ...prose.strengths,
    prose.funFact,
  ].join(" ");

  if (workingStyle === "Early Bird") {
    if (hasUnnegatedMatch(combined, NIGHT_OWL_PATTERNS)) {
      reasons.push("contradicts_working_style:Early Bird");
    }
  } else if (workingStyle === "Night Owl") {
    if (hasUnnegatedMatch(combined, EARLY_BIRD_PATTERNS)) {
      reasons.push("contradicts_working_style:Night Owl");
    }
  } else if (workingStyle === "9-to-5 Developer") {
    if (
      hasUnnegatedMatch(combined, [
        /\bnight owl\b/gi,
        /\bearly bird\b/gi,
        /\bnocturnal\b/gi,
      ])
    ) {
      reasons.push("contradicts_working_style:9-to-5 Developer");
    }
  }

  if (
    commitPattern === "Sprinter" &&
    hasUnnegatedMatch(combined, [/\bmarathoner\b/gi])
  ) {
    reasons.push("contradicts_commit_pattern:Sprinter");
  } else if (
    commitPattern === "Marathoner" &&
    hasUnnegatedMatch(combined, [/\bsprinter\b/gi])
  ) {
    reasons.push("contradicts_commit_pattern:Marathoner");
  }

  if (
    collaborationStyle === "Solo Coder" &&
    hasUnnegatedMatch(combined, [
      /\bopen[- ]source hero\b/gi,
      /\bteam player\b/gi,
    ])
  ) {
    reasons.push("contradicts_collaboration_style:Solo Coder");
  } else if (
    collaborationStyle === "Team Player" &&
    hasUnnegatedMatch(combined, [
      /\bsolo coder\b/gi,
      /\bopen[- ]source hero\b/gi,
    ])
  ) {
    reasons.push("contradicts_collaboration_style:Team Player");
  } else if (
    collaborationStyle === "Open Source Hero" &&
    hasUnnegatedMatch(combined, [/\bsolo coder\b/gi])
  ) {
    reasons.push("contradicts_collaboration_style:Open Source Hero");
  }

  // Avoid unused warning if NINE_TO_FIVE_PATTERNS is checked for Early Bird / Night Owl
  if (
    (workingStyle === "Early Bird" || workingStyle === "Night Owl") &&
    hasUnnegatedMatch(combined, NINE_TO_FIVE_PATTERNS)
  ) {
    reasons.push(`contradicts_working_style:${workingStyle}`);
  }

  return reasons;
}

/**
 * Validates parsed AI personality prose against structural bounds and, when
 * supplied, deterministic dimensions and source metrics.
 */
export function validatePersonalityAiReport(
  prose: PersonalityAiProse,
  context?: PersonalityValidationContext
): PersonalityValidationResult {
  const reasons: string[] = [];

  if (
    prose.archetype.length > MAX_ARCHETYPE_LEN ||
    /\n/.test(prose.archetype)
  ) {
    reasons.push("invalid_archetype_format");
  }
  if (prose.tagline.length > MAX_TAGLINE_LEN) {
    reasons.push("tagline_too_long");
  }
  if (prose.description.length > MAX_DESCRIPTION_LEN) {
    reasons.push("description_too_long");
  }
  if (prose.funFact.length > MAX_FUN_FACT_LEN) {
    reasons.push("fun_fact_too_long");
  }
  if (prose.strengths.some((s) => s.length > MAX_STRENGTH_LEN)) {
    reasons.push("strength_too_long");
  }

  const allText = [
    prose.archetype,
    prose.tagline,
    prose.description,
    ...prose.strengths,
    prose.funFact,
  ].join(" ");
  if (PLACEHOLDER_PATTERN.test(allText)) {
    reasons.push("contains_template_placeholder");
  }

  if (context) {
    reasons.push(...checkDimensionConsistency(prose, context));
    reasons.push(...checkNumericGrounding(prose, context));
  }

  return { valid: reasons.length === 0, reasons };
}

/**
 * Validates a model's reply to `personalityReportPrompt`. Returns null when
 * any field is unusable, contradictory, or ungrounded against `context`, so the
 * caller keeps the rule-based report instead of caching or rendering bad prose.
 */
export function parsePersonalityAiReport(
  raw: string,
  context?: PersonalityValidationContext
): PersonalityAiProse | null {
  const parsed = extractJson<Record<string, unknown>>(raw);
  if (!parsed || Array.isArray(parsed) || !Array.isArray(parsed.strengths)) {
    return null;
  }

  const archetype = nonBlank(parsed.archetype);
  const tagline = nonBlank(parsed.tagline);
  const description = nonBlank(parsed.description);
  const funFact = nonBlank(parsed.funFact);

  const seenStrengths = new Set<string>();
  const strengths: string[] = [];
  for (const item of parsed.strengths) {
    const s = nonBlank(item);
    if (!s) continue;
    const key = s.toLowerCase();
    if (seenStrengths.has(key)) continue;
    seenStrengths.add(key);
    strengths.push(s);
    if (strengths.length >= MAX_STRENGTHS) break;
  }

  if (!archetype || !tagline || !description || !funFact || !strengths.length) {
    return null;
  }

  const prose: PersonalityAiProse = {
    archetype,
    tagline,
    description,
    strengths,
    funFact,
  };

  const validation = validatePersonalityAiReport(prose, context);
  if (!validation.valid) {
    return null;
  }

  return prose;
}
