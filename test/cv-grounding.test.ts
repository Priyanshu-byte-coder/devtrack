import { describe, expect, it } from "vitest";
import {
  buildGroundingFacts,
  findUngroundedClaims,
} from "@/lib/cv/cv-grounding";
import type { ContributionClassification } from "@/types/cv-types";

const facts = buildGroundingFacts({
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 1,
      },
    ],
    frameworks: [
      { name: "Next.js", confidence: "high", source: "topic", occurrences: 1 },
    ],
    tools: [],
  },
  domains: [],
  primaryDomain: "Frontend",
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "acme/devtrack",
      url: "https://github.com/acme/devtrack",
      description: "GitHub stats dashboard used by 300+ developers",
      detectedDomains: [],
      languages: ["TypeScript"],
      topics: ["hacktoberfest-2024", "30-days-of-code"],
      complexity: "high",
      prsMerged: 12,
      totalAdditions: 1234,
      totalDeletions: 210,
      relevanceByRole: {},
    },
    {
      name: "project-40",
      nameWithOwner: "acme/project-40",
      url: "https://github.com/acme/project-40",
      description: null,
      detectedDomains: [],
      languages: ["Python"],
      topics: ["port-8080"],
      complexity: "low",
      prsMerged: 3,
      totalAdditions: 450,
      totalDeletions: 40,
      relevanceByRole: {},
    },
  ],
  contributionScores: {
    totalPRsMerged: 15,
    totalCommits: 230,
    totalAdditions: 1684,
    totalDeletions: 250,
    totalReposContributed: 2,
    totalIssues: 4,
    totalReviews: 6,
    avgPRSize: 129,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-12-01T00:00:00.000Z",
} satisfies ContributionClassification);

describe("findUngroundedClaims", () => {
  it.each([
    "Merged 12 pull requests to devtrack.",
    "Merged 12 PRs, adding 1,234 lines and 210 deletions.",
    "Added 1.2K lines of code.",
    "Added 1,000+ lines of code.",
    "Shipped +1234/-210 lines across 2 repositories.",
    "Contributed to two repositories.",
    "Merged 3 pull requests to a Python CLI tool.",
    "Authored 230 commits and conducted 6 code reviews.",
    "Reviewed 6 pull requests.",
    "Grew the dashboard's audience to 300+ developers.",
    "Built with React 18 and Next.js 14 App Router pages.",
    "Built a React 18+ application using Go 1.22 APIs.",
    "Created reusable Vue 3 components.",
    "Migrated scripts to Python 3.11.",
    "Added OAuth 2.0 sign-in and Web3 wallets.",
    "Resolved level 2 issues during Hacktoberfest 2024.",
    "Built a one-click deploy flow, one of the first features.",
    "Selected as a GSSoC 2024 contributor.",
    "Merged 10+ pull requests, a lower bound of the real 12.",
  ])("accepts an honest line: %s", (text) => {
    expect(findUngroundedClaims(text, facts)).toEqual([]);
  });

  it.each([
    ["Cut page load time by 40%.", ["40%"]],
    ["Cut load time by 40 percent.", ["40 percent"]],
    ["Made the API 3x faster.", ["3x"]],
    ["Scaled the dashboard to 10,000 active users.", ["10,000"]],
    ["Merged 45 pull requests.", ["45"]],
    ["Merged 16 pull requests.", ["16"]],
    ["Added 5,000 lines of code.", ["5,000"]],
    ["Contributed to 3 repositories.", ["3"]],
    ["Saved $10K in hosting costs.", ["$10K"]],
    ["Developer with 5+ years of experience.", ["5+"]],
    ["Has 3-5 years of experience.", ["5"]],
    ["Led a team of five engineers.", ["five"]],
    ["Kept a 30-day streak.", ["30"]],
    ["Wrote 20 new unit tests.", ["20"]],
    ["Reduced latency to 50ms.", ["50"]],
    ["Improved React 40% latency across key flows.", ["40%"]],
    ["Made Docker 10x faster in CI pipelines.", ["10x"]],
    ["Python 5+ years of production experience.", ["5+"]],
    ["Python 5 years of production experience.", ["5"]],
    ["Scaled Node.js 10,000 active users.", ["10,000"]],
    ["Grew Next 10k users in production.", ["10k"]],
    ["Built over the next 6 months for core services.", ["6"]],
    ["Delivered sprint 50% throughput improvements.", ["50%"]],
    ["Shipped 300 pull requests for enterprise teams.", ["300"]],
    ["Saved $300 in hosting costs.", ["$300"]],
    ["Maintained port 8080 requests per second.", ["8080"]],
    ["Built React 500 components for internal tools.", ["500"]],
    ["Authored 0 commits and 0 pull requests.", ["0", "0"]],
    ["Built with 0% downtime for 0 repositories.", ["0%", "0"]],
  ])("flags an invented number: %s", (text, expected) => {
    expect(findUngroundedClaims(text, facts)).toEqual(expected);
  });

  it("allows truthful 0 counts when the underlying metric is 0 while still rejecting 0% or 0 users", () => {
    const zeroPrFacts = buildGroundingFacts({
      techStack: { languages: [], frameworks: [], tools: [] },
      domains: [],
      primaryDomain: "Backend",
      repositoryAnalyses: [
        {
          name: "proxy",
          nameWithOwner: "acme/proxy",
          url: "https://github.com/acme/proxy",
          description: null,
          detectedDomains: [],
          languages: ["Go"],
          topics: [],
          complexity: "low",
          prsMerged: 0,
          totalAdditions: 0,
          totalDeletions: 0,
          relevanceByRole: {},
        },
      ],
      contributionScores: {
        totalPRsMerged: 0,
        totalCommits: 42,
        totalAdditions: 0,
        totalDeletions: 0,
        totalReposContributed: 1,
        totalIssues: 0,
        totalReviews: 0,
        avgPRSize: 0,
        topLanguages: ["Go"],
      },
      generatedAt: "2026-12-06T00:00:00.000Z",
    });

    expect(
      findUngroundedClaims(
        "Contributed 42 commits and 0 merged pull requests across 1 repository.",
        zeroPrFacts
      )
    ).toEqual([]);
    expect(
      findUngroundedClaims(
        "Built 0 commits with 0% errors for 0 users across 0 repositories.",
        zeroPrFacts
      )
    ).toEqual(["0", "0%", "0", "0"]);
  });

  it("allows percentages and multipliers quoted from a repo description while rejecting invented ratios, counts, and currency", () => {
    const ratioFacts = buildGroundingFacts({
      techStack: { languages: [], frameworks: [], tools: [] },
      domains: [],
      primaryDomain: "Backend",
      repositoryAnalyses: [
        {
          name: "bundler",
          nameWithOwner: "acme/bundler",
          url: "https://github.com/acme/bundler",
          description:
            "CLI tool that cut build time by 60% and made queries 3x faster",
          detectedDomains: [],
          languages: ["TypeScript"],
          topics: [],
          complexity: "medium",
          prsMerged: 4,
          totalAdditions: 400,
          totalDeletions: 50,
          relevanceByRole: {},
        },
      ],
      contributionScores: {
        totalPRsMerged: 4,
        totalCommits: 30,
        totalAdditions: 400,
        totalDeletions: 50,
        totalReposContributed: 1,
        totalIssues: 1,
        totalReviews: 2,
        avgPRSize: 112,
        topLanguages: ["TypeScript"],
      },
      generatedAt: "2026-12-06T00:00:00.000Z",
    });

    expect(
      findUngroundedClaims(
        "Cut build time by 60% and made queries 3x faster.",
        ratioFacts
      )
    ).toEqual([]);
    expect(
      findUngroundedClaims(
        "Cut build time by 70%, made queries 4x faster, merged 60 pull requests, and saved $60 in CI costs.",
        ratioFacts
      )
    ).toEqual(["70%", "4x", "60", "$60"]);
  });

  it("grounds avgPRSize changed lines when positive while rejecting 0 lines when zero", () => {
    const avgPrFacts = buildGroundingFacts({
      techStack: { languages: [], frameworks: [], tools: [] },
      domains: [],
      primaryDomain: "Backend",
      repositoryAnalyses: [
        {
          name: "api",
          nameWithOwner: "acme/api",
          url: "https://github.com/acme/api",
          description: null,
          detectedDomains: [],
          languages: ["TypeScript"],
          topics: [],
          complexity: "medium",
          prsMerged: 8,
          totalAdditions: 1000,
          totalDeletions: 0,
          relevanceByRole: {},
        },
      ],
      contributionScores: {
        totalPRsMerged: 8,
        totalCommits: 40,
        totalAdditions: 1000,
        totalDeletions: 0,
        totalReposContributed: 1,
        totalIssues: 0,
        totalReviews: 0,
        avgPRSize: 125,
        topLanguages: ["TypeScript"],
      },
      generatedAt: "2026-12-07T00:00:00.000Z",
    });

    expect(
      findUngroundedClaims(
        "Merged 8 pull requests across 1 repository with an average size of 125 changed lines.",
        avgPrFacts
      )
    ).toEqual([]);
    expect(
      findUngroundedClaims("Averaged 0 changed lines per pull request.", facts)
    ).toEqual(["0"]);
  });
});
