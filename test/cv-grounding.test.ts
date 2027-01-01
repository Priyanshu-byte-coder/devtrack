import { describe, expect, it } from "vitest";
import { classifyContributions } from "@/lib/cv/cv-classifier";
import {
  buildGroundingFacts,
  findUngroundedClaims,
} from "@/lib/cv/cv-grounding";
import type {
  ContributionClassification,
  GitHubContributionData,
} from "@/types/cv-types";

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
    "Handled two percent-encoded paths.",
    "Won the hackathon three times.",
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
    "Resolved level two issues during Hacktoberfest 2024.",
    "Completed phase two features.",
    "Built React two components.",
    "Built a one-click deploy flow, one of the first features.",
    "Selected as a GSSoC 2024 contributor.",
    // Year-shaped numbers before a count unit that still name a time or event.
    "Merged 12 Hacktoberfest 2024 pull requests.",
    "Merged 12 pull requests, including GSSoC 2024 PRs.",
    "Shipped 230 commits in 2024 releases and 1999 before it.",
    // A time word before the year, and an acronym at the start of a sentence:
    // each needs its own rule in isYear.
    "Merged 12 PRs in 2024 open source pull requests.",
    "GSSoC 2024 PRs: 12 merged.",
    "Merged 10+ pull requests, a lower bound of the real 12.",
  ])("accepts an honest line: %s", (text) => {
    expect(findUngroundedClaims(text, facts)).toEqual([]);
  });

  // Repository descriptions are evidence for a quantity *and its unit*, not
  // a bag of numbers the model can reuse for unrelated achievements.
  it.each([
    ["Improved throughput by 300%.", ["300%"]],
    ["Made processing 300x faster.", ["300x"]],
    ["Wrote 300 integration tests.", ["300"]],
    ["Processed 300 transactions.", ["300"]],
    ["Maintained the application for 300 days.", ["300"]],
    ["Wrote three hundred integration tests.", ["three hundred"]],
    ["Used by 300 developers.", []],
    ["Used by three hundred developers.", []],
    ["Used by 300+ developers.", []],
    ["Used by 300 followers.", ["300"]],
  ])("keeps quoted counts tied to their unit: %s", (text, expected) => {
    expect(findUngroundedClaims(text, facts)).toEqual(expected);
  });

  it("reads a quoted scale word at its scaled value", () => {
    const scaledFacts = buildGroundingFacts({
      techStack: { languages: [], frameworks: [], tools: [] },
      domains: [],
      primaryDomain: "Frontend",
      repositoryAnalyses: [
        {
          name: "devtrack",
          nameWithOwner: "acme/devtrack",
          url: "https://github.com/acme/devtrack",
          description: "GitHub stats dashboard used by 300 thousand developers",
          detectedDomains: [],
          languages: ["TypeScript"],
          topics: [],
          complexity: "high",
          prsMerged: 12,
          totalAdditions: 1234,
          totalDeletions: 210,
          relevanceByRole: {},
        },
      ],
      contributionScores: {
        totalPRsMerged: 12,
        totalCommits: 230,
        totalAdditions: 1234,
        totalDeletions: 210,
        totalReposContributed: 1,
        totalIssues: 4,
        totalReviews: 6,
        avgPRSize: 129,
        topLanguages: ["TypeScript"],
      },
      generatedAt: "2026-12-01T00:00:00.000Z",
    });

    expect(
      findUngroundedClaims("Used by 300 thousand developers.", scaledFacts)
    ).toEqual([]);
    expect(
      findUngroundedClaims("Used by 300,000 developers.", scaledFacts)
    ).toEqual([]);
    expect(
      findUngroundedClaims("Used by 300 developers.", scaledFacts)
    ).toEqual(["300"]);
  });

  it("rejects merged PR counts used as review counts", () => {
    expect(findUngroundedClaims("Reviewed 15 pull requests.", facts)).toEqual([
      "15",
    ]);
  });

  it.each([
    ["Reviewed 15 PRs.", ["15"]],
    ["Reviewed fifteen pull requests.", ["fifteen"]],
    ["Reviewed six pull requests.", []],
    ["Reviewed a total of 15 PRs.", ["15"]],
    ["15 pull requests were reviewed.", ["15"]],
    ["6 PRs reviewed.", []],
    ["6 pull requests reviewed.", []],
    ["15 PRs reviewed.", ["15"]],
    ["fifteen PRs reviewed.", ["fifteen"]],
    ["6 PRs reviewed across 2 repos.", []],
    ["15 PRs reviewed by maintainers.", []],
    ["15 pull requests reviewed and merged.", []],
    ["15 PRs were reviewed by maintainers.", []],
    ["15 pull requests were reviewed and merged.", []],
    ["Merged 6 pull requests.", ["6"]],
    ["Reviewed 6 PRs and merged 12 PRs.", []],
    ["Merged 12 PRs and reviewed 6 PRs.", []],
    ["Merged 12 PRs and reviewed 15 PRs.", ["15"]],
  ])("validates PR and review counts separately: %s", (text, expected) => {
    expect(findUngroundedClaims(text, facts)).toEqual(expected);
  });

  it.each([
    ["Resolved level two hundred issues.", ["two hundred"]],
    ["Resolved level two-hundred issues.", ["two-hundred"]],
    ["Shipped React two hundred components.", ["two hundred"]],
    ["Led level five engineers.", ["five"]],
    ["Led a team of five engineers.", ["five"]],
    ["Shipped five new projects.", ["five"]],
    ["Cut page load time by 40%.", ["40%"]],
    ["Reduced latency by twenty percent", ["twenty"]],
    ["Delivered a twenty-percent reduction in latency.", ["twenty"]],
    ["Reduced latency by 20 per cent", ["20 per cent"]],
    ["Cut load time by 40 percent.", ["40 percent"]],
    ["Made the API 3x faster.", ["3x"]],
    ["Scaled the dashboard to 10,000 active users.", ["10,000"]],
    // Audience and money units were missing, so these claims were never
    // checked at all (digit and spelled-out forms alike).
    ["Grew the project to 50,000 followers.", ["50,000"]],
    ["Reached 2 million views.", ["2 million"]],
    // A digit followed by a scale word is the scaled quantity, not the
    // digit at face value ("300 thousand" is not evidence of 300).
    ["Used by 300 thousand developers.", ["300 thousand"]],
    ["Merged 12 thousand pull requests.", ["12 thousand"]],
    ["Added 2 hundred lines of code.", ["2 hundred"]],
    ["Project has 900 forks and 400 subscribers.", ["900", "400"]],
    ["Earned five thousand dollars from the tool.", ["five thousand"]],
    ["Saved 40,000 rupees in hosting costs.", ["40,000"]],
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
    // Counts between 1980 and 2049 used to be skipped as years.
    ["Added 2040 lines of code.", ["2040"]],
    ["Merged 2023 pull requests.", ["2023"]],
    ["Made 1999 commits.", ["1999"]],
    ["Contributed to 2024 repositories.", ["2024"]],
    ["Shipped a release with 2040 new lines.", ["2040"]],
    ["Built with 0% downtime for 0 repositories.", ["0%", "0"]],
  ])("flags an invented number: %s", (text, expected) => {
    expect(findUngroundedClaims(text, facts)).toEqual(expected);
  });

  // Spelled-out quantities used to be checked only up to "twenty", so a
  // larger number written in words was never checked at all, and compounds
  // were read as their parts ("twenty-five" as twenty and five, not 25).
  it.each([
    "Merged fifteen pull requests.",
    "Authored two hundred thirty commits.",
    "Grew the dashboard's audience to three hundred developers.",
    "Added one thousand lines of code.",
  ])("accepts an honest spelled-out number: %s", (text) => {
    expect(findUngroundedClaims(text, facts)).toEqual([]);
  });

  it.each([
    ["Merged thirty pull requests.", ["thirty"]],
    ["Merged twenty-five pull requests.", ["twenty-five"]],
    ["Authored forty five commits.", ["forty five"]],
    ["Served two hundred fifty users.", ["two hundred fifty"]],
    ["Served a hundred users.", ["a hundred"]],
    ["Added two thousand lines of code.", ["two thousand"]],
    ["Contributed to twenty repositories.", ["twenty"]],
    ["Merged zero pull requests.", ["zero"]],
  ])("flags an invented spelled-out number: %s", (text, expected) => {
    expect(findUngroundedClaims(text, facts)).toEqual(expected);
  });

  // Three or more describing words before the unit used to hide it, so the
  // number was never checked.
  it.each([
    ["Merged 40 small well tested pull requests.", ["40"]],
    ["Contributed to 50 major open source projects.", ["50"]],
    ["Served 10,000 real daily active users.", ["10,000"]],
    ["Wrote 500 new end-to-end integration tests.", ["500"]],
    ["Gained 900 loyal long-term paying customers.", ["900"]],
  ])(
    "flags an invented number behind several describing words: %s",
    (text, expected) => {
      expect(findUngroundedClaims(text, facts)).toEqual(expected);
    }
  );

  it.each([
    "Merged 12 small well tested pull requests.",
    "Contributed to two major open source projects.",
    // A function word ends the run: "features" isn't what "one" counts.
    "Built a one-click deploy flow, one of the first features.",
    "Shipped 2 apps and served users in production.",
    "Merged 12 of the first pull requests.",
  ])("keeps an honest line with a long unit phrase: %s", (text) => {
    expect(findUngroundedClaims(text, facts)).toEqual([]);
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
            "CLI tool that cut build time by 60% and made queries 3x faster. Reduced latency by twenty percent.",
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

    expect(findUngroundedClaims("Reduced latency by 20%", ratioFacts)).toEqual(
      []
    );
    expect(
      findUngroundedClaims("Cut build time by sixty percent", ratioFacts)
    ).toEqual([]);
    expect(
      findUngroundedClaims("Reduced latency by thirty percent", ratioFacts)
    ).toEqual(["thirty"]);
    // The hyphenated form is the same claim as the spaced form, in both
    // the bullet and the quoted evidence.
    expect(
      findUngroundedClaims(
        "Delivered a twenty-percent reduction in latency.",
        ratioFacts
      )
    ).toEqual([]);
    expect(
      findUngroundedClaims(
        "Delivered a thirty-percent reduction in latency.",
        ratioFacts
      )
    ).toEqual(["thirty"]);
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

    // A multiplier must not validate a percentage (or vice versa), and
    // neither should validate an unrelated count.
    expect(
      findUngroundedClaims(
        "Reduced latency by 3%, sped up queries 60x and wrote 60 tests.",
        ratioFacts
      )
    ).toEqual(["3%", "60x", "60"]);
    expect(
      findUngroundedClaims(
        "Cut build time by 60 percent and made queries 3× faster.",
        ratioFacts
      )
    ).toEqual([]);
  });

  describe("additions and deletions", () => {
    it.each([
      "Added 1,684 lines and removed 250 lines.",
      "Deleted forty lines and added four hundred fifty lines.",
      "450 lines added, 40 lines deleted.",
      "Changed 490 lines with 450 additions and 40 deletions.",
      "Shipped +1,684/-250 lines.",
      "Added +450/-40 lines.",
    ])("keeps supported counts: %s", (text) => {
      expect(findUngroundedClaims(text, facts)).toEqual([]);
    });

    it.each([
      ["Added 250 lines and removed 1,684 lines.", ["250", "1,684"]],
      ["Deleted four hundred fifty lines.", ["four hundred fifty"]],
      ["40 lines added, 450 lines deleted.", ["40", "450"]],
      ["450 deletions and 40 additions.", ["450", "40"]],
      ["40 added lines and 450 deleted lines.", ["40", "450"]],
      ["Added 490 lines.", ["490"]],
      ["Shipped +40/-450 lines.", ["40/-450"]],
      ["Shipped +450/-210 lines.", ["450/-210"]],
    ])(
      "rejects a number borrowed from a different metric or diff: %s",
      (text, expected) => {
        expect(findUngroundedClaims(text, facts)).toEqual(expected);
      }
    );
  });

  describe("net line counts", () => {
    const lineFacts = (additions: number, deletions: number) =>
      buildGroundingFacts({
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
            prsMerged: 3,
            totalAdditions: additions,
            totalDeletions: deletions,
            relevanceByRole: {},
          },
        ],
        contributionScores: {
          totalPRsMerged: 5,
          totalCommits: 20,
          // A second repository adds 500 lines to the totals.
          totalAdditions: additions + 500,
          totalDeletions: deletions,
          totalReposContributed: 2,
          totalIssues: 0,
          totalReviews: 0,
          avgPRSize: 0,
          topLanguages: ["TypeScript"],
        },
        generatedAt: "2026-12-11T00:00:00.000Z",
      });

    it.each([
      "Delivered a net increase of 360 lines of code.",
      "Delivered a net gain of roughly 360 lines.",
      "Merged 3 pull requests, netting 360 lines of new code.",
      "Shipped a net +360 lines.",
      "Contributed 360 net new lines.",
      "Grew the codebase by 360 lines net.",
      "Wrote 360 lines of net new code.",
      "Added a net 860 lines across 2 repositories.",
      "Changed 480 lines, a net gain of three hundred sixty lines.",
      "Contributed three hundred and sixty net lines.",
      "Added 420 lines and removed 60 lines.",
      "Changed 480 lines with net growth of 360 lines.",
      "Contributed 360 net lines from 420 additions.",
      "Net 360 lines after 60 deletions.",
      "Updated the neural net with 420 lines.",
    ])("accepts a count that matches the data: %s", (text) => {
      expect(findUngroundedClaims(text, lineFacts(420, 60))).toEqual([]);
    });

    it.each([
      ["Delivered a net increase of 370 lines of code.", ["370"]],
      ["Delivered a net increase of 290 lines of code.", ["290"]],
      // Additions, deletions and their sum are all real, but none is the net change.
      ["A net increase of 420 lines.", ["420"]],
      ["Contributed 60 net lines.", ["60"]],
      ["Grew the codebase by 480 lines net.", ["480"]],
      ["Netting four hundred eighty lines.", ["four hundred eighty"]],
      // Nothing says these are net counts, and 420 lines were added.
      ["Added 360 lines of code.", ["360"]],
      ["Built an ASP.NET API with 360 lines of code.", ["360"]],
      ["Built a .NET API with 360 lines of code.", ["360"]],
      ["Rebuilt the neural net. Added 360 lines of code.", ["360"]],
      ["Merged a net 360 pull requests.", ["360"]],
    ])("flags a wrong or unlabelled count: %s", (text, expected) => {
      expect(findUngroundedClaims(text, lineFacts(420, 60))).toEqual(expected);
    });

    it("accepts a net reduction", () => {
      expect(
        findUngroundedClaims("Cut a net 360 lines of code.", lineFacts(60, 420))
      ).toEqual([]);
    });

    it("keeps a zero net change when additions and deletions cancel out", () => {
      expect(
        findUngroundedClaims(
          "Changed 840 lines, 0 net lines.",
          lineFacts(420, 420)
        )
      ).toEqual([]);
    });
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

describe("commit totals from the classifier", () => {
  // 400 commits in one repository; the fetcher's sample holds only 30.
  const data: GitHubContributionData = {
    user: { login: "octocat", avatarUrl: "", bio: null },
    repositories: [
      {
        name: "app",
        nameWithOwner: "octocat/app",
        description: null,
        url: "https://github.com/octocat/app",
        stargazerCount: 0,
        forkCount: 0,
        isForked: false,
        languages: ["TypeScript"],
        topics: [],
        pullRequests: [],
        commits: Array.from({ length: 30 }, () => ({
          message: "feat: update",
          committedDate: "2026-01-01T00:00:00.000Z",
          additions: 0,
          deletions: 0,
        })),
        commitCount: 400,
      },
    ],
    contributionStats: {
      totalCommitContributions: 0,
      totalPullRequestContributions: 0,
      totalIssueContributions: 0,
      totalPullRequestReviewContributions: 0,
      totalContributions: 0,
    },
    fetchedAt: "2026-01-01T00:00:00.000Z",
  };
  const commitFacts = buildGroundingFacts(classifyContributions(data));

  it("accepts the user's real commit total", () => {
    expect(
      findUngroundedClaims("Made 400 commits to one repository.", commitFacts)
    ).toEqual([]);
  });

  it("rejects the size of the fetched sample as the total", () => {
    expect(
      findUngroundedClaims("Made 30 commits to one repository.", commitFacts)
    ).toEqual(["30"]);
  });
});
