/**
 * jd-matcher.ts
 *
 * Pure deterministic GitHub evidence matcher.
 *
 * Takes an ExtractedJobSpec and the user's verified ContributionClassification,
 * matches every hiring requirement strictly against real repository, language,
 * framework, tool, and domain signals, computes a transparent weighted Fit
 * Score (0-100), and re-ranks repositories specifically for the target JD.
 *
 * Zero network calls, zero LLM calls, zero hallucination possible.
 */

import type {
  ContributionClassification,
  EngineeringDomain,
  RepositoryAnalysis,
  TechItem,
} from "@/types/cv-types";
import type {
  DeterministicJobMatch,
  ExtractedJobSpec,
  FitBand,
  JobMatchSummary,
  JobRequirement,
  MatchStatus,
  RankedRepositoryMatch,
  RepoEvidenceRef,
  RequirementMatch,
} from "@/types/cv-job-match";
import { containsWholeToken } from "@/lib/cv/jd-extractor";

/* ------------------------------------------------------------------ */
/*  Canonical Equivalence & Domain Mapping                             */
/* ------------------------------------------------------------------ */

/**
 * Technologies that directly prove a requirement (normalized lowercase).
 * E.g. Next.js proves React usage; Supabase proves PostgreSQL/SQL usage.
 */
const DIRECT_EQUIVALENTS: Record<string, string[]> = {
  typescript: ["typescript", "tsx"],
  javascript: [
    "javascript",
    "jsx",
    "node.js",
    "react",
    "next.js",
    "vue",
    "svelte",
  ],
  python: [
    "python",
    "fastapi",
    "django",
    "pytorch",
    "tensorflow",
    "pandas",
    "numpy",
  ],
  react: ["react", "next.js", "react native"],
  "next.js": ["next.js", "nextjs"],
  "node.js": ["node.js", "nodejs", "express", "nestjs"],
  "tailwind css": ["tailwind", "tailwindcss", "tailwind css"],
  sql: [
    "sql",
    "postgresql",
    "postgres",
    "supabase",
    "mysql",
    "sqlite",
    "prisma",
  ],
  postgresql: ["postgresql", "postgres", "supabase"],
  redis: ["redis", "upstash"],
  docker: ["docker", "dockerfile"],
  kubernetes: ["kubernetes", "k8s", "helm"],
  "cloud infrastructure": [
    "aws",
    "gcp",
    "azure",
    "terraform",
    "vercel",
    "cloudflare",
    "pulumi",
  ],
  "ci/cd pipelines": ["github actions", "ci/cd", "jenkins", "gitlab ci"],
  "llm apis": [
    "llm",
    "llms",
    "openai",
    "anthropic",
    "claude",
    "gemini",
    "groq",
    "langchain",
    "llamaindex",
    "rag",
    "ai-agent",
    "agent",
    "agents",
    "chatgpt",
    "generative-ai",
    "genai",
    "prompt",
    "ai-sdk",
    "mcp",
  ],
  "rag & retrieval": [
    "rag",
    "vector",
    "embeddings",
    "embedding",
    "pinecone",
    "qdrant",
    "weaviate",
    "chromadb",
    "pgvector",
    "semantic-search",
  ],
  "machine learning": [
    "pytorch",
    "tensorflow",
    "scikit-learn",
    "keras",
    "hugging face",
    "huggingface",
    "onnx",
    "mlflow",
    "opencv",
    "transformers",
    "nlp",
    "machine-learning",
    "deep-learning",
  ],
  "data science & analytics": [
    "pandas",
    "numpy",
    "jupyter",
    "matplotlib",
    "seaborn",
    "plotly",
    "dbt",
    "r",
  ],
  "security & authentication": [
    "oauth",
    "jwt",
    "openssl",
    "vault",
    "nextauth",
    "auth0",
    "security",
  ],
  "rest apis": [
    "express",
    "fastapi",
    "django",
    "spring",
    "nestjs",
    "rest",
    "openapi",
    "swagger",
  ],
  "automated testing": [
    "vitest",
    "jest",
    "playwright",
    "pytest",
    "cypress",
    "testing",
    "tdd",
  ],
};

/** Adjacent technologies/domains that justify a "partial" (transferable) signal. */
const ADJACENT_TECH: Record<string, string[]> = {
  typescript: ["javascript"],
  javascript: ["typescript"],
  react: ["vue", "svelte", "angular"],
  "next.js": ["react", "remix", "astro", "sveltekit"],
  "node.js": ["typescript", "javascript"],
  fastapi: ["python", "django", "flask"],
  django: ["python", "fastapi", "flask"],
  go: ["rust", "c++", "java"],
  rust: ["c++", "c", "go"],
  postgresql: ["sql", "mysql", "sqlite", "mongodb"],
  "llm apis": ["python", "pytorch", "tensorflow", "hugging face", "nlp"],
  "rag & retrieval": ["llm", "openai", "anthropic", "postgresql", "python"],
  "ai evals & reliability": [
    "vitest",
    "jest",
    "pytest",
    "playwright",
    "llm",
    "openai",
    "anthropic",
  ],
  "ci/cd pipelines": ["docker", "terraform", "aws", "gcp"],
  kubernetes: ["docker", "terraform", "aws", "gcp"],
};

const REQUIREMENT_DOMAINS: Record<string, EngineeringDomain[]> = {
  "frontend ui engineering": ["Frontend", "FullStack"],
  "backend engineering": ["Backend", "FullStack"],
  "rest apis": ["Backend", "FullStack"],
  "machine learning": ["AI_ML", "DataScience"],
  "llm apis": ["AI_ML"],
  "rag & retrieval": ["AI_ML", "DataScience"],
  "data science & analytics": ["DataScience", "AI_ML"],
  "cloud infrastructure": ["DevOps"],
  "ci/cd pipelines": ["DevOps"],
  "security & authentication": ["Security"],
  "react native": ["Mobile"],
  flutter: ["Mobile"],
  swift: ["Mobile"],
  kotlin: ["Mobile"],
};

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function allTechItems(classification: ContributionClassification): TechItem[] {
  return [
    ...classification.techStack.languages,
    ...classification.techStack.frameworks,
    ...classification.techStack.tools,
  ];
}

function repoSearchText(repo: RepositoryAnalysis): string {
  return [
    repo.name,
    repo.description ?? "",
    ...repo.languages,
    ...repo.topics,
  ].join(" ");
}

function repoMatchesToken(
  repo: RepositoryAnalysis,
  token: string
): string | null {
  if (repo.languages.some((l) => l.toLowerCase() === token.toLowerCase())) {
    const exact = repo.languages.find(
      (l) => l.toLowerCase() === token.toLowerCase()
    )!;
    return `Language: ${exact}`;
  }
  if (repo.topics.some((t) => containsWholeToken(t, token))) {
    const exact = repo.topics.find((t) => containsWholeToken(t, token))!;
    return `Topic: #${exact}`;
  }
  if (repo.description && containsWholeToken(repo.description, token)) {
    return `Matched "${token}" in repo description`;
  }
  if (containsWholeToken(repo.name, token) && token.length >= 3) {
    return `Matched "${token}" in repository`;
  }
  return null;
}

function toRepoEvidence(
  repo: RepositoryAnalysis,
  reason: string
): RepoEvidenceRef {
  return {
    name: repo.name,
    nameWithOwner: repo.nameWithOwner,
    url: repo.url,
    reason,
    prsMerged: repo.prsMerged,
    totalAdditions: repo.totalAdditions,
  };
}

function repoStrengthScore(repo: RepositoryAnalysis): number {
  const complexityBonus =
    repo.complexity === "high" ? 30 : repo.complexity === "medium" ? 15 : 5;
  return (
    complexityBonus +
    Math.min(repo.prsMerged * 4, 40) +
    Math.min(Math.floor(repo.totalAdditions / 500), 30)
  );
}

/* ------------------------------------------------------------------ */
/*  Practice-Specific Grounded Matchers                                */
/* ------------------------------------------------------------------ */

function matchCollaborationPractice(
  req: JobRequirement,
  classification: ContributionClassification
): RequirementMatch {
  const { totalPRsMerged, totalReviews, totalReposContributed } =
    classification.contributionScores;
  const prRepos = [...classification.repositoryAnalyses]
    .filter((r) => r.prsMerged > 0)
    .sort((a, b) => b.prsMerged - a.prsMerged)
    .slice(0, 3);

  const evidenceRepos = prRepos.map((r) =>
    toRepoEvidence(r, `${r.prsMerged} merged PR${r.prsMerged === 1 ? "" : "s"}`)
  );

  if (totalPRsMerged >= 3 || totalReviews >= 2) {
    return {
      requirement: req,
      status: "proven",
      confidence: Math.min(95, 70 + totalPRsMerged * 2 + totalReviews * 3),
      explanation: `Verified ${totalPRsMerged} merged PR${totalPRsMerged === 1 ? "" : "s"} and ${totalReviews} code review${totalReviews === 1 ? "" : "s"} across ${totalReposContributed} repositories.`,
      evidenceRepos,
      matchedTech: [],
    };
  }

  if (totalPRsMerged >= 1 || totalReposContributed >= 2) {
    return {
      requirement: req,
      status: "partial",
      confidence: 50,
      explanation: `Early collaboration signal (${totalPRsMerged} merged PR${totalPRsMerged === 1 ? "" : "s"}, ${totalReviews} reviews across ${totalReposContributed} repos); more PRs and reviews will strengthen this.`,
      evidenceRepos,
      matchedTech: [],
    };
  }

  return {
    requirement: req,
    status: "gap",
    confidence: 0,
    explanation:
      "No merged pull requests or code reviews detected in your scanned GitHub history yet.",
    evidenceRepos: [],
    matchedTech: [],
  };
}

function matchGenericSoftwarePractice(
  req: JobRequirement,
  classification: ContributionClassification
): RequirementMatch {
  const { totalCommits, totalReposContributed } =
    classification.contributionScores;
  const topRepos = [...classification.repositoryAnalyses]
    .sort((a, b) => repoStrengthScore(b) - repoStrengthScore(a))
    .slice(0, 3);

  if (totalCommits >= 10 && topRepos.length > 0) {
    return {
      requirement: req,
      status: "proven",
      confidence: 80,
      explanation: `Verified ${totalCommits} commits across ${totalReposContributed} repositories.`,
      evidenceRepos: topRepos.map((r) =>
        toRepoEvidence(
          r,
          `${r.languages.slice(0, 2).join(", ") || "Active repo"}`
        )
      ),
      matchedTech: classification.contributionScores.topLanguages.slice(0, 3),
    };
  }

  return {
    requirement: req,
    status: topRepos.length > 0 ? "partial" : "gap",
    confidence: topRepos.length > 0 ? 45 : 0,
    explanation:
      topRepos.length > 0
        ? `Found ${totalCommits} commits across ${totalReposContributed} repositories.`
        : "No repositories found in your GitHub footprint.",
    evidenceRepos: topRepos.map((r) => toRepoEvidence(r, "Active repository")),
    matchedTech: [],
  };
}

/* ------------------------------------------------------------------ */
/*  Core Single-Requirement Matcher                                    */
/* ------------------------------------------------------------------ */

function matchSingleRequirement(
  req: JobRequirement,
  classification: ContributionClassification,
  techItems: TechItem[]
): RequirementMatch {
  const key = req.label.toLowerCase();

  // Special handling for GitHub-native engineering practices
  if (
    key.includes("code review") ||
    key.includes("collaboration") ||
    key.includes("existing codebase") ||
    key.includes("open source")
  ) {
    return matchCollaborationPractice(req, classification);
  }
  if (key === "software engineering & code contributions") {
    return matchGenericSoftwarePractice(req, classification);
  }

  const directTokens = Array.from(
    new Set([
      key,
      ...req.keywords.map((k) => k.toLowerCase()),
      ...(DIRECT_EQUIVALENTS[key] ?? []),
    ])
  ).filter((t) => t.length >= 2 || t === "c" || t === "r");

  // 1. Direct TechStack matches
  const directTechHits: TechItem[] = [];
  for (const item of techItems) {
    const itemLower = item.name.toLowerCase();
    if (
      directTokens.some(
        (tok) =>
          itemLower === tok ||
          (tok.length >= 3 && containsWholeToken(item.name, tok))
      )
    ) {
      directTechHits.push(item);
    }
  }

  // 2. Direct Repository evidence matches
  const directRepoEvidence: Array<{
    repo: RepositoryAnalysis;
    reason: string;
    score: number;
  }> = [];
  for (const repo of classification.repositoryAnalyses) {
    for (const tok of directTokens) {
      const reason = repoMatchesToken(repo, tok);
      if (reason) {
        directRepoEvidence.push({
          repo,
          reason,
          score: repoStrengthScore(repo),
        });
        break;
      }
    }
  }
  directRepoEvidence.sort((a, b) => b.score - a.score);

  const matchedTech = Array.from(
    new Set(directTechHits.map((t) => t.name))
  ).slice(0, 5);

  const hasStrongTech = directTechHits.some(
    (t) =>
      t.confidence === "high" || t.confidence === "medium" || t.occurrences >= 2
  );

  // Determine PROVEN
  if (
    directRepoEvidence.length > 0 &&
    (hasStrongTech || directRepoEvidence.length >= 1)
  ) {
    const topEvidence = directRepoEvidence
      .slice(0, 3)
      .map((e) => toRepoEvidence(e.repo, e.reason));
    const confidence = Math.min(
      98,
      68 +
        Math.min(directRepoEvidence.length * 10, 20) +
        (hasStrongTech ? 10 : 0)
    );
    const repoNames = topEvidence.map((r) => r.name).join(", ");
    return {
      requirement: req,
      status: "proven",
      confidence,
      explanation: `Proven in ${directRepoEvidence.length} repositor${directRepoEvidence.length === 1 ? "y" : "ies"} (${repoNames})${matchedTech.length > 0 ? ` via ${matchedTech.slice(0, 3).join(", ")}` : ""}.`,
      evidenceRepos: topEvidence,
      matchedTech,
    };
  }

  if (hasStrongTech) {
    const bestOccurrence = Math.max(
      ...directTechHits.map((t) => t.occurrences)
    );
    return {
      requirement: req,
      status: "proven",
      confidence: 76,
      explanation: `Detected ${matchedTech.slice(0, 3).join(", ")} across ${bestOccurrence} scanned repositor${bestOccurrence === 1 ? "y" : "ies"}.`,
      evidenceRepos: [],
      matchedTech,
    };
  }

  // 3. Domain-level or Adjacent-tech PARTIAL signal
  const targetDomains = REQUIREMENT_DOMAINS[key] ?? [];
  const matchingDomains = classification.domains.filter(
    (d) => targetDomains.includes(d.domain) && d.score >= 25
  );

  const adjacentTokens = ADJACENT_TECH[key] ?? [];
  const adjacentTechHits = techItems.filter((item) =>
    adjacentTokens.some((adj) => item.name.toLowerCase() === adj.toLowerCase())
  );

  const domainRepos = classification.repositoryAnalyses
    .filter((r) => r.detectedDomains.some((d) => targetDomains.includes(d)))
    .sort((a, b) => repoStrengthScore(b) - repoStrengthScore(a));

  const adjacentRepos = classification.repositoryAnalyses
    .filter((r) =>
      adjacentTokens.some((tok) => containsWholeToken(repoSearchText(r), tok))
    )
    .sort((a, b) => repoStrengthScore(b) - repoStrengthScore(a));

  // If this is a broad domain requirement (like "Frontend UI Engineering" or
  // "Backend Engineering") and the user has a strong domain score (>= 55) with
  // matching repos, promote it to PROVEN.
  if (
    req.category === "domain" &&
    matchingDomains.some((d) => d.score >= 55) &&
    domainRepos.length > 0
  ) {
    const bestDomain = matchingDomains[0];
    return {
      requirement: req,
      status: "proven",
      confidence: Math.min(92, 60 + Math.round(bestDomain.score * 0.35)),
      explanation: `Strong ${bestDomain.domain.replace("_", "/")} footprint (${bestDomain.score}% domain score) across ${domainRepos.length} repositories.`,
      evidenceRepos: domainRepos
        .slice(0, 3)
        .map((r) =>
          toRepoEvidence(
            r,
            `${bestDomain.domain.replace("_", "/")} repo (${r.languages.slice(0, 2).join(", ") || "active"})`
          )
        ),
      matchedTech: adjacentTechHits.map((t) => t.name).slice(0, 4),
    };
  }

  if (
    directTechHits.length > 0 ||
    matchingDomains.length > 0 ||
    adjacentTechHits.length > 0
  ) {
    const candidateRepos = (
      domainRepos.length > 0 ? domainRepos : adjacentRepos
    )
      .slice(0, 2)
      .map((r) =>
        toRepoEvidence(
          r,
          adjacentTechHits.length > 0
            ? `Adjacent stack (${adjacentTechHits
                .map((t) => t.name)
                .slice(0, 2)
                .join(", ")})`
            : `Related domain (${matchingDomains[0]?.domain.replace("_", "/") ?? "adjacent"})`
        )
      );

    const adjNames = Array.from(
      new Set([...matchedTech, ...adjacentTechHits.map((t) => t.name)])
    ).slice(0, 3);

    const explanation =
      adjNames.length > 0
        ? `Adjacent experience in ${adjNames.join(", ")}, but no direct ${req.label} proof found in your top repositories.`
        : `Related domain activity detected (${matchingDomains[0]?.score ?? 0}% score), but no explicit ${req.label} repository signal yet.`;

    return {
      requirement: req,
      status: "partial",
      confidence: 45,
      explanation,
      evidenceRepos: candidateRepos,
      matchedTech: adjNames,
    };
  }

  // 4. Honest GAP
  return {
    requirement: req,
    status: "gap",
    confidence: 0,
    explanation: `Not detected in your scanned repositories, languages, or PR history.`,
    evidenceRepos: [],
    matchedTech: [],
  };
}

/* ------------------------------------------------------------------ */
/*  Fit Score & Repository Re-Ranking                                  */
/* ------------------------------------------------------------------ */

function fitBandForScore(score: number): FitBand {
  if (score >= 75) return "strong";
  if (score >= 50) return "promising";
  if (score >= 25) return "stretch";
  return "early";
}

function statusPoints(status: MatchStatus): number {
  if (status === "proven") return 1;
  if (status === "partial") return 0.5;
  return 0;
}

function summarizeMatches(matches: RequirementMatch[]): JobMatchSummary {
  let weightedSum = 0;
  let totalWeight = 0;
  let provenCount = 0;
  let partialCount = 0;
  let gapCount = 0;
  let mustHaveProven = 0;
  let mustHaveTotal = 0;

  for (const m of matches) {
    const weight = m.requirement.priority === "must" ? 2 : 1;
    totalWeight += weight;
    weightedSum += weight * statusPoints(m.status);

    if (m.status === "proven") provenCount += 1;
    else if (m.status === "partial") partialCount += 1;
    else gapCount += 1;

    if (m.requirement.priority === "must") {
      mustHaveTotal += 1;
      if (m.status === "proven") mustHaveProven += 1;
    }
  }

  const fitScore =
    totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 100) : 0;

  return {
    fitScore,
    fitBand: fitBandForScore(fitScore),
    provenCount,
    partialCount,
    gapCount,
    mustHaveProven,
    mustHaveTotal,
  };
}

function rankRepositoriesForJob(
  classification: ContributionClassification,
  matches: RequirementMatch[]
): RankedRepositoryMatch[] {
  const repoToReqIds = new Map<string, Set<string>>();
  const repoWeight = new Map<string, number>();

  for (const m of matches) {
    const weight =
      (m.requirement.priority === "must" ? 25 : 12) *
      (m.status === "proven" ? 1 : 0.45);
    for (const ref of m.evidenceRepos) {
      const key = ref.nameWithOwner.toLowerCase();
      if (!repoToReqIds.has(key)) repoToReqIds.set(key, new Set());
      repoToReqIds.get(key)!.add(m.requirement.id);
      repoWeight.set(key, (repoWeight.get(key) ?? 0) + weight);
    }
  }

  return classification.repositoryAnalyses
    .map((repo): RankedRepositoryMatch => {
      const key = repo.nameWithOwner.toLowerCase();
      const matchedIds = Array.from(repoToReqIds.get(key) ?? []);
      const jdScore = repoWeight.get(key) ?? 0;
      const activityTieBreak = Math.min(
        20,
        Math.round(repoStrengthScore(repo) * 0.2)
      );
      const relevanceScore = Math.min(
        100,
        Math.round(
          jdScore +
            (matchedIds.length > 0 ? activityTieBreak : activityTieBreak * 0.25)
        )
      );

      return {
        name: repo.name,
        nameWithOwner: repo.nameWithOwner,
        url: repo.url,
        description: repo.description,
        relevanceScore,
        matchedRequirementIds: matchedIds,
        languages: repo.languages,
        prsMerged: repo.prsMerged,
        totalAdditions: repo.totalAdditions,
        complexity: repo.complexity,
      };
    })
    .sort((a, b) => {
      if (b.relevanceScore !== a.relevanceScore) {
        return b.relevanceScore - a.relevanceScore;
      }
      return b.prsMerged - a.prsMerged;
    })
    .slice(0, 6);
}

/* ------------------------------------------------------------------ */
/*  Public Entry Point                                                 */
/* ------------------------------------------------------------------ */

/**
 * Deterministically grades a GitHub ContributionClassification against an
 * ExtractedJobSpec with zero LLM involvement.
 */
export function matchJobSpecToFootprint(
  jobSpec: ExtractedJobSpec,
  classification: ContributionClassification
): DeterministicJobMatch {
  const techItems = allTechItems(classification);
  const requirementMatches = jobSpec.requirements.map((req) =>
    matchSingleRequirement(req, classification, techItems)
  );
  const summary = summarizeMatches(requirementMatches);
  const rankedRepos = rankRepositoriesForJob(
    classification,
    requirementMatches
  );

  return {
    jobSpec,
    summary,
    requirementMatches,
    rankedRepos,
    primaryDomain: classification.primaryDomain,
  };
}
