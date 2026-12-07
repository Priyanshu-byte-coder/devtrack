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

describe("findUnsupportedQualitativeClaims", () => {
  describe("leadership claims (never groundable — no team-structure data exists)", () => {
    it.each([
      "Led a cross-functional team of engineers to deliver the platform.",
      "Managed a team of developers across three sprints.",
      "Oversaw the engineering staff during the migration.",
      "Mentored a team of junior developers on best practices.",
      "Spearheaded the engineers working on the backend.",
    ])("flags: %s", (text) => {
      expect(findUnsupportedQualitativeClaims(text, EMPTY_FACTS)).not.toEqual(
        []
      );
    });

    it("flags sole/single-handed ownership claims", () => {
      expect(
        findUnsupportedQualitativeClaims(
          "Single-handedly built the entire platform.",
          EMPTY_FACTS
        )
      ).not.toEqual([]);
    });

    it("does not flag collaborative, non-managerial team language", () => {
      // "worked with" / "collaborated with" is not a people-management claim.
      expect(
        findUnsupportedQualitativeClaims(
          "Collaborated with the team to ship the feature.",
          EMPTY_FACTS
        )
      ).toEqual([]);
    });

    it("does not flag 'led the development/migration/effort' (primary-contributor language, not people-management)", () => {
      expect(
        findUnsupportedQualitativeClaims(
          "Led the development of the authentication module.",
          EMPTY_FACTS
        )
      ).toEqual([]);
      expect(
        findUnsupportedQualitativeClaims(
          "Led the migration effort from REST to GraphQL.",
          EMPTY_FACTS
        )
      ).toEqual([]);
    });
  });

  describe("deployment/production claims (never groundable — no deployment-status data exists)", () => {
    it.each([
      "Deployed the application to production.",
      "Shipped the service to production ahead of schedule.",
      "Built a production-ready payment pipeline.",
      "The API has been live in production for months.",
    ])("flags: %s", (text) => {
      expect(findUnsupportedQualitativeClaims(text, EMPTY_FACTS)).not.toEqual(
        []
      );
    });

    it("does not flag ordinary 'shipped'/'released' claims without a production reference", () => {
      expect(
        findUnsupportedQualitativeClaims(
          "Shipped five new features this quarter.",
          EMPTY_FACTS
        )
      ).toEqual([]);
    });
  });

  describe("architectural ownership (evidence-gated)", () => {
    const thinRepo = makeRepo({ prsMerged: 1, totalAdditions: 20 });
    const substantialRepo = makeRepo({ prsMerged: 4, totalAdditions: 500 });

    it("flags 'architected the system' for a repo with thin evidence", () => {
      expect(
        findUnsupportedQualitativeClaims(
          "Architected the scalable microservices architecture.",
          EMPTY_FACTS,
          thinRepo
        )
      ).not.toEqual([]);
    });

    it("allows 'architected the system' for a repo with substantial evidence", () => {
      expect(
        findUnsupportedQualitativeClaims(
          "Architected the scalable microservices architecture.",
          EMPTY_FACTS,
          substantialRepo
        )
      ).toEqual([]);
    });

    it("allows it when contribution highlights exist even with few PRs/lines", () => {
      const repoWithHighlights = makeRepo({
        prsMerged: 1,
        totalAdditions: 20,
        contributionHighlights: ["Redesigned the core data model"],
      });
      expect(
        findUnsupportedQualitativeClaims(
          "Designed the system architecture.",
          EMPTY_FACTS,
          repoWithHighlights
        )
      ).toEqual([]);
    });

    it("without a specific repo, falls back to profile-wide ownership evidence", () => {
      const factsWithEvidence: QualitativeFacts = {
        ...EMPTY_FACTS,
        hasSubstantialOwnershipEvidence: true,
      };
      expect(
        findUnsupportedQualitativeClaims(
          "Designed the scalable architecture for the platform.",
          factsWithEvidence
        )
      ).toEqual([]);
      expect(
        findUnsupportedQualitativeClaims(
          "Designed the scalable architecture for the platform.",
          EMPTY_FACTS
        )
      ).not.toEqual([]);
    });
  });

  describe("performance optimization claims (evidence-gated)", () => {
    it("flags an optimization claim when nothing in the repo mentions performance", () => {
      const repo = makeRepo({ description: "A todo list app" });
      expect(
        findUnsupportedQualitativeClaims(
          "Optimized application performance significantly.",
          EMPTY_FACTS,
          repo
        )
      ).not.toEqual([]);
    });

    it("allows an optimization claim when the repo's own data mentions performance work", () => {
      const repo = makeRepo({
        contributionHighlights: ["perf: reduce query latency in search"],
      });
      expect(
        findUnsupportedQualitativeClaims(
          "Optimized application performance for the search endpoint.",
          EMPTY_FACTS,
          repo
        )
      ).toEqual([]);
    });

    it("allows 'improved performance' when the repo description mentions caching", () => {
      const repo = makeRepo({ description: "Adds a caching layer" });
      expect(
        findUnsupportedQualitativeClaims(
          "Improved performance across the service.",
          EMPTY_FACTS,
          repo
        )
      ).toEqual([]);
    });
  });

  describe("expertise claims (evidence-gated on tech confidence)", () => {
    const factsWithRustExpert: QualitativeFacts = {
      ...EMPTY_FACTS,
      expertTechnologies: new Set(["rust"]),
    };

    it("flags 'deep expertise in X' when X isn't a high-confidence technology", () => {
      expect(
        findUnsupportedQualitativeClaims(
          "Demonstrated deep expertise in Kubernetes.",
          EMPTY_FACTS
        )
      ).not.toEqual([]);
    });

    it("allows the claim when the technology is high-confidence in the profile", () => {
      expect(
        findUnsupportedQualitativeClaims(
          "Demonstrated deep expertise in Rust.",
          factsWithRustExpert
        )
      ).toEqual([]);
    });

    it("matches on the first word of a multi-word claim (e.g. 'Rust programming')", () => {
      expect(
        findUnsupportedQualitativeClaims(
          "Expert in Rust programming and systems design.",
          factsWithRustExpert
        )
      ).toEqual([]);
    });

    it("still flags expertise in a technology that is present but only low/medium confidence", () => {
      // "present in the data" is not the same bar as "high confidence" / expert-level.
      const factsWithLowConfidenceOnly: QualitativeFacts = {
        ...EMPTY_FACTS,
        expertTechnologies: new Set(), // Rust exists in the tech stack but at low confidence, so not here.
      };
      expect(
        findUnsupportedQualitativeClaims(
          "Specialist in Rust.",
          factsWithLowConfidenceOnly
        )
      ).not.toEqual([]);
    });
  });

  describe("valid, evidence-backed claims are preserved", () => {
    it("leaves ordinary, well-grounded resume prose untouched", () => {
      expect(
        findUnsupportedQualitativeClaims(
          "Developed and maintained the checkout API, implementing new payment flows.",
          EMPTY_FACTS
        )
      ).toEqual([]);
    });

    it("does not flag mixed valid+invalid text as fully clean — it reports every violation found", () => {
      const result = findUnsupportedQualitativeClaims(
        "Developed the checkout API and led a team of engineers.",
        EMPTY_FACTS
      );
      expect(result.length).toBe(1);
      expect(result[0]).toMatch(/led a .*engineers/i);
    });
  });

  describe("missing or insufficient data", () => {
    it("buildQualitativeFacts on an empty classification yields no expert technologies and no ownership/performance evidence", () => {
      const empty = makeClassification({
        repositoryAnalyses: [],
        techStack: { languages: [], frameworks: [], tools: [] },
      });
      const facts = buildQualitativeFacts(empty);
      expect(facts.expertTechnologies.size).toBe(0);
      expect(facts.hasSubstantialOwnershipEvidence).toBe(false);
      expect(facts.hasAnyPerformanceEvidence).toBe(false);
    });

    it("buildQualitativeFacts only counts high-confidence technologies as expert-level", () => {
      const classification = makeClassification({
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
      });
      const facts = buildQualitativeFacts(classification);
      expect(facts.expertTechnologies.has("go")).toBe(true);
      expect(facts.expertTechnologies.has("lua")).toBe(false);
    });
  });
});
