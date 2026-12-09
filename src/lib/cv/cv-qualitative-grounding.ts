/**
 * cv-qualitative-grounding.ts
 *
 * cv-grounding.ts checks that every *number* in AI-generated resume text
 * traces back to the user's GitHub data. It says nothing about *qualitative*
 * claims — "led a team", "deployed to production", "optimized performance",
 * "designed the architecture", "deep expertise in X" — which carry no
 * number at all and so reach the resume completely unchecked.
 *
 * Two different checks live here, for two different reasons:
 *
 * 1. Categorically unsupportable claims (leadership/people-management,
 *    sole ownership, production/deployment status). DevTrack's data model
 *    has no field for team structure, reporting lines, or deployment
 *    status — GitHub activity data cannot possibly ground these, so they
 *    are rejected unconditionally. This isn't a blanket ban on wording;
 *    it's that no evidence for this *category* of claim can ever exist
 *    here, so "no evidence found" is always the correct answer.
 *
 * 2. Evidence-gated claims (architectural ownership, performance
 *    optimization, technology expertise). Real evidence for these CAN
 *    exist in the data (substantial contribution to a repo, performance-
 *    related work in its PRs/commits, high-confidence tech detection), so
 *    these are only rejected when that evidence is absent — a legitimate
 *    "Architected the payments service" for a repo with several merged PRs
 *    is left alone.
 *
 * @module cv-qualitative-grounding
 */

import type {
  ContributionClassification,
  RepositoryAnalysis,
} from "@/types/cv-types";

export interface QualitativeFacts {
  /** Lower-cased tech names detected at "high" confidence — strong enough to claim expertise in. */
  expertTechnologies: Set<string>;
  /** True if ANY repository shows substantial contribution (used when no specific repo is named). */
  hasSubstantialOwnershipEvidence: boolean;
  /** True if ANY repository's own text mentions performance-related work. */
  hasAnyPerformanceEvidence: boolean;
}

// People-management nouns. Deliberately excludes "development", "project",
// "effort" etc. — "led the migration effort" is a defensible way to
// describe primary-contributor work; "led a team of engineers" is a
// people-management claim this data has no way to verify. Also excludes
// "reports" and "members" — both are ordinary product-feature nouns
// ("PDF reports", "member invitations") far more often than "direct
// reports" or "team members", so they produced false positives.
const PEOPLE_NOUN =
  "(?:team|teams|engineers?|developers?|staff|crew|squad|interns?|juniors?|people)";

const LEADERSHIP_RE = new RegExp(
  `\\b(?:led|leading|headed|spearheaded|managed|managing|oversaw|supervised|mentored)\\b[^.?!]{0,40}\\b${PEOPLE_NOUN}\\b`,
  "i"
);

const SOLE_OWNERSHIP_RE =
  /\b(?:solely|single-handedly|singlehandedly|single handedly)\b/i;

// "to"/"in" before "production" is required, not optional: a bare mention
// of "production" ("production builds", "production environment") is not
// itself a deployment claim — only "shipped/deployed to production" etc. is.
const DEPLOYMENT_RE =
  /\b(?:deployed|shipped|launched|released)\b[^.?!]{0,30}\b(?:to|in)\s+production\b|\bproduction-ready\b|\blive in production\b/i;

const ARCHITECTURE_RE =
  /\b(?:designed|architected|built|owned)\b[^.?!]{0,30}\b(?:the\s+)?(?:scalable\s+)?architecture\b|\bscalable architecture(?:s)?\b/i;

const PERFORMANCE_CLAIM_RE =
  /\boptimi[sz](?:ed|ing|ation)\b[^.?!]{0,30}\bperformance\b|\bimproved\b[^.?!]{0,20}\bperformance\b/i;

const EXPERTISE_RE =
  /\b(?:deep expertise|expertise|expert|mastery|highly proficient|specialist)\b\s+(?:in|of|with)\s+([A-Za-z][A-Za-z0-9+#.\-]*(?:\s+[A-Za-z][A-Za-z0-9+#.\-]*){0,3})/gi;

const PERFORMANCE_KEYWORDS_RE =
  /\b(?:perf(?:ormance)?|optimi[sz]\w*|latency|throughput|cache|caching|queries?|memory|speed|benchmark\w*)\b/i;

/** At least some real, specific work behind "architected"/"designed the architecture" for this repo. */
function hasSubstantialEvidence(
  repo: Pick<
    RepositoryAnalysis,
    "prsMerged" | "totalAdditions" | "contributionHighlights"
  >
): boolean {
  return (
    repo.prsMerged >= 2 ||
    repo.totalAdditions >= 150 ||
    (repo.contributionHighlights?.length ?? 0) > 0
  );
}

/** The repo's own description/highlights actually mention performance-related work. */
function hasPerformanceEvidence(
  repo: Pick<RepositoryAnalysis, "description" | "contributionHighlights">
): boolean {
  const text = [repo.description ?? "", ...(repo.contributionHighlights ?? [])]
    .join(" ")
    .trim();
  return text.length > 0 && PERFORMANCE_KEYWORDS_RE.test(text);
}

/** Collects the evidence qualitative claims get checked against. */
export function buildQualitativeFacts(
  classification: ContributionClassification
): QualitativeFacts {
  const expertTechnologies = new Set<string>();
  for (const item of [
    ...classification.techStack.languages,
    ...classification.techStack.frameworks,
    ...classification.techStack.tools,
  ]) {
    if (item.confidence === "high") {
      expertTechnologies.add(item.name.toLowerCase());
    }
  }

  return {
    expertTechnologies,
    hasSubstantialOwnershipEvidence: classification.repositoryAnalyses.some(
      hasSubstantialEvidence
    ),
    hasAnyPerformanceEvidence: classification.repositoryAnalyses.some(
      hasPerformanceEvidence
    ),
  };
}

/**
 * "Expert/expertise/mastery in <tech>" is only honest when <tech> (or its
 * first word, so "expert in Rust programming" still matches "rust") is a
 * high-confidence technology in the profile — not merely present at all.
 */
function findUnsupportedExpertiseClaims(
  text: string,
  facts: QualitativeFacts
): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(EXPERTISE_RE)) {
    // The capture group allows "." (for "Node.js", "C#"-style names), so a
    // sentence-ending period gets swallowed too ("Rust." !== "rust"). Strip
    // trailing sentence punctuation only, not punctuation inside the name.
    const claimed = m[1]
      .trim()
      .toLowerCase()
      .replace(/[.,!?;:]+$/, "");
    const firstWord = claimed.split(/\s+/)[0];
    if (
      !facts.expertTechnologies.has(claimed) &&
      !facts.expertTechnologies.has(firstWord)
    ) {
      found.push(m[0]);
    }
  }
  return found;
}

/**
 * Returns the unsupported qualitative claims in `text`, such as "led a team
 * of engineers" or "deployed to production". An empty array means every
 * claim checks out (or no such claim is present).
 *
 * @param repo When the text is about one specific repository (a bullet
 *   point naming it, or a project description), pass it so architecture and
 *   performance claims are checked against that repo's own evidence.
 *   Omit it (or pass null) for repo-agnostic text (the professional summary,
 *   the skills summary) to fall back to profile-wide evidence.
 */
export function findUnsupportedQualitativeClaims(
  text: string,
  facts: QualitativeFacts,
  repo?: RepositoryAnalysis | null
): string[] {
  const found: string[] = [];

  const leadership = text.match(LEADERSHIP_RE);
  if (leadership) found.push(leadership[0]);

  const sole = text.match(SOLE_OWNERSHIP_RE);
  if (sole) found.push(sole[0]);

  const deployment = text.match(DEPLOYMENT_RE);
  if (deployment) found.push(deployment[0]);

  const architecture = text.match(ARCHITECTURE_RE);
  if (architecture) {
    const hasEvidence = repo
      ? hasSubstantialEvidence(repo)
      : facts.hasSubstantialOwnershipEvidence;
    if (!hasEvidence) found.push(architecture[0]);
  }

  const performance = text.match(PERFORMANCE_CLAIM_RE);
  if (performance) {
    const hasEvidence = repo
      ? hasPerformanceEvidence(repo)
      : facts.hasAnyPerformanceEvidence;
    if (!hasEvidence) found.push(performance[0]);
  }

  found.push(...findUnsupportedExpertiseClaims(text, facts));

  return found;
}
