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

  it.each([
    "Reduced latency across the API.",
    "Improved throughput significantly.",
    "Cut response times across key flows.",
    "Lowered load time on the dashboard.",
  ])("flags the same claim without the word performance: %s", (claim) => {
    const repo = makeRepo({ description: "A todo list app" });
    expect(isFlagged(claim, EMPTY_FACTS, repo)).toBe(true);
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
  const withWebStackExpert: QualitativeFacts = {
    ...EMPTY_FACTS,
    expertTechnologies: new Set(["typescript", "react", "next.js"]),
    nonExpertTechnologies: new Set(["docker", "lua"]),
  };

  it.each([
    ["Demonstrated deep expertise in Kubernetes.", EMPTY_FACTS, true],
    ["Demonstrated deep expertise in Rust.", withRustExpert, false],
    // Matches on the first word of a multi-word claim while allowing lowercase domain prose.
    ["Expert in Rust programming and systems design.", withRustExpert, false],
    ["Deep expertise in Rust and distributed systems.", withRustExpert, false],
    // Present in the profile is not the same bar as high-confidence/expert.
    ["Specialist in Rust.", EMPTY_FACTS, true],
    // Multi-technology lists must validate every named tech, not just the first.
    ["Deep expertise in Rust and Kubernetes.", withRustExpert, true],
    [
      "Expert in TypeScript & Docker for backend services.",
      withWebStackExpert,
      true,
    ],
    [
      "Deep expertise in TypeScript, React, and Kubernetes.",
      withWebStackExpert,
      true,
    ],
    [
      "Deep expertise in TypeScript, React, and Next.js.",
      withWebStackExpert,
      false,
    ],
    // Every item is validated, however long the list: an unsupported
    // technology in 7th place must not escape the check.
    [
      "Expert in TypeScript, React, Next.js, TypeScript, React, Next.js, and Kubernetes.",
      withWebStackExpert,
      true,
    ],
    [
      "Expert in TypeScript, React, Next.js, TypeScript, React, Next.js, and TypeScript.",
      withWebStackExpert,
      false,
    ],
    // Lowercase non-expert technologies from the profile are still flagged.
    ["Expertise in TypeScript and lua.", withWebStackExpert, true],
    // Later items are only checked when they name a technology, so domain
    // phrases after a grounded tech are not dropped.
    ["Specialist in React and REST APIs.", withWebStackExpert, false],
    ["Expert in TypeScript and Agile delivery.", withWebStackExpert, false],
    [
      "Expert in TypeScript, React and modern web tooling.",
      withWebStackExpert,
      false,
    ],
    // Known technology names are caught whatever their case.
    ["Expert in TypeScript and kubernetes.", withWebStackExpert, true],
    ["Expert in React and React Native.", withWebStackExpert, false],
    ["Expert in React and GitHub Actions.", withWebStackExpert, true],
    // Names that are also English words only count when capitalised.
    ["Expert in TypeScript and Go.", withWebStackExpert, true],
    [
      "Expert in TypeScript and go-to-market strategy.",
      withWebStackExpert,
      false,
    ],
    // "with" continues the list only when a technology follows.
    ["Expert in React with Node.js.", withWebStackExpert, true],
    ["Expert in React with Next.js.", withWebStackExpert, false],
    ["Expert in React with TypeScript and Docker.", withWebStackExpert, true],
    [
      "Expert in React with a focus on accessibility.",
      withWebStackExpert,
      false,
    ],
    // A clause word ends the list: nothing after "for" is a claimed skill.
    [
      "Expert in React for dashboards with Kubernetes.",
      withWebStackExpert,
      false,
    ],
    // Spelling variants of a grounded name are grounded.
    ["Expert in TypeScript and NextJS.", withWebStackExpert, false],
    // Slash-separated lists validate every named technology (spaced or unspaced).
    ["Expert in React/Next.js.", withWebStackExpert, false],
    ["Deep expertise in TypeScript/React/Next.js.", withWebStackExpert, false],
    ["Expert in TypeScript / React development.", withWebStackExpert, false],
    ["Expert in TypeScript / Kubernetes.", withWebStackExpert, true],
    [
      "Deep expertise in React / Docker for web apps.",
      withWebStackExpert,
      true,
    ],
    ["Expertise in React/Next.js/Kubernetes.", withWebStackExpert, true],
    ["Expert in TypeScript/lua scripting.", withWebStackExpert, true],
    // Compound slash names stay intact instead of splitting into broken tokens.
    [
      "Expert in CI/CD pipelines.",
      { ...EMPTY_FACTS, expertTechnologies: new Set(["ci/cd"]) },
      false,
    ],
    [
      "Expert in TypeScript/CI/CD.",
      {
        ...withWebStackExpert,
        expertTechnologies: new Set(["typescript", "ci/cd"]),
      },
      false,
    ],
    [
      "Expert in TypeScript/CI/CD.",
      { ...withWebStackExpert, nonExpertTechnologies: new Set(["ci/cd"]) },
      true,
    ],
    ["Expert in CI/CD pipelines.", withWebStackExpert, true],
    ["Expert in React / UI/UX design.", withWebStackExpert, false],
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
    expect(facts.nonExpertTechnologies?.has("lua")).toBe(true);
  });
});
