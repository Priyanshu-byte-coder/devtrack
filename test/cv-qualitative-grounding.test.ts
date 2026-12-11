import { describe, expect, it } from "vitest";
import {
  buildQualitativeFacts,
  findUnsupportedQualitativeClaims,
  type QualitativeFacts,
} from "@/lib/cv/cv-qualitative-grounding";
import type {
  ContributionClassification,
  RepositoryAnalysis,
} from "@/types/cv-types";

const role = "Full Stack Developer";

function makeRepo(
  overrides: Partial<RepositoryAnalysis> = {}
): RepositoryAnalysis {
  return {
    name: "demo",
    nameWithOwner: "owner/demo",
    url: "https://github.com/owner/demo",
    description: null,
    detectedDomains: ["FullStack"],
    languages: ["TypeScript"],
    topics: [],
    complexity: "medium",
    prsMerged: 1,
    totalAdditions: 50,
    totalDeletions: 10,
    relevanceByRole: { [role]: 80 },
    ...overrides,
  };
}

function makeClassification(
  overrides: Partial<ContributionClassification> = {}
): ContributionClassification {
  return {
    techStack: { languages: [], frameworks: [], tools: [] },
    domains: [],
    primaryDomain: "FullStack",
    repositoryAnalyses: [makeRepo()],
    contributionScores: {
      totalPRsMerged: 1,
      totalCommits: 5,
      totalAdditions: 50,
      totalDeletions: 10,
      totalReposContributed: 1,
      totalIssues: 0,
      totalReviews: 0,
      avgPRSize: 30,
      topLanguages: [],
    },
    generatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const EMPTY_FACTS: QualitativeFacts = {
  expertTechnologies: new Set(),
  hasSubstantialOwnershipEvidence: false,
  hasAnyPerformanceEvidence: false,
};

/** True when `text` trips at least one unsupported-claim check. */
function isFlagged(
  text: string,
  facts: QualitativeFacts = EMPTY_FACTS,
  repo?: RepositoryAnalysis | null
): boolean {
  return findUnsupportedQualitativeClaims(text, facts, repo).length > 0;
}

describe("leadership / sole-ownership claims (never groundable)", () => {
  it.each([
    ["Led a cross-functional team of engineers to deliver the platform.", true],
    ["Managed a team of developers across three sprints.", true],
    ["Mentored a team of junior developers on best practices.", true],
    ["Single-handedly built the entire platform.", true],
    // Legitimate: collaboration/primary-contributor language, not people-management.
    ["Collaborated with the team to ship the feature.", false],
    ["Led the development of the authentication module.", false],
    ["Led the migration effort from REST to GraphQL.", false],
    // Maintainer-reported false positives (#4624): ordinary product nouns,
    // not "direct reports" / "team members".
    ["Managed PDF reports generation.", false],
    ["Led the effort to add member invitations.", false],
  ])("%s -> flagged=%s", (text, expected) => {
    expect(isFlagged(text)).toBe(expected);
  });
});

describe("deployment / production claims (never groundable)", () => {
  it.each([
    ["Deployed the application to production.", true],
    ["Shipped the service to production ahead of schedule.", true],
    ["Built a production-ready payment pipeline.", true],
    ["Shipped five new features this quarter.", false],
    // Maintainer-reported false positive (#4624): mentions "production"
    // without claiming anything was deployed/shipped/released *to* it.
    ["Released a fix so production builds no longer crash.", false],
  ])("%s -> flagged=%s", (text, expected) => {
    expect(isFlagged(text)).toBe(expected);
  });
});

describe("architectural ownership (evidence-gated per repository)", () => {
  const CLAIM = "Architected the scalable microservices architecture.";
  const thin = makeRepo({ prsMerged: 1, totalAdditions: 20 });
  const substantial = makeRepo({ prsMerged: 4, totalAdditions: 500 });
  const withHighlights = makeRepo({
    prsMerged: 1,
    totalAdditions: 20,
    contributionHighlights: ["Redesigned the core data model"],
  });

  it.each([
    ["thin repo evidence", thin, true],
    ["substantial repo evidence", substantial, false],
    ["contribution highlights count as evidence too", withHighlights, false],
  ] as const)("%s -> flagged=%s", (_label, repo, expected) => {
    expect(isFlagged(CLAIM, EMPTY_FACTS, repo)).toBe(expected);
  });

  it("falls back to profile-wide ownership evidence when no repo is named", () => {
    const withEvidence: QualitativeFacts = {
      ...EMPTY_FACTS,
      hasSubstantialOwnershipEvidence: true,
    };
    expect(isFlagged(CLAIM, withEvidence)).toBe(false);
    expect(isFlagged(CLAIM, EMPTY_FACTS)).toBe(true);
  });
});

describe("performance optimization claims (evidence-gated)", () => {
  it("flags when nothing in the repo mentions performance", () => {
    const repo = makeRepo({ description: "A todo list app" });
    expect(
      isFlagged("Optimized application performance.", EMPTY_FACTS, repo)
    ).toBe(true);
  });

  it("allows it when the repo's own data mentions performance work", () => {
    const repo = makeRepo({
      contributionHighlights: ["perf: reduce query latency in search"],
    });
    expect(
      isFlagged("Optimized application performance.", EMPTY_FACTS, repo)
    ).toBe(false);
  });
});

describe("expertise claims (evidence-gated on technology confidence)", () => {
  const withRustExpert: QualitativeFacts = {
    ...EMPTY_FACTS,
    expertTechnologies: new Set(["rust"]),
  };

  it.each([
    ["Demonstrated deep expertise in Kubernetes.", EMPTY_FACTS, true],
    ["Demonstrated deep expertise in Rust.", withRustExpert, false],
    // Matches on the first word of a multi-word claim.
    ["Expert in Rust programming and systems design.", withRustExpert, false],
    // Present in the profile is not the same bar as high-confidence/expert.
    ["Specialist in Rust.", EMPTY_FACTS, true],
  ] as const)("%s -> flagged=%s", (text, facts, expected) => {
    expect(isFlagged(text, facts)).toBe(expected);
  });
});

describe("valid claims and data coverage", () => {
  it("leaves ordinary, well-grounded prose untouched", () => {
    expect(
      isFlagged(
        "Developed and maintained the checkout API, implementing new payment flows."
      )
    ).toBe(false);
  });

  it("reports every real violation in mixed valid+invalid text", () => {
    const result = findUnsupportedQualitativeClaims(
      "Developed the checkout API and led a team of engineers.",
      EMPTY_FACTS
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatch(/led a .*engineers/i);
  });

  it("buildQualitativeFacts: no evidence for empty data, only high-confidence tech counts as expert", () => {
    const facts = buildQualitativeFacts(
      makeClassification({
        repositoryAnalyses: [],
        techStack: {
          languages: [
            {
              name: "Go",
              confidence: "high",
              source: "language",
              occurrences: 10,
            },
            {
              name: "Lua",
              confidence: "low",
              source: "pr_content",
              occurrences: 1,
            },
          ],
          frameworks: [],
          tools: [],
        },
      })
    );
    expect(facts.hasSubstantialOwnershipEvidence).toBe(false);
    expect(facts.hasAnyPerformanceEvidence).toBe(false);
    expect(facts.expertTechnologies.has("go")).toBe(true);
    expect(facts.expertTechnologies.has("lua")).toBe(false);
  });
});
