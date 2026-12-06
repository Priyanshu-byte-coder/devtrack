/**
 * jd-verifier.ts
 *
 * Deterministic Faithfulness & Anti-Hallucination Gate for JD-Matched Career
 * Intelligence.
 *
 * Audits every LLM-generated resume bullet, gap quest, and application pitch
 * against the verified GitHub ContributionClassification and DeterministicJobMatch:
 *  - Rejects bullets citing non-existent repositories or claiming proof of a "gap"
 *  - Strips invented technologies not present in the user's real GitHub footprint
 *  - Blocks ungrounded numbers and off-platform performance claims (e.g. "99.9%
 *    uptime", "50,000 users", "reduced latency by 63%")
 *  - Strips HTML, raw URLs, and prompt-injection artifacts
 *  - Produces transparent GroundingAudit telemetry + clean deterministic fallbacks
 */

import type {
  ContributionClassification,
  RepositoryAnalysis,
} from "@/types/cv-types";
import type {
  DeterministicJobMatch,
  GapClosureQuest,
  GapQuestEffort,
  GroundingAudit,
  RequirementMatch,
  VerifiedTailoredBullet,
} from "@/types/cv-job-match";
import { domainLabel } from "@/lib/cv/domain-labels";

/* ------------------------------------------------------------------ */
/*  Raw LLM Candidate Shapes                                           */
/* ------------------------------------------------------------------ */

export interface RawTailoredBullet {
  text?: unknown;
  repository?: unknown;
  requirementIds?: unknown;
  technologies?: unknown;
  confidence?: unknown;
}

export interface RawGapQuest {
  requirementId?: unknown;
  title?: unknown;
  action?: unknown;
  suggestedRepo?: unknown;
  effort?: unknown;
}

export interface RawTailoredOutput {
  tailoredBullets?: unknown;
  gapQuests?: unknown;
  applicationPitch?: unknown;
}

export interface VerifiedSynthesisBundle {
  tailoredBullets: VerifiedTailoredBullet[];
  gapQuests: GapClosureQuest[];
  applicationPitch: string;
  verification: GroundingAudit;
}

/* ------------------------------------------------------------------ */
/*  Sanitization & Security Helpers                                    */
/* ------------------------------------------------------------------ */

const VALID_EFFORTS = new Set<GapQuestEffort>([
  "quick-pr",
  "weekend-build",
  "multi-day",
]);

const URL_PATTERN = /https?:\/\/\S+|www\.\S+/gi;
const HTML_TAG_PATTERN = /<[^>]*>/g;
const PROMPT_INJECTION_RESIDUE =
  /\b(ignore\s+(?:all\s+)?(?:previous|prior)\s+instructions|system\s+prompt|as\s+an\s+ai\s+language\s+model|developer\s+mode|jailbreak)\b/i;

/**
 * Off-platform impact metrics that GitHub's contribution graph never provides.
 * Pairing any number with these terms in generated copy is always fabricated.
 */
const OFF_PLATFORM_METRIC_PATTERN =
  /(?:\b\d[\d,.]*(?:\s*[kKmMbB+%x×])?\s*(?:million|thousand|billion)?\s+(?:active\s+)?(?:users|customers|clients|subscribers|downloads|requests|req\/s|rps|qps|ms|milliseconds|seconds|hours|days|weeks|months|years|uptime|revenue|arr|mrr|dau|mau|latency|throughput|faster|slower|speedup|reduction|improvement|increase|decrease|savings|conversion|engagement|teams|engineers|developers|microservices|endpoints|servers|nodes)\b|\b(?:reduced|improved|increased|cut|boosted|lowered|saved|accelerated|sped\s+up|achieved)\s+[a-z\s]{0,30}?\bby\s+\d[\d,.]*\s*(?:%|x|×|ms|s)\b|\b\d+(?:\.\d+)?%\s*(?:uptime|availability|sla|faster|slower|reduction|latency|accuracy|precision|recall|f1|coverage)\b|\b\d+(?:\.\d+)?[x×]\s+(?:faster|slower|speedup|throughput|improvement|increase)\b)/i;

/**
 * Benign tech identifiers containing digits that should NOT be mistaken for
 * fabricated numeric claims (e.g., OAuth2, ES6, Web3, HTTP/2, S3, K8s, React 18).
 */
const TECH_VERSION_TOKEN =
  /\b(?:oauth\s*2(?:\.0)?|es\s*(?:5|6|20\d\d)|web\s*3|http\/?\s*[123](?:\.\d)?|html\s*5|css\s*3|ec\s*2|s3|k8s|i18n|l10n|a11y|ipv[46]|utf-?8|sha-?(?:1|256|512)|aes-?(?:128|256)|base64|x86|arm64|gpt-?\d(?:\.\d)?|llama-?\d(?:\.\d)?|claude\s*\d(?:\.\d)?|gemini\s*\d(?:\.\d)?|python\s*3(?:\.\d+)?|node(?:\.js)?\s*\d{1,2}|next(?:\.js)?\s*\d{1,2}|react\s*\d{1,2}|vue\s*[23]|v\d+(?:\.\d+)?|0-to-1|1-on-1|24\/7)\b/gi;

export function sanitizeProse(raw: string, maxLength: number): string {
  return raw
    .replace(HTML_TAG_PATTERN, "")
    .replace(URL_PATTERN, "")
    .replace(/\s+/g, " ")
    .replace(/^["“]|["”]$/g, "")
    .trim()
    .slice(0, maxLength);
}

/* ------------------------------------------------------------------ */
/*  Verified Fact Universes                                            */
/* ------------------------------------------------------------------ */

function buildKnownTechMap(
  classification: ContributionClassification
): Map<string, string> {
  const map = new Map<string, string>();
  const add = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (!map.has(key)) map.set(key, trimmed);
  };

  for (const item of classification.techStack.languages) add(item.name);
  for (const item of classification.techStack.frameworks) add(item.name);
  for (const item of classification.techStack.tools) add(item.name);
  for (const repo of classification.repositoryAnalyses) {
    for (const lang of repo.languages) add(lang);
    for (const topic of repo.topics) add(topic);
  }
  return map;
}

function buildRepoLookup(
  classification: ContributionClassification
): Map<string, RepositoryAnalysis> {
  const map = new Map<string, RepositoryAnalysis>();
  for (const repo of classification.repositoryAnalyses) {
    map.set(repo.name.toLowerCase(), repo);
    map.set(repo.nameWithOwner.toLowerCase(), repo);
  }
  return map;
}

/**
 * Builds the exact set of integer values supported by the user's real GitHub
 * contribution data and deterministic match summary.
 */
export function buildVerifiedNumberSet(
  classification: ContributionClassification,
  match: DeterministicJobMatch
): Set<number> {
  const nums = new Set<number>();
  const add = (n: number) => {
    if (Number.isFinite(n) && n >= 0) {
      nums.add(Math.round(n));
    }
  };

  const scores = classification.contributionScores;
  add(scores.totalPRsMerged);
  add(scores.totalCommits);
  add(scores.totalAdditions);
  add(scores.totalDeletions);
  add(scores.totalAdditions + scores.totalDeletions);
  add(scores.totalReposContributed);
  add(scores.totalIssues);
  add(scores.totalReviews);
  add(scores.avgPRSize);
  add(classification.repositoryAnalyses.length);

  for (const repo of classification.repositoryAnalyses) {
    add(repo.prsMerged);
    add(repo.totalAdditions);
    add(repo.totalDeletions);
    add(repo.totalAdditions + repo.totalDeletions);
    add(repo.languages.length);
  }

  for (const domain of classification.domains) {
    add(domain.score);
  }

  for (const list of [
    classification.techStack.languages,
    classification.techStack.frameworks,
    classification.techStack.tools,
  ]) {
    for (const item of list) {
      add(item.occurrences);
    }
  }

  add(match.summary.fitScore);
  add(match.summary.provenCount);
  add(match.summary.partialCount);
  add(match.summary.gapCount);
  add(match.summary.mustHaveProven);
  add(match.summary.mustHaveTotal);
  add(match.requirementMatches.length);
  add(match.rankedRepos.length);

  for (const rm of match.requirementMatches) {
    add(rm.evidenceRepos.length);
    add(rm.confidence);
  }

  return nums;
}

/**
 * Inspects a prose snippet and returns any numbers/claims not grounded in the
 * verified GitHub data.
 */
export function findUngroundedNumbers(
  text: string,
  verifiedNumbers: Set<number>,
  repoNames: Iterable<string> = []
): string[] {
  const violations: string[] = [];

  if (OFF_PLATFORM_METRIC_PATTERN.test(text)) {
    const match = text.match(OFF_PLATFORM_METRIC_PATTERN);
    violations.push(match?.[0] ?? "off-platform metric");
  }

  // Strip known benign tech version tokens and repo names containing digits
  // (e.g. "app-v2" or "gpt4-demo") before checking standalone numbers.
  let scrubbed = text.replace(TECH_VERSION_TOKEN, " ");
  for (const name of repoNames) {
    if (/\d/.test(name)) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      scrubbed = scrubbed.replace(new RegExp(escaped, "gi"), " ");
    }
  }

  // Find numeric tokens like "42", "1,200", "85%", "3.5x", "10k"
  const tokenRegex = /\b(\d[\d,]*(?:\.\d+)?)\s*(%|x|×|[kKmMbB]\b)?/g;
  for (const match of scrubbed.matchAll(tokenRegex)) {
    const rawToken = match[0].trim();
    const numericPart = match[1].replace(/,/g, "");
    const suffix = (match[2] ?? "").toLowerCase();

    let value = Number(numericPart);
    if (!Number.isFinite(value)) continue;

    if (suffix === "k") value *= 1_000;
    else if (suffix === "m") value *= 1_000_000;
    else if (suffix === "b") value *= 1_000_000_000;

    // Multipliers like "3x" or "10x" are never GitHub stats.
    if (suffix === "x" || suffix === "×") {
      violations.push(rawToken);
      continue;
    }

    const rounded = Math.round(value);
    if (!verifiedNumbers.has(rounded)) {
      violations.push(rawToken);
    }
  }

  return Array.from(new Set(violations));
}

/* ------------------------------------------------------------------ */
/*  Deterministic Fallbacks (Always Verifiable)                        */
/* ------------------------------------------------------------------ */

function requirementIdsForRepo(
  repo: RepositoryAnalysis,
  match: DeterministicJobMatch
): string[] {
  const key = repo.nameWithOwner.toLowerCase();
  const ids = match.requirementMatches
    .filter(
      (rm) =>
        (rm.status === "proven" || rm.status === "partial") &&
        rm.evidenceRepos.some((ref) => ref.nameWithOwner.toLowerCase() === key)
    )
    .map((rm) => rm.requirement.id);
  return ids.slice(0, 4);
}

export function buildFallbackTailoredBullets(
  classification: ContributionClassification,
  match: DeterministicJobMatch
): VerifiedTailoredBullet[] {
  const repoLookup = buildRepoLookup(classification);
  const bullets: VerifiedTailoredBullet[] = [];

  const candidates =
    match.rankedRepos.length > 0
      ? match.rankedRepos
      : classification.repositoryAnalyses.slice(0, 4).map((r) => ({
          name: r.name,
          nameWithOwner: r.nameWithOwner,
          url: r.url,
          description: r.description,
          relevanceScore: 0,
          matchedRequirementIds: [],
          languages: r.languages,
          prsMerged: r.prsMerged,
          totalAdditions: r.totalAdditions,
          complexity: r.complexity,
        }));

  for (const ranked of candidates.slice(0, 4)) {
    const repo = repoLookup.get(ranked.nameWithOwner.toLowerCase());
    if (!repo) continue;

    const langs = repo.languages.slice(0, 3);
    const langClause = langs.length > 0 ? ` using ${langs.join(", ")}` : "";
    const reqIds =
      ranked.matchedRequirementIds.length > 0
        ? ranked.matchedRequirementIds
        : requirementIdsForRepo(repo, match);
    const reqLabels = match.requirementMatches
      .filter((rm) => reqIds.includes(rm.requirement.id))
      .map((rm) => rm.requirement.label)
      .slice(0, 2);

    let text: string;
    if (repo.prsMerged > 0 && repo.totalAdditions > 0) {
      text = `Engineered contributions to ${repo.name}${langClause}, shipping ${repo.prsMerged} merged pull request${repo.prsMerged === 1 ? "" : "s"} and ${repo.totalAdditions.toLocaleString("en-US")} added lines${reqLabels.length > 0 ? ` aligned with ${reqLabels.join(" and ")}` : ""}.`;
    } else if (repo.prsMerged > 0) {
      text = `Shipped ${repo.prsMerged} merged pull request${repo.prsMerged === 1 ? "" : "s"} in ${repo.name}${langClause}${reqLabels.length > 0 ? `, demonstrating ${reqLabels.join(" and ")}` : ""}.`;
    } else if (repo.totalAdditions > 0) {
      text = `Built and maintained ${repo.name}${langClause}, contributing ${repo.totalAdditions.toLocaleString("en-US")} added lines${reqLabels.length > 0 ? ` relevant to ${reqLabels.join(" and ")}` : ""}.`;
    } else {
      text = `Developed ${repo.name}${langClause}${repo.description ? ` — ${sanitizeProse(repo.description, 110)}` : ""}${reqLabels.length > 0 ? ` (${reqLabels.join(", ")})` : ""}.`;
    }

    bullets.push({
      text,
      repository: repo.name,
      repositoryUrl: repo.url,
      requirementIds: reqIds,
      technologies: langs,
      confidence: ranked.matchedRequirementIds.length > 0 ? 92 : 80,
    });
  }

  return bullets;
}

export function buildFallbackGapQuests(
  classification: ContributionClassification,
  match: DeterministicJobMatch
): GapClosureQuest[] {
  const topRepo =
    match.rankedRepos[0]?.name ??
    classification.repositoryAnalyses[0]?.name ??
    null;

  const targetMatches = match.requirementMatches
    .filter((rm) => rm.status === "gap" || rm.status === "partial")
    .sort((a, b) => {
      if (a.requirement.priority !== b.requirement.priority) {
        return a.requirement.priority === "must" ? -1 : 1;
      }
      if (a.status !== b.status) return a.status === "gap" ? -1 : 1;
      return 0;
    })
    .slice(0, 3);

  return targetMatches.map((rm): GapClosureQuest => {
    const label = rm.requirement.label;
    const isPartial = rm.status === "partial";
    const suggestedRepo = rm.evidenceRepos[0]?.name ?? topRepo;

    const action = suggestedRepo
      ? isPartial
        ? `Open a focused PR in ${suggestedRepo} that explicitly exercises ${label}, adds tests, and documents the implementation in the README.`
        : `Ship a small, testable ${label} module or integration inside ${suggestedRepo} (or a focused public companion repo) so recruiters can inspect working code.`
      : `Build a small, public repository focused on ${label} with clean tests and a README explaining the design tradeoffs.`;

    return {
      requirementId: rm.requirement.id,
      requirementLabel: label,
      title: isPartial
        ? `Turn partial ${label} signal into direct proof`
        : `Add verifiable ${label} proof to your GitHub`,
      action,
      suggestedRepo,
      effort: isPartial ? "quick-pr" : "weekend-build",
    };
  });
}

export function buildFallbackApplicationPitch(
  classification: ContributionClassification,
  match: DeterministicJobMatch
): string {
  const role = match.jobSpec.roleTitle;
  const provenLabels = match.requirementMatches
    .filter((rm) => rm.status === "proven")
    .map((rm) => rm.requirement.label)
    .slice(0, 3);
  const topRepos = match.rankedRepos
    .filter((r) => r.matchedRequirementIds.length > 0)
    .slice(0, 2)
    .map((r) => r.name);
  const { totalPRsMerged, totalReposContributed } =
    classification.contributionScores;

  const opening =
    provenLabels.length > 0
      ? `Applying for the ${role} role with direct GitHub evidence in ${provenLabels.join(", ")} across ${domainLabel(classification.primaryDomain)} engineering.`
      : `Applying for the ${role} role with hands-on ${domainLabel(classification.primaryDomain)} engineering work across ${totalReposContributed} repositories.`;

  const middle =
    topRepos.length > 0
      ? `Key repositories matching this posting include ${topRepos.join(" and ")}${totalPRsMerged > 0 ? `, backed by ${totalPRsMerged} merged pull requests across ${totalReposContributed} repositories` : ""}.`
      : `My scanned GitHub footprint spans ${totalReposContributed} repositories${totalPRsMerged > 0 ? ` and ${totalPRsMerged} merged pull requests` : ""}.`;

  const gapLabels = match.requirementMatches
    .filter((rm) => rm.status === "gap")
    .map((rm) => rm.requirement.label)
    .slice(0, 2);

  const closing =
    gapLabels.length > 0
      ? `Ready to ramp quickly on ${gapLabels.join(" and ")} while contributing production code from day one.`
      : `Every listed strength maps directly to public code and merged work you can review on GitHub.`;

  return `${opening} ${middle} ${closing}`;
}

/* ------------------------------------------------------------------ */
/*  Main Deterministic Verifier                                        */
/* ------------------------------------------------------------------ */

/**
 * Verifies LLM-generated tailored bullets, gap quests, and pitch against real
 * GitHub data. Never lets fabricated numbers, non-existent repos, invented
 * skills, or prompt-injection payloads reach the UI.
 */
export function verifyTailoredOutput(
  raw: RawTailoredOutput | null,
  classification: ContributionClassification,
  match: DeterministicJobMatch,
  initialFallbackReason?: string
): VerifiedSynthesisBundle {
  if (!raw || typeof raw !== "object") {
    const fallbackBullets = buildFallbackTailoredBullets(classification, match);
    return {
      tailoredBullets: fallbackBullets,
      gapQuests: buildFallbackGapQuests(classification, match),
      applicationPitch: buildFallbackApplicationPitch(classification, match),
      verification: {
        source: "fallback",
        verified: true,
        checkedBullets: fallbackBullets.length,
        keptBullets: fallbackBullets.length,
        rejectedBullets: 0,
        ungroundedNumbersBlocked: 0,
        inventedTechStripped: 0,
        fallbackReason: initialFallbackReason ?? "deterministic_template",
      },
    };
  }

  const knownTech = buildKnownTechMap(classification);
  const repoLookup = buildRepoLookup(classification);
  const verifiedNumbers = buildVerifiedNumberSet(classification, match);
  const repoNames = classification.repositoryAnalyses.flatMap((r) => [
    r.name,
    r.nameWithOwner,
  ]);

  const reqById = new Map<string, RequirementMatch>();
  for (const rm of match.requirementMatches) {
    reqById.set(rm.requirement.id, rm);
  }

  let checkedBullets = 0;
  let rejectedBullets = 0;
  let ungroundedNumbersBlocked = 0;
  let inventedTechStripped = 0;

  /* ── 1. Verify tailored bullets ─────────────────────────────────── */
  const rawBullets = Array.isArray(raw.tailoredBullets)
    ? (raw.tailoredBullets as RawTailoredBullet[])
    : [];
  const verifiedBullets: VerifiedTailoredBullet[] = [];
  const seenBulletText = new Set<string>();

  for (const candidate of rawBullets.slice(0, 6)) {
    checkedBullets += 1;
    if (!candidate || typeof candidate !== "object") {
      rejectedBullets += 1;
      continue;
    }

    const text =
      typeof candidate.text === "string"
        ? sanitizeProse(candidate.text, 280)
        : "";
    if (text.length < 20 || PROMPT_INJECTION_RESIDUE.test(text)) {
      rejectedBullets += 1;
      continue;
    }

    const dedupeKey = text.toLowerCase();
    if (seenBulletText.has(dedupeKey)) {
      rejectedBullets += 1;
      continue;
    }

    // Repository MUST exist in the user's real classification
    const repoKey =
      typeof candidate.repository === "string"
        ? candidate.repository.trim().toLowerCase()
        : "";
    const matchedRepo = repoLookup.get(repoKey);
    if (!matchedRepo) {
      rejectedBullets += 1;
      continue;
    }

    // Numeric grounding check
    const badNumbers = findUngroundedNumbers(text, verifiedNumbers, repoNames);
    if (badNumbers.length > 0) {
      ungroundedNumbersBlocked += badNumbers.length;
      rejectedBullets += 1;
      continue;
    }

    // Requirement IDs: must exist and must NOT be a "gap"
    const rawReqIds = Array.isArray(candidate.requirementIds)
      ? candidate.requirementIds.filter(
          (id): id is string => typeof id === "string"
        )
      : [];
    let validReqIds = Array.from(
      new Set(
        rawReqIds.filter((id) => {
          const rm = reqById.get(id);
          return rm !== undefined && rm.status !== "gap";
        })
      )
    );
    if (validReqIds.length === 0) {
      validReqIds = requirementIdsForRepo(matchedRepo, match);
    }

    // Tech tags: strictly filter against verified known tech
    const rawTech = Array.isArray(candidate.technologies)
      ? candidate.technologies.filter((t): t is string => typeof t === "string")
      : [];
    const verifiedTech: string[] = [];
    for (const t of rawTech) {
      const canonical = knownTech.get(t.trim().toLowerCase());
      if (canonical) {
        if (!verifiedTech.includes(canonical)) verifiedTech.push(canonical);
      } else if (t.trim()) {
        inventedTechStripped += 1;
      }
    }
    if (verifiedTech.length === 0) {
      verifiedTech.push(...matchedRepo.languages.slice(0, 3));
    }

    const confidence =
      typeof candidate.confidence === "number" &&
      Number.isFinite(candidate.confidence)
        ? Math.max(50, Math.min(99, Math.round(candidate.confidence)))
        : 88;

    seenBulletText.add(dedupeKey);
    verifiedBullets.push({
      text,
      repository: matchedRepo.name,
      repositoryUrl: matchedRepo.url,
      requirementIds: validReqIds,
      technologies: verifiedTech.slice(0, 5),
      confidence,
    });
  }

  /* ── 2. Verify gap-closure quests ───────────────────────────────── */
  const rawQuests = Array.isArray(raw.gapQuests)
    ? (raw.gapQuests as RawGapQuest[])
    : [];
  const verifiedQuests: GapClosureQuest[] = [];
  const seenQuestReqIds = new Set<string>();

  for (const candidate of rawQuests.slice(0, 4)) {
    if (!candidate || typeof candidate !== "object") continue;
    const reqId =
      typeof candidate.requirementId === "string"
        ? candidate.requirementId.trim()
        : "";
    const rm = reqById.get(reqId);
    if (!rm || rm.status === "proven" || seenQuestReqIds.has(reqId)) continue;

    const title =
      typeof candidate.title === "string"
        ? sanitizeProse(candidate.title, 100)
        : "";
    const action =
      typeof candidate.action === "string"
        ? sanitizeProse(candidate.action, 260)
        : "";
    if (
      title.length < 6 ||
      action.length < 15 ||
      PROMPT_INJECTION_RESIDUE.test(title) ||
      PROMPT_INJECTION_RESIDUE.test(action)
    ) {
      continue;
    }

    const questBadNums = findUngroundedNumbers(
      `${title} ${action}`,
      verifiedNumbers,
      repoNames
    );
    if (questBadNums.length > 0) {
      ungroundedNumbersBlocked += questBadNums.length;
      continue;
    }

    const suggestedRepoKey =
      typeof candidate.suggestedRepo === "string"
        ? candidate.suggestedRepo.trim().toLowerCase()
        : "";
    const matchedSuggestedRepo = suggestedRepoKey
      ? (repoLookup.get(suggestedRepoKey)?.name ?? null)
      : null;

    const effort: GapQuestEffort =
      typeof candidate.effort === "string" &&
      VALID_EFFORTS.has(candidate.effort as GapQuestEffort)
        ? (candidate.effort as GapQuestEffort)
        : rm.status === "partial"
          ? "quick-pr"
          : "weekend-build";

    seenQuestReqIds.add(reqId);
    verifiedQuests.push({
      requirementId: reqId,
      requirementLabel: rm.requirement.label,
      title,
      action,
      suggestedRepo: matchedSuggestedRepo,
      effort,
    });
  }

  /* ── 3. Verify application pitch ────────────────────────────────── */
  let verifiedPitch: string | null = null;
  if (typeof raw.applicationPitch === "string") {
    const cleaned = sanitizeProse(raw.applicationPitch, 600);
    if (cleaned.length >= 40 && !PROMPT_INJECTION_RESIDUE.test(cleaned)) {
      const pitchBadNums = findUngroundedNumbers(
        cleaned,
        verifiedNumbers,
        repoNames
      );
      if (pitchBadNums.length === 0) {
        verifiedPitch = cleaned;
      } else {
        ungroundedNumbersBlocked += pitchBadNums.length;
      }
    }
  }

  /* ── 4. Assemble final verified bundle with graceful fallback ───── */
  const hasGaps = match.requirementMatches.some((rm) => rm.status !== "proven");
  const aiBulletsUsable = verifiedBullets.length > 0;
  const fallbackUsed = !aiBulletsUsable && !verifiedPitch;

  const finalBullets = aiBulletsUsable
    ? verifiedBullets
    : buildFallbackTailoredBullets(classification, match);
  const finalQuests = hasGaps
    ? verifiedQuests.length > 0
      ? verifiedQuests
      : buildFallbackGapQuests(classification, match)
    : [];
  const finalPitch =
    verifiedPitch ?? buildFallbackApplicationPitch(classification, match);

  return {
    tailoredBullets: finalBullets,
    gapQuests: finalQuests,
    applicationPitch: finalPitch,
    verification: {
      source: fallbackUsed ? "fallback" : "ai",
      verified: true,
      checkedBullets: checkedBullets || finalBullets.length,
      keptBullets: verifiedBullets.length,
      rejectedBullets,
      ungroundedNumbersBlocked,
      inventedTechStripped,
      ...(fallbackUsed
        ? {
            fallbackReason:
              rejectedBullets > 0
                ? "ai_output_failed_verification"
                : "empty_ai_response",
          }
        : {}),
    },
  };
}
