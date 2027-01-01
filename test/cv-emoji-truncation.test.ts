import { describe, expect, it } from "vitest";
import { analyzeRepository } from "../src/lib/cv/cv-classifier";
import { cvProjectDescriptionPrompt } from "../src/lib/cv/cv-prompts";
import type {
  ContributionClassification,
  RepositoryData,
} from "../src/types/cv-types";

/** A high or low surrogate that is not part of a pair. */
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const makeRepo = (overrides: Partial<RepositoryData> = {}): RepositoryData => ({
  name: "widgets",
  nameWithOwner: "acme/widgets",
  description: null,
  url: "https://github.com/acme/widgets",
  stargazerCount: 1,
  forkCount: 0,
  isForked: false,
  languages: [],
  topics: [],
  pullRequests: [],
  commits: [],
  ...overrides,
});

describe("contribution highlights", () => {
  it("keeps an emoji whole when a PR title is cut at the limit", () => {
    const repo = makeRepo({
      pullRequests: [
        {
          title: `${"a".repeat(116)}😀tail`,
          body: null,
          additions: 10,
          deletions: 1,
          changedFiles: 1,
          labels: [],
          state: "MERGED",
          mergedAt: "2026-12-01T00:00:00Z",
          createdAt: "2026-11-30T00:00:00Z",
        },
      ],
    });

    const highlights = analyzeRepository(repo).contributionHighlights ?? [];
    expect(highlights).toHaveLength(1);
    expect(highlights[0]).not.toMatch(LONE_SURROGATE);
  });
});

describe("cvProjectDescriptionPrompt", () => {
  it("keeps an emoji whole when a description is cut at the limit", () => {
    const classification = {
      techStack: { languages: [], frameworks: [], tools: [] },
      domains: [],
      primaryDomain: "FullStack",
      repositoryAnalyses: [],
      contributionScores: {
        totalPRsMerged: 0,
        totalCommits: 0,
        totalAdditions: 0,
        totalDeletions: 0,
        totalReposContributed: 0,
        totalIssues: 0,
        totalReviews: 0,
        avgPRSize: 0,
        topLanguages: [],
      },
      generatedAt: new Date().toISOString(),
    } as unknown as ContributionClassification;

    const repo = makeRepo({ description: `${"a".repeat(346)}😀tail` });
    const analysis = analyzeRepository(repo);
    const prompt = cvProjectDescriptionPrompt(
      { ...classification, repositoryAnalyses: [analysis] },
      "Frontend Developer"
    );

    expect(prompt).not.toMatch(LONE_SURROGATE);
  });
});
