import { describe, expect, it, vi } from "vitest";
import type {
  ContributionClassification,
  ProjectDescription,
} from "@/types/cv-types";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/groq", () => ({
  groqChatCompletion: vi.fn(),
}));

import { validateProjectDescriptions } from "@/lib/cv/cv-ai-generator";

function makeClassification(): ContributionClassification {
  return {
    primaryDomain: "FullStack",
    domains: [
      { domain: "FullStack", score: 85, evidence: ["TypeScript", "Next.js"] },
    ],
    techStack: {
      languages: [
        {
          name: "TypeScript",
          occurrences: 5,
          confidence: "high",
          source: "language",
        },
      ],
      frameworks: [
        {
          name: "Next.js",
          occurrences: 4,
          confidence: "high",
          source: "topic",
        },
      ],
      tools: [],
    },
    repositoryAnalyses: [
      {
        name: "devtrack",
        nameWithOwner: "Priyanshu-byte-coder/devtrack",
        url: "https://github.com/Priyanshu-byte-coder/devtrack",
        description: "Developer productivity dashboard",
        detectedDomains: ["FullStack"],
        languages: ["TypeScript", "Next.js"],
        topics: ["nextjs", "typescript"],
        complexity: "high",
        prsMerged: 6,
        totalAdditions: 1800,
        totalDeletions: 400,
        relevanceByRole: { "Full Stack Developer": 95 },
      },
    ],
    contributionScores: {
      totalPRsMerged: 6,
      totalCommits: 32,
      totalAdditions: 1800,
      totalDeletions: 400,
      totalReposContributed: 1,
      totalIssues: 2,
      totalReviews: 3,
      avgPRSize: 366,
      topLanguages: ["TypeScript"],
    },
    generatedAt: "2026-12-01T10:00:00.000Z",
  };
}

describe("validateProjectDescriptions", () => {
  it("resolves a project matched by nameWithOwner when name is omitted", () => {
    const classification = makeClassification();
    const input = [
      {
        nameWithOwner: "Priyanshu-byte-coder/devtrack",
        description: "Built developer analytics.",
        highlights: ["Merged 6 PRs", ""],
        technologies: ["Next.js", "HallucinatedTech"],
      },
    ] as unknown as ProjectDescription[];

    const result = validateProjectDescriptions(input, classification);

    expect(result).toEqual([
      {
        name: "devtrack",
        nameWithOwner: "Priyanshu-byte-coder/devtrack",
        url: "https://github.com/Priyanshu-byte-coder/devtrack",
        description: "Built developer analytics.",
        highlights: ["Merged 6 PRs"],
        technologies: ["Next.js"],
      },
    ]);
  });

  it("filters out unknown repositories and handles malformed entries safely", () => {
    const classification = makeClassification();
    const input = [
      null,
      {
        name: "invented-repo",
        nameWithOwner: "someone/invented-repo",
        description: "Does not exist",
        highlights: [],
        technologies: ["TypeScript"],
      },
      {
        name: "devtrack",
        nameWithOwner: "",
        description: "",
        highlights: [],
        technologies: null,
      },
    ] as unknown as ProjectDescription[];

    const result = validateProjectDescriptions(input, classification);

    expect(result).toEqual([
      {
        name: "devtrack",
        nameWithOwner: "Priyanshu-byte-coder/devtrack",
        url: "https://github.com/Priyanshu-byte-coder/devtrack",
        description: "Developer productivity dashboard",
        highlights: [],
        technologies: [],
      },
    ]);
  });
});
