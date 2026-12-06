/**
 * cv-analysis-validation.ts
 *
 * Runtime validation for a {@link ContributionClassification}.
 *
 * POST /api/cv/generate falls back to the copy of the analysis the client
 * already holds when no `cv_analyses` row is cached (the cache write is
 * non-fatal). That copy is request input, so it has to be checked at every
 * depth the resume generator and its prompt builders dereference — a
 * top-level shape test lets `{ techStack: {}, contributionScores: {} }`
 * through, which then throws inside `cvProfessionalSummaryPrompt`.
 *
 * Rules are derived from what `cv-classifier.ts` actually produces. Size caps
 * are deliberately far above real classifier output so a valid analysis is
 * never rejected; they exist only to bound pathological input.
 *
 * This module is pure: no network, no database, no mutation of its input.
 *
 * @module cv-analysis-validation
 */

import type {
  ContributionClassification,
  ContributionScores,
  DomainScore,
  EngineeringDomain,
  RepositoryAnalysis,
  TechItem,
  TechStack,
} from "@/types/cv-types";

/* ------------------------------------------------------------------ */
/*  Size caps                                                          */
/* ------------------------------------------------------------------ */

/** cv-github-fetcher scans at most 50 repositories (REPO_LIMIT). */
const MAX_REPOSITORY_ANALYSES = 500;
/** mapToDomains emits at most one entry per EngineeringDomain (9 today). */
const MAX_DOMAINS = 50;
/** detectTechnologies is bounded by the keyword maps it searches. */
const MAX_TECH_ITEMS = 500;
/** scoreContributions keeps the top 5 languages. */
const MAX_TOP_LANGUAGES = 50;
/** analyzeRepository keeps at most 5 contribution highlights. */
const MAX_CONTRIBUTION_HIGHLIGHTS = 50;
/** The GraphQL query asks for 10 languages and 10 topics per repository. */
const MAX_STRING_LIST = 200;
/** mapToDomains pushes a handful of evidence strings per domain. */
const MAX_EVIDENCE = 200;
/** analyzeRepository scores 8 built-in roles; custom roles may add more. */
const MAX_ROLE_KEYS = 200;
/** Longest single string: repository descriptions and bounded highlights. */
const MAX_STRING_LENGTH = 4000;

/* ------------------------------------------------------------------ */
/*  Enum value sets                                                    */
/* ------------------------------------------------------------------ */

/**
 * Resolves to `Listed` when it covers `Union`, and to `never` otherwise.
 *
 * The `ReadonlySet<Exhaustive<...>>` annotations below therefore stop
 * compiling if a union in cv-types.ts gains a member that is missing from
 * the matching array here, so a new domain or tech source cannot be added
 * without updating this validator.
 */
type Exhaustive<Union, Listed extends Union> = [
  Exclude<Union, Listed>,
] extends [never]
  ? Listed
  : never;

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

const COMPLEXITIES = [
  "low",
  "medium",
  "high",
] as const satisfies readonly RepositoryAnalysis["complexity"][];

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

const DOMAIN_VALUES: ReadonlySet<
  Exhaustive<EngineeringDomain, (typeof ENGINEERING_DOMAINS)[number]>
> = new Set(ENGINEERING_DOMAINS);

const COMPLEXITY_VALUES: ReadonlySet<
  Exhaustive<RepositoryAnalysis["complexity"], (typeof COMPLEXITIES)[number]>
> = new Set(COMPLEXITIES);

const TECH_CONFIDENCE_VALUES: ReadonlySet<
  Exhaustive<TechItem["confidence"], (typeof TECH_CONFIDENCES)[number]>
> = new Set(TECH_CONFIDENCES);

const TECH_SOURCE_VALUES: ReadonlySet<
  Exhaustive<TechItem["source"], (typeof TECH_SOURCES)[number]>
> = new Set(TECH_SOURCES);

/* ------------------------------------------------------------------ */
/*  Result type                                                        */
/* ------------------------------------------------------------------ */

export type ClassificationValidation =
  | { ok: true; value: ContributionClassification }
  | { ok: false; path: string; reason: string };

/* ------------------------------------------------------------------ */
/*  Field helpers                                                      */
/* ------------------------------------------------------------------ */

/**
 * Internal signal carrying the first offending field out of the nested
 * validators. It never escapes this module: `validateClassification` is the
 * only entry point and converts it into a `{ ok: false }` result.
 *
 * `reason` is always a fixed phrase — submitted values are never echoed back,
 * since they would end up in an HTTP response body.
 */
class InvalidAnalysisField extends Error {
  constructor(
    readonly path: string,
    readonly reason: string
  ) {
    super(`${path} ${reason}`);
    this.name = "InvalidAnalysisField";
  }
}

function fail(path: string, reason: string): never {
  throw new InvalidAnalysisField(path, reason);
}

function requireRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(path, "must be an object");
  }
  return value as Record<string, unknown>;
}

function requireArray(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value)) fail(path, "must be an array");
  if (value.length > max) fail(path, `must have at most ${max} entries`);
  return value;
}

function requireString(value: unknown, path: string): string {
  if (typeof value !== "string") fail(path, "must be a string");
  if (value.length > MAX_STRING_LENGTH) {
    fail(path, `must be at most ${MAX_STRING_LENGTH} characters`);
  }
  return value;
}

/** Repository descriptions come straight from GitHub, so they may be null. */
function requireNullableString(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null;
  return requireString(value, path);
}

/** Every classifier count is a non-negative total; zero-activity users give 0. */
function requireCount(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(path, "must be a finite number");
  }
  if (value < 0) fail(path, "must not be negative");
  return value;
}

/** Domain and role relevance scores are clamped to 0-100 by the classifier. */
function requireScore(value: unknown, path: string): number {
  const score = requireCount(value, path);
  if (score > 100) fail(path, "must be between 0 and 100");
  return score;
}

function requireEnum<T extends string>(
  value: unknown,
  path: string,
  allowed: ReadonlySet<T>,
  label: string
): T {
  if (typeof value !== "string" || !allowed.has(value as T)) {
    fail(path, `must be one of the known ${label}`);
  }
  return value as T;
}

function requireStringList(
  value: unknown,
  path: string,
  max: number
): string[] {
  return requireArray(value, path, max).map((item, index) =>
    requireString(item, `${path}[${index}]`)
  );
}

/* ------------------------------------------------------------------ */
/*  Nested validators                                                  */
/* ------------------------------------------------------------------ */

function validateTechItem(value: unknown, path: string): TechItem {
  const item = requireRecord(value, path);
  return {
    name: requireString(item.name, `${path}.name`),
    confidence: requireEnum(
      item.confidence,
      `${path}.confidence`,
      TECH_CONFIDENCE_VALUES,
      "confidence levels"
    ),
    source: requireEnum(
      item.source,
      `${path}.source`,
      TECH_SOURCE_VALUES,
      "detection sources"
    ),
    occurrences: requireCount(item.occurrences, `${path}.occurrences`),
  };
}

function validateTechStack(value: unknown, path: string): TechStack {
  const stack = requireRecord(value, path);
  const items = (key: keyof TechStack): TechItem[] =>
    requireArray(stack[key], `${path}.${key}`, MAX_TECH_ITEMS).map(
      (item, index) => validateTechItem(item, `${path}.${key}[${index}]`)
    );

  return {
    languages: items("languages"),
    frameworks: items("frameworks"),
    tools: items("tools"),
  };
}

function validateDomainScore(value: unknown, path: string): DomainScore {
  const domainScore = requireRecord(value, path);
  return {
    domain: requireEnum(
      domainScore.domain,
      `${path}.domain`,
      DOMAIN_VALUES,
      "engineering domains"
    ),
    score: requireScore(domainScore.score, `${path}.score`),
    evidence: requireStringList(
      domainScore.evidence,
      `${path}.evidence`,
      MAX_EVIDENCE
    ),
  };
}

/**
 * Role names are chosen by the user, so a bad entry is reported against the
 * map itself rather than against the offending key.
 */
function validateRelevanceByRole(
  value: unknown,
  path: string
): Record<string, number> {
  const record = requireRecord(value, path);
  const roles = Object.keys(record);
  if (roles.length > MAX_ROLE_KEYS) {
    fail(path, `must have at most ${MAX_ROLE_KEYS} entries`);
  }

  const relevanceByRole: Record<string, number> = {};
  for (const role of roles) {
    const score = record[role];
    if (
      typeof score !== "number" ||
      !Number.isFinite(score) ||
      score < 0 ||
      score > 100
    ) {
      fail(path, "must map each role to a number between 0 and 100");
    }
    relevanceByRole[role] = score;
  }
  return relevanceByRole;
}

function validateRepositoryAnalysis(
  value: unknown,
  path: string
): RepositoryAnalysis {
  const repo = requireRecord(value, path);

  const analysis: RepositoryAnalysis = {
    name: requireString(repo.name, `${path}.name`),
    nameWithOwner: requireString(repo.nameWithOwner, `${path}.nameWithOwner`),
    url: requireString(repo.url, `${path}.url`),
    description: requireNullableString(repo.description, `${path}.description`),
    detectedDomains: requireArray(
      repo.detectedDomains,
      `${path}.detectedDomains`,
      MAX_DOMAINS
    ).map((domain, index) =>
      requireEnum(
        domain,
        `${path}.detectedDomains[${index}]`,
        DOMAIN_VALUES,
        "engineering domains"
      )
    ),
    languages: requireStringList(
      repo.languages,
      `${path}.languages`,
      MAX_STRING_LIST
    ),
    topics: requireStringList(repo.topics, `${path}.topics`, MAX_STRING_LIST),
    complexity: requireEnum(
      repo.complexity,
      `${path}.complexity`,
      COMPLEXITY_VALUES,
      "complexity levels"
    ),
    prsMerged: requireCount(repo.prsMerged, `${path}.prsMerged`),
    totalAdditions: requireCount(repo.totalAdditions, `${path}.totalAdditions`),
    totalDeletions: requireCount(repo.totalDeletions, `${path}.totalDeletions`),
    relevanceByRole: validateRelevanceByRole(
      repo.relevanceByRole,
      `${path}.relevanceByRole`
    ),
  };

  // Optional: analyses cached before contribution highlights existed omit it.
  if (
    repo.contributionHighlights !== undefined &&
    repo.contributionHighlights !== null
  ) {
    analysis.contributionHighlights = requireStringList(
      repo.contributionHighlights,
      `${path}.contributionHighlights`,
      MAX_CONTRIBUTION_HIGHLIGHTS
    );
  }

  return analysis;
}

function validateContributionScores(
  value: unknown,
  path: string
): ContributionScores {
  const scores = requireRecord(value, path);
  return {
    totalPRsMerged: requireCount(
      scores.totalPRsMerged,
      `${path}.totalPRsMerged`
    ),
    totalCommits: requireCount(scores.totalCommits, `${path}.totalCommits`),
    totalAdditions: requireCount(
      scores.totalAdditions,
      `${path}.totalAdditions`
    ),
    totalDeletions: requireCount(
      scores.totalDeletions,
      `${path}.totalDeletions`
    ),
    totalReposContributed: requireCount(
      scores.totalReposContributed,
      `${path}.totalReposContributed`
    ),
    totalIssues: requireCount(scores.totalIssues, `${path}.totalIssues`),
    totalReviews: requireCount(scores.totalReviews, `${path}.totalReviews`),
    avgPRSize: requireCount(scores.avgPRSize, `${path}.avgPRSize`),
    topLanguages: requireStringList(
      scores.topLanguages,
      `${path}.topLanguages`,
      MAX_TOP_LANGUAGES
    ),
  };
}

/* ------------------------------------------------------------------ */
/*  Public API                                                         */
/* ------------------------------------------------------------------ */

/**
 * Top-level shape test only — `repositoryAnalyses` and `domains` are arrays
 * and `techStack` / `contributionScores` are present.
 *
 * Use this when nothing but a single top-level field is read (the cache
 * freshness comparison reads `generatedAt`). Anything that is handed to the
 * resume generator must go through {@link validateClassification} instead.
 */
export function isClassification(
  value: unknown
): value is ContributionClassification {
  const candidate = value as ContributionClassification | null | undefined;
  return (
    !!candidate &&
    Array.isArray(candidate.repositoryAnalyses) &&
    Array.isArray(candidate.domains) &&
    !!candidate.techStack &&
    !!candidate.contributionScores
  );
}

/**
 * Validates an untrusted analysis at every depth the resume generator reads.
 *
 * On success, returns a normalised copy containing only known fields, so the
 * generator can never see anything this validator did not check. Unknown
 * extra keys are accepted and dropped rather than rejected.
 *
 * On failure, returns the first offending field path and a fixed reason.
 * Neither ever contains a submitted value.
 */
export function validateClassification(
  value: unknown
): ClassificationValidation {
  try {
    const root = requireRecord(value, "analysis");
    return {
      ok: true,
      value: {
        techStack: validateTechStack(root.techStack, "techStack"),
        domains: requireArray(root.domains, "domains", MAX_DOMAINS).map(
          (domain, index) => validateDomainScore(domain, `domains[${index}]`)
        ),
        primaryDomain: requireEnum(
          root.primaryDomain,
          "primaryDomain",
          DOMAIN_VALUES,
          "engineering domains"
        ),
        repositoryAnalyses: requireArray(
          root.repositoryAnalyses,
          "repositoryAnalyses",
          MAX_REPOSITORY_ANALYSES
        ).map((repo, index) =>
          validateRepositoryAnalysis(repo, `repositoryAnalyses[${index}]`)
        ),
        contributionScores: validateContributionScores(
          root.contributionScores,
          "contributionScores"
        ),
        generatedAt: requireString(root.generatedAt, "generatedAt"),
      },
    };
  } catch (err) {
    if (err instanceof InvalidAnalysisField) {
      return { ok: false, path: err.path, reason: err.reason };
    }
    throw err;
  }
}
