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

import { DOMAIN_TECH_MAP } from "@/lib/cv/cv-classifier";
import { escapeRegExp } from "@/lib/escape-regexp";
import type {
  ContributionClassification,
  RepositoryAnalysis,
} from "@/types/cv-types";

export interface QualitativeFacts {
  /** Lower-cased tech names detected at "high" confidence — strong enough to claim expertise in. */
  expertTechnologies: Set<string>;
  /** Lower-cased tech names detected at "medium" or "low" confidence — present, but not expert-level. */
  nonExpertTechnologies?: Set<string>;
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

// The claim does not need the word "performance": "reduced latency" and
// "improved throughput" are the same unsupported claim in other words.
const PERFORMANCE_CLAIM_RE =
  /\b(?:optimi[sz](?:ed|ing|ation)|improved|reduced|cut|lowered|boosted|increased)\b[^.?!]{0,30}\b(?:performance|latency|throughput|response times?|load times?)\b/i;

const EXPERTISE_TRIGGER_RE =
  /\b(?:deep expertise|expertise|expert|mastery|highly proficient|specialist)\b\s+(?:in|of|with)\s+/gi;

// Stop scanning an expertise list at sentence punctuation, while preserving
// dots inside technology names such as "Node.js", "Next.js", and "ASP.NET".
const SENTENCE_STOP_RE = /[!?;\n]|:(?!:)|\.(?=\s|$|[),\]])/;

// Clause boundaries that end a list of technologies ("expertise in Go for
// building APIs", "expert in Python using FastAPI"). "with" is handled
// separately: "React with Node.js" continues the list, "React with a focus
// on accessibility" ends it.
const EXPERTISE_CLAUSE_END_RE =
  /\s+\b(?:for|to|across|using|building|developing|delivering|supporting|including|while|through|where|that|which|who|by|at|from|as|in|on)\b/i;

const EXPERTISE_WITH_RE = /\s+with\s+/i;
const LIST_SPLIT_RE = /\s*(?:,\s*(?:and\s+)?|\band\b|&)\s*/i;
const LEADING_ARTICLE_RE = /^(?:a|an|the)\s+/i;
const MAX_TECH_NAME_WORDS = 3;

// Compound terms whose internal "/" is part of the name, not a list separator.
const SLASH_COMPOUND_TERMS = [
  "ci/cd",
  "ui/ux",
  "ux/ui",
  "tcp/ip",
  "pl/sql",
  "i/o",
];

/** Same normalisation the classifier uses: "Node.js", "NodeJS" and "node js" are one name. */
function normalizeTechName(value: string): string {
  return value.toLowerCase().replace(/[.\-_\s]/g, "");
}

let knownTechnologies: Set<string> | null = null;

/** Every technology name the classifier knows, normalised. Built on first
 *  use, so a test that mocks cv-classifier can still import this module. */
function getKnownTechnologies(): Set<string> {
  knownTechnologies ??= new Set(
    Object.values(DOMAIN_TECH_MAP).flat().map(normalizeTechName)
  );
  return knownTechnologies;
}

/**
 * Known names that are also ordinary English words ("go", "swift",
 * "spring"). In free text they only count as a technology when written
 * capitalised, mirroring the classifier's TEXT_AMBIGUOUS_TECH.
 */
const AMBIGUOUS_TECH_WORDS = new Set([
  "c",
  "r",
  "go",
  "swift",
  "dart",
  "assembly",
  "spring",
  "vault",
]);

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
  const nonExpertTechnologies = new Set<string>();
  for (const item of [
    ...classification.techStack.languages,
    ...classification.techStack.frameworks,
    ...classification.techStack.tools,
  ]) {
    const key = item.name.toLowerCase();
    if (item.confidence === "high") {
      expertTechnologies.add(key);
    } else {
      nonExpertTechnologies.add(key);
    }
  }

  return {
    expertTechnologies,
    nonExpertTechnologies,
    hasSubstantialOwnershipEvidence: classification.repositoryAnalyses.some(
      hasSubstantialEvidence
    ),
    hasAnyPerformanceEvidence: classification.repositoryAnalyses.some(
      hasPerformanceEvidence
    ),
  };
}

/**
 * Normalised names an expertise item could be claiming, from its first word
 * up to its first three ("React Native apps" -> "react", "reactnative",
 * "reactnativeapps"), each with the words as written.
 */
function techNameCandidates(item: string): { raw: string; key: string }[] {
  const words = item.split(/\s+/);
  const candidates: { raw: string; key: string }[] = [];
  for (let n = 1; n <= Math.min(MAX_TECH_NAME_WORDS, words.length); n++) {
    const raw = words.slice(0, n).join(" ");
    candidates.push({ raw, key: normalizeTechName(raw) });
  }
  return candidates;
}

/** Whether `item` starts with a name in `names` (normalised keys). */
function namesTechIn(item: string, names: ReadonlySet<string>): boolean {
  return techNameCandidates(item).some(
    ({ raw, key }) =>
      names.has(key) && (!AMBIGUOUS_TECH_WORDS.has(key) || /^[A-Z]/.test(raw))
  );
}

function cleanExpertiseItem(part: string): string {
  return part
    .trim()
    .replace(/^[(["']+/, "")
    .replace(LEADING_ARTICLE_RE, "")
    .replace(/[.,!?;:)"'\]]+$/, "");
}

function collectSlashTerms(
  ...sets: ReadonlyArray<ReadonlySet<string>>
): string[] {
  const terms = new Set(SLASH_COMPOUND_TERMS);
  for (const set of sets) {
    for (const value of set) {
      if (value.includes("/")) terms.add(value.toLowerCase());
    }
  }
  return [...terms].sort((a, b) => b.length - a.length);
}

function buildProtectedSlashRegex(terms: readonly string[]): RegExp | null {
  if (terms.length === 0) return null;
  const pattern = terms.map(escapeRegExp).join("|");
  return new RegExp(`(?<![A-Za-z0-9])(?:${pattern})(?![A-Za-z0-9])`, "gi");
}

/**
 * Splits a list part on "/" separators ("React/Next.js", "TypeScript / Docker")
 * while keeping internal slashes of compound terms ("CI/CD", "UI/UX", "TCP/IP")
 * intact, including when adjacent to a separator ("TypeScript/CI/CD").
 */
function splitSlashItems(
  item: string,
  protectedSlashRe: RegExp | null
): string[] {
  if (!item.includes("/")) return [item];

  const protectedSpans: Array<[number, number]> = [];
  if (protectedSlashRe) {
    for (const match of item.matchAll(protectedSlashRe)) {
      const start = match.index ?? 0;
      protectedSpans.push([start, start + match[0].length]);
    }
  }

  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < item.length; i++) {
    if (item[i] !== "/") continue;
    const isProtected = protectedSpans.some(
      ([spanStart, spanEnd]) => i >= spanStart && i < spanEnd
    );
    if (isProtected) continue;
    parts.push(item.slice(start, i));
    start = i + 1;
  }
  parts.push(item.slice(start));
  return parts;
}

function splitExpertiseItems(
  segment: string,
  protectedSlashRe: RegExp | null
): string[] {
  return segment
    .split(LIST_SPLIT_RE)
    .flatMap((part) => splitSlashItems(part, protectedSlashRe))
    .map(cleanExpertiseItem)
    .filter(Boolean);
}

/**
 * The list of things an expertise phrase claims, from the text right after
 * "expert in". The list ends at sentence punctuation or a clause word
 * ("for", "using", ...). "with" continues it only when a technology follows.
 */
function extractExpertiseItems(
  tail: string,
  isTechnology: (item: string) => boolean,
  protectedSlashRe: RegExp | null
): string[] {
  const stop = tail.search(SENTENCE_STOP_RE);
  const sentence = stop === -1 ? tail : tail.slice(0, stop);

  const items: string[] = [];
  for (const [idx, segment] of sentence.split(EXPERTISE_WITH_RE).entries()) {
    const end = segment.search(EXPERTISE_CLAUSE_END_RE);
    const segmentItems = splitExpertiseItems(
      end === -1 ? segment : segment.slice(0, end),
      protectedSlashRe
    );
    if (idx > 0 && !(segmentItems[0] && isTechnology(segmentItems[0]))) break;
    items.push(...segmentItems);
    if (end !== -1) break;
  }
  // No cap on list length: truncating here let an unsupported technology
  // past the cap (e.g. the 7th item) escape validation entirely, while the
  // caller only checks later items that actually name a technology.
  return items;
}

/**
 * "Expert/expertise/mastery in <tech>" is only honest when every technology
 * it names is a high-confidence technology in the profile, not merely
 * present at all. That covers lists ("TypeScript, React, and Kubernetes",
 * "Rust and Go", "React/Next.js", "TypeScript / Docker", "React with Node.js"),
 * not just the first name.
 *
 * The first item is always checked, as before. Later items are checked only
 * when they name a technology: one the classifier knows (DOMAIN_TECH_MAP) or
 * one detected in this profile at lower confidence. Domain phrases
 * ("systems design", "REST APIs", "distributed systems") are left alone.
 */
function findUnsupportedExpertiseClaims(
  text: string,
  facts: QualitativeFacts
): string[] {
  const expert = new Set([...facts.expertTechnologies].map(normalizeTechName));
  const nonExpert = new Set(
    [...(facts.nonExpertTechnologies ?? [])].map(normalizeTechName)
  );
  const known = getKnownTechnologies();
  const isTechnology = (item: string) =>
    namesTechIn(item, known) ||
    namesTechIn(item, nonExpert) ||
    namesTechIn(item, expert);
  const protectedSlashRe = buildProtectedSlashRegex(
    collectSlashTerms(
      known,
      facts.expertTechnologies,
      facts.nonExpertTechnologies ?? new Set(),
      expert,
      nonExpert
    )
  );

  const found: string[] = [];
  for (const m of text.matchAll(EXPERTISE_TRIGGER_RE)) {
    const tail = text.slice((m.index ?? 0) + m[0].length);
    const items = extractExpertiseItems(tail, isTechnology, protectedSlashRe);

    for (const [idx, item] of items.entries()) {
      const isGrounded = techNameCandidates(item).some(({ key }) =>
        expert.has(key)
      );
      if (isGrounded) continue;
      if (idx === 0 || isTechnology(item)) {
        found.push(`${m[0]}${item}`);
      }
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
