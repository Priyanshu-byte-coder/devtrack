/**
 * cv-analysis-validation.ts
 *
 * Runtime validation for a `ContributionClassification` that arrives from a
 * client.
 *
 * `POST /api/cv/generate` falls back to the client's copy of the analysis when
 * the server-side `cv_analyses` cache is empty (the cache write is non-fatal).
 * That copy is untrusted input, and the prompt builders in `cv-prompts.ts` and
 * the rule-based generators in `cv-ai-generator.ts` read nested fields
 * directly — so a payload that only looks right at the top level reaches the
 * generator and throws a `TypeError` (#4351).
 *
 * The rules below mirror what `cv-classifier.ts` actually produces. Validation
 * is **structural only**: it proves a payload is shaped like classifier output,
 * never that the metrics inside it are authentic.
 *
 * @module cv-analysis-validation
 */

import type {
  ContributionClassification,
  EngineeringDomain,
  RepositoryAnalysis,
  TechItem,
} from "@/types/cv-types";

/* ------------------------------------------------------------------ */
/*  Size caps                                                          */
/* ------------------------------------------------------------------ */

// Generous ceilings so a fallback analysis cannot push an oversized payload
// into the AI prompt. Each one sits well above what the classifier can emit;
// the real limit it is derived from is noted alongside.

/** `cv-github-fetcher.ts` caps the scan at `REPO_LIMIT = 50` repositories. */
const MAX_REPOSITORY_ANALYSES = 200;

/** Distinct languages (10 per repo x 50 repos) plus the known tech names. */
const MAX_TECH_ITEMS = 1000;

/** `EngineeringDomain` has 9 members, so `mapToDomains` emits at most 9. */
const MAX_DOMAINS = 32;

/** Per-repo `languages`/`topics` are fetched with `first: 10`. */
const MAX_SHORT_LIST = 64;

/** `scoreContributions` keeps `topLanguages.slice(0, 5)`. */
const MAX_TOP_LANGUAGES = 32;

/** `analyzeRepository` scores 8 known roles; custom roles may add more. */
const MAX_ROLE_KEYS = 64;

/** Names, URLs, topics, tech names, timestamps. */
const MAX_NAME_LENGTH = 512;

/** Repository descriptions, which come from GitHub as free text. */
const MAX_DESCRIPTION_LENGTH = 4096;

/* ------------------------------------------------------------------ */
/*  Enum values                                                        */
/* ------------------------------------------------------------------ */

const ENGINEERING_DOMAINS = [
  "Frontend",
  "Backend",
  "AI_ML",
  "DevOps",
  "DataScience",
  "Security",
  "Mobile",
  "Systems",
  "FullStack",
] as const satisfies readonly EngineeringDomain[];

const TECH_CONFIDENCES = [
  "high",
  "medium",
  "low",
] as const satisfies readonly TechItem["confidence"][];

const TECH_SOURCES = [
  "language",
  "topic",
  "file_path",
  "pr_content",
  "commit_message",
] as const satisfies readonly TechItem["source"][];

const COMPLEXITIES = [
  "low",
  "medium",
  "high",
] as const satisfies readonly RepositoryAnalysis["complexity"][];

/** Accepts only `never`, so a non-empty argument fails to compile. */
type AssertNever<T extends never> = T;

/**
 * Compile-time exhaustiveness guard. Adding a member to any of the unions
 * below without listing it in the matching array above leaves a leftover
 * member here, and this alias stops compiling.
 */
export type AllClassificationEnumsListed = AssertNever<
  | Exclude<EngineeringDomain, (typeof ENGINEERING_DOMAINS)[number]>
  | Exclude<TechItem["confidence"], (typeof TECH_CONFIDENCES)[number]>
  | Exclude<TechItem["source"], (typeof TECH_SOURCES)[number]>
  | Exclude<RepositoryAnalysis["complexity"], (typeof COMPLEXITIES)[number]>
>;

/* ------------------------------------------------------------------ */
/*  Result type                                                        */
/* ------------------------------------------------------------------ */

/** A rejected analysis: which field failed, and why. Never echoes values. */
export interface ClassificationFailure {
  readonly ok: false;
  /** Dotted path to the offending field, e.g. `techStack.languages[0].name`. */
  readonly path: string;
  /** Short reason, e.g. `must be an array`. */
  readonly reason: string;
}

export type ClassificationValidation =
  | { readonly ok: true; readonly value: ContributionClassification }
  | ClassificationFailure;

/** Builds the client-facing message for a rejected analysis. */
export function formatClassificationError(
  failure: Pick<ClassificationFailure, "path" | "reason">
): string {
  return `Invalid analysis: ${failure.path} ${failure.reason}`;
}

function fail(path: string, reason: string): ClassificationFailure {
  return { ok: false, path, reason };
}

/* ------------------------------------------------------------------ */
/*  Primitive checks                                                   */
/* ------------------------------------------------------------------ */

/** True for plain objects only — `null` and arrays are rejected. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkRecord(
  value: unknown,
  path: string
): ClassificationFailure | null {
  return isRecord(value) ? null : fail(path, "must be an object");
}

function checkString(
  value: unknown,
  path: string,
  maxLength: number
): ClassificationFailure | null {
  if (typeof value !== "string") return fail(path, "must be a string");
  if (value.length > maxLength) {
    return fail(path, `must be at most ${maxLength} characters`);
  }
  return null;
}

/** `RepositoryAnalysis.description` is `string | null`. */
function checkNullableString(
  value: unknown,
  path: string,
  maxLength: number
): ClassificationFailure | null {
  return value === null ? null : checkString(value, path, maxLength);
}

/** Counts and totals: finite and never negative. */
function checkCount(
  value: unknown,
  path: string
): ClassificationFailure | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return fail(path, "must be a finite number of at least 0");
  }
  return null;
}

/** Domain scores and role relevance, both clamped to 0-100 by the classifier. */
function checkScore(
  value: unknown,
  path: string
): ClassificationFailure | null {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 100
  ) {
    return fail(path, "must be a number between 0 and 100");
  }
  return null;
}

function checkArray(
  value: unknown,
  path: string,
  maxItems: number
): ClassificationFailure | null {
  if (!Array.isArray(value)) return fail(path, "must be an array");
  if (value.length > maxItems) {
    return fail(path, `must contain at most ${maxItems} items`);
  }
  return null;
}

function checkStringArray(
  value: unknown,
  path: string,
  maxItems: number
): ClassificationFailure | null {
  const arrayFailure = checkArray(value, path, maxItems);
  if (arrayFailure) return arrayFailure;
  for (const [index, item] of (value as unknown[]).entries()) {
    const failure = checkString(item, `${path}[${index}]`, MAX_NAME_LENGTH);
    if (failure) return failure;
  }
  return null;
}

function checkEnum(
  value: unknown,
  path: string,
  allowed: readonly string[]
): ClassificationFailure | null {
  if (typeof value !== "string") return fail(path, "must be a string");
  if (!allowed.includes(value)) {
    return fail(path, `must be one of: ${allowed.join(", ")}`);
  }
  return null;
}

function checkDomainArray(
  value: unknown,
  path: string,
  maxItems: number
): ClassificationFailure | null {
  const arrayFailure = checkArray(value, path, maxItems);
  if (arrayFailure) return arrayFailure;
  for (const [index, item] of (value as unknown[]).entries()) {
    const failure = checkEnum(item, `${path}[${index}]`, ENGINEERING_DOMAINS);
    if (failure) return failure;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/*  Composite checks                                                   */
/* ------------------------------------------------------------------ */

/** One `TechItem`, as emitted by `detectTechnologies`. */
function checkTechItem(
  value: unknown,
  path: string
): ClassificationFailure | null {
  const recordFailure = checkRecord(value, path);
  if (recordFailure) return recordFailure;
  const item = value as Record<string, unknown>;

  return (
    checkString(item.name, `${path}.name`, MAX_NAME_LENGTH) ??
    checkEnum(item.confidence, `${path}.confidence`, TECH_CONFIDENCES) ??
    checkEnum(item.source, `${path}.source`, TECH_SOURCES) ??
    checkCount(item.occurrences, `${path}.occurrences`)
  );
}

/** The `languages` / `frameworks` / `tools` buckets of a `TechStack`. */
function checkTechBucket(
  value: unknown,
  path: string
): ClassificationFailure | null {
  const arrayFailure = checkArray(value, path, MAX_TECH_ITEMS);
  if (arrayFailure) return arrayFailure;
  for (const [index, item] of (value as unknown[]).entries()) {
    const failure = checkTechItem(item, `${path}[${index}]`);
    if (failure) return failure;
  }
  return null;
}

function checkTechStack(
  value: unknown,
  path: string
): ClassificationFailure | null {
  const recordFailure = checkRecord(value, path);
  if (recordFailure) return recordFailure;
  const stack = value as Record<string, unknown>;

  return (
    checkTechBucket(stack.languages, `${path}.languages`) ??
    checkTechBucket(stack.frameworks, `${path}.frameworks`) ??
    checkTechBucket(stack.tools, `${path}.tools`)
  );
}

/** One `DomainScore`, as emitted by `mapToDomains`. */
function checkDomainScore(
  value: unknown,
  path: string
): ClassificationFailure | null {
  const recordFailure = checkRecord(value, path);
  if (recordFailure) return recordFailure;
  const domain = value as Record<string, unknown>;

  return (
    checkEnum(domain.domain, `${path}.domain`, ENGINEERING_DOMAINS) ??
    checkScore(domain.score, `${path}.score`) ??
    checkStringArray(domain.evidence, `${path}.evidence`, MAX_SHORT_LIST)
  );
}

/**
 * `relevanceByRole` maps a role name to a 0-100 score. Custom roles are
 * allowed, so only the key count, key type and value range are checked —
 * the keys themselves are never echoed back.
 */
function checkRelevanceByRole(
  value: unknown,
  path: string
): ClassificationFailure | null {
  const recordFailure = checkRecord(value, path);
  if (recordFailure) return recordFailure;
  const entries = Object.entries(value as Record<string, unknown>);

  if (entries.length > MAX_ROLE_KEYS) {
    return fail(path, `must contain at most ${MAX_ROLE_KEYS} roles`);
  }
  for (const [role, score] of entries) {
    if (role.length > MAX_NAME_LENGTH) {
      return fail(
        path,
        `role names must be at most ${MAX_NAME_LENGTH} characters`
      );
    }
    if (checkScore(score, path)) {
      return fail(path, "role scores must be numbers between 0 and 100");
    }
  }
  return null;
}

/** One `RepositoryAnalysis`, as emitted by `analyzeRepository`. */
function checkRepositoryAnalysis(
  value: unknown,
  path: string
): ClassificationFailure | null {
  const recordFailure = checkRecord(value, path);
  if (recordFailure) return recordFailure;
  const repo = value as Record<string, unknown>;

  return (
    checkString(repo.name, `${path}.name`, MAX_NAME_LENGTH) ??
    checkString(repo.nameWithOwner, `${path}.nameWithOwner`, MAX_NAME_LENGTH) ??
    checkString(repo.url, `${path}.url`, MAX_NAME_LENGTH) ??
    checkNullableString(
      repo.description,
      `${path}.description`,
      MAX_DESCRIPTION_LENGTH
    ) ??
    checkDomainArray(
      repo.detectedDomains,
      `${path}.detectedDomains`,
      MAX_DOMAINS
    ) ??
    checkStringArray(repo.languages, `${path}.languages`, MAX_SHORT_LIST) ??
    checkStringArray(repo.topics, `${path}.topics`, MAX_SHORT_LIST) ??
    checkEnum(repo.complexity, `${path}.complexity`, COMPLEXITIES) ??
    checkCount(repo.prsMerged, `${path}.prsMerged`) ??
    checkCount(repo.totalAdditions, `${path}.totalAdditions`) ??
    checkCount(repo.totalDeletions, `${path}.totalDeletions`) ??
    checkRelevanceByRole(repo.relevanceByRole, `${path}.relevanceByRole`)
  );
}

/** `ContributionScores`, as emitted by `scoreContributions`. */
function checkContributionScores(
  value: unknown,
  path: string
): ClassificationFailure | null {
  const recordFailure = checkRecord(value, path);
  if (recordFailure) return recordFailure;
  const scores = value as Record<string, unknown>;

  return (
    checkCount(scores.totalPRsMerged, `${path}.totalPRsMerged`) ??
    checkCount(scores.totalCommits, `${path}.totalCommits`) ??
    checkCount(scores.totalAdditions, `${path}.totalAdditions`) ??
    checkCount(scores.totalDeletions, `${path}.totalDeletions`) ??
    checkCount(scores.totalReposContributed, `${path}.totalReposContributed`) ??
    checkCount(scores.totalIssues, `${path}.totalIssues`) ??
    checkCount(scores.totalReviews, `${path}.totalReviews`) ??
    checkCount(scores.avgPRSize, `${path}.avgPRSize`) ??
    checkStringArray(
      scores.topLanguages,
      `${path}.topLanguages`,
      MAX_TOP_LANGUAGES
    )
  );
}

/* ------------------------------------------------------------------ */
/*  Entry points                                                       */
/* ------------------------------------------------------------------ */

/**
 * Validates an untrusted `ContributionClassification` at every depth the
 * resume generator reads.
 *
 * Unknown extra keys are ignored rather than rejected, so a newer client can
 * still talk to an older server. Empty arrays, zero counts, a `null`
 * description and custom `relevanceByRole` keys are all valid — they are what
 * a brand-new or low-activity account produces.
 *
 * @param value - Parsed JSON from the request body.
 * @returns The payload, narrowed, or the first field that failed and why.
 */
export function validateClassification(
  value: unknown
): ClassificationValidation {
  const recordFailure = checkRecord(value, "analysis");
  if (recordFailure) return recordFailure;
  const analysis = value as Record<string, unknown>;

  const failure =
    checkTechStack(analysis.techStack, "techStack") ??
    checkEnum(analysis.primaryDomain, "primaryDomain", ENGINEERING_DOMAINS) ??
    checkArray(analysis.domains, "domains", MAX_DOMAINS) ??
    checkArray(
      analysis.repositoryAnalyses,
      "repositoryAnalyses",
      MAX_REPOSITORY_ANALYSES
    ) ??
    checkContributionScores(
      analysis.contributionScores,
      "contributionScores"
    ) ??
    checkString(analysis.generatedAt, "generatedAt", MAX_NAME_LENGTH);
  if (failure) return failure;

  for (const [index, domain] of (analysis.domains as unknown[]).entries()) {
    const domainFailure = checkDomainScore(domain, `domains[${index}]`);
    if (domainFailure) return domainFailure;
  }

  const repos = analysis.repositoryAnalyses as unknown[];
  for (const [index, repo] of repos.entries()) {
    const repoFailure = checkRepositoryAnalysis(
      repo,
      `repositoryAnalyses[${index}]`
    );
    if (repoFailure) return repoFailure;
  }

  // Every field the generator reads has now been checked, so the narrowing
  // cast is backed by the checks above rather than by trust in the caller.
  return { ok: true, value: value as ContributionClassification };
}

/**
 * Type-guard form of {@link validateClassification}, for call sites that only
 * need a boolean. Replaces the shallow top-level-only guard that used to live
 * in `src/app/api/cv/generate/route.ts`.
 */
export function isClassification(
  value: unknown
): value is ContributionClassification {
  return validateClassification(value).ok;
}
