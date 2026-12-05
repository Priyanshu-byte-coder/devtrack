import { describe, expect, it } from "vitest";
import {
  formatClassificationError,
  isClassification,
  validateClassification,
} from "@/lib/cv/cv-analysis-validation";
import { classifyContributions } from "@/lib/cv/cv-classifier";
import type {
  CommitData,
  ContributionClassification,
  GitHubContributionData,
  PullRequestData,
  RepositoryData,
} from "@/types/cv-types";

/* ------------------------------------------------------------------ */
/*  Fixture builders                                                   */
/* ------------------------------------------------------------------ */

/** A realistic, fully-populated classifier output. */
const VALID: ContributionClassification = {
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 4,
      },
      { name: "Go", confidence: "medium", source: "file_path", occurrences: 1 },
    ],
    frameworks: [
      { name: "React", confidence: "high", source: "topic", occurrences: 3 },
    ],
    tools: [
      {
        name: "Docker",
        confidence: "low",
        source: "commit_message",
        occurrences: 1,
      },
    ],
  },
  domains: [
    {
      domain: "Frontend",
      score: 100,
      evidence: ["Tech: React", "6 keyword matches"],
    },
    { domain: "FullStack", score: 0, evidence: [] },
  ],
  primaryDomain: "Frontend",
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "owner/devtrack",
      url: "https://github.com/owner/devtrack",
      description: "A tracker.",
      detectedDomains: ["Frontend", "Backend"],
      languages: ["TypeScript", "CSS"],
      topics: ["react", "nextjs"],
      complexity: "high",
      prsMerged: 12,
      totalAdditions: 9001,
      totalDeletions: 120,
      relevanceByRole: { "Frontend Developer": 100, "Data Analyst": 0 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 12,
    totalCommits: 48,
    totalAdditions: 9001,
    totalDeletions: 120,
    totalReposContributed: 3,
    totalIssues: 2,
    totalReviews: 7,
    avgPRSize: 760,
    topLanguages: ["TypeScript", "CSS", "Go"],
  },
  generatedAt: "2026-12-06T00:00:00.000Z",
};

/** A brand-new account: every array empty, every count zero. */
const ZERO_ACTIVITY: ContributionClassification = {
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
  generatedAt: "2026-12-06T00:00:00.000Z",
};

type Mutable = Record<string, unknown>;

/** Deep copy of VALID, as a loosely-typed bag the mutators can edit. */
const base = (): Mutable => JSON.parse(JSON.stringify(VALID)) as Mutable;

const techStackOf = (a: Mutable) => a.techStack as Mutable;
const firstRepoOf = (a: Mutable) => (a.repositoryAnalyses as Mutable[])[0];
const firstDomainOf = (a: Mutable) => (a.domains as Mutable[])[0];
const scoresOf = (a: Mutable) => a.contributionScores as Mutable;

const expectFailure = (value: unknown) => {
  const result = validateClassification(value);
  if (result.ok) {
    throw new Error("expected the analysis to be rejected, but it passed");
  }
  return result;
};

/* ------------------------------------------------------------------ */
/*  Rejected payloads                                                 */
/* ------------------------------------------------------------------ */

interface InvalidCase {
  name: string;
  build: () => unknown;
  path: string;
}

const INVALID_CASES: InvalidCase[] = [
  // ── not an object at all ──
  { name: "null", build: () => null, path: "analysis" },
  { name: "undefined", build: () => undefined, path: "analysis" },
  { name: "an array", build: () => [], path: "analysis" },
  { name: "a string", build: () => "analysis", path: "analysis" },
  { name: "a number", build: () => 42, path: "analysis" },

  // ── the payload from #4351: shallow but empty nested objects ──
  {
    name: "the #4351 payload (empty techStack and contributionScores)",
    build: () => ({
      repositoryAnalyses: [],
      domains: [],
      techStack: {},
      contributionScores: {},
    }),
    path: "techStack.languages",
  },
  {
    name: "an empty contributionScores object",
    build: () => {
      const a = base();
      a.contributionScores = {};
      return a;
    },
    path: "contributionScores.totalPRsMerged",
  },

  // ── missing top-level fields ──
  {
    name: "a missing techStack",
    build: () => {
      const a = base();
      delete a.techStack;
      return a;
    },
    path: "techStack",
  },
  {
    name: "a missing domains array",
    build: () => {
      const a = base();
      delete a.domains;
      return a;
    },
    path: "domains",
  },
  {
    name: "a missing repositoryAnalyses array",
    build: () => {
      const a = base();
      delete a.repositoryAnalyses;
      return a;
    },
    path: "repositoryAnalyses",
  },
  {
    name: "a missing primaryDomain",
    build: () => {
      const a = base();
      delete a.primaryDomain;
      return a;
    },
    path: "primaryDomain",
  },
  {
    name: "a missing generatedAt",
    build: () => {
      const a = base();
      delete a.generatedAt;
      return a;
    },
    path: "generatedAt",
  },

  // ── null or array where an object is expected ──
  {
    name: "a null techStack",
    build: () => {
      const a = base();
      a.techStack = null;
      return a;
    },
    path: "techStack",
  },
  {
    name: "an array techStack",
    build: () => {
      const a = base();
      a.techStack = [];
      return a;
    },
    path: "techStack",
  },
  {
    name: "a null contributionScores",
    build: () => {
      const a = base();
      a.contributionScores = null;
      return a;
    },
    path: "contributionScores",
  },
  {
    name: "an array relevanceByRole",
    build: () => {
      const a = base();
      firstRepoOf(a).relevanceByRole = [];
      return a;
    },
    path: "repositoryAnalyses[0].relevanceByRole",
  },
  {
    name: "a null entry in repositoryAnalyses",
    build: () => {
      const a = base();
      a.repositoryAnalyses = [null];
      return a;
    },
    path: "repositoryAnalyses[0]",
  },
  {
    name: "an array entry in domains",
    build: () => {
      const a = base();
      a.domains = [[]];
      return a;
    },
    path: "domains[0]",
  },

  // ── malformed tech entries ──
  {
    name: "a tech item with no fields",
    build: () => {
      const a = base();
      techStackOf(a).languages = [{}];
      return a;
    },
    path: "techStack.languages[0].name",
  },
  {
    name: "a tech item with an unknown confidence",
    build: () => {
      const a = base();
      (techStackOf(a).languages as Mutable[])[0].confidence = "certain";
      return a;
    },
    path: "techStack.languages[0].confidence",
  },
  {
    name: "a tech item with an unknown source",
    build: () => {
      const a = base();
      (techStackOf(a).frameworks as Mutable[])[0].source = "vibes";
      return a;
    },
    path: "techStack.frameworks[0].source",
  },
  {
    name: "a tech item with negative occurrences",
    build: () => {
      const a = base();
      (techStackOf(a).tools as Mutable[])[0].occurrences = -1;
      return a;
    },
    path: "techStack.tools[0].occurrences",
  },
  {
    name: "a non-array tech bucket",
    build: () => {
      const a = base();
      techStackOf(a).frameworks = {};
      return a;
    },
    path: "techStack.frameworks",
  },

  // ── wrong primitives ──
  {
    name: "a numeric repository name",
    build: () => {
      const a = base();
      firstRepoOf(a).name = 42;
      return a;
    },
    path: "repositoryAnalyses[0].name",
  },
  {
    name: "a numeric description (null is allowed, numbers are not)",
    build: () => {
      const a = base();
      firstRepoOf(a).description = 42;
      return a;
    },
    path: "repositoryAnalyses[0].description",
  },
  {
    name: "a numeric generatedAt",
    build: () => {
      const a = base();
      a.generatedAt = 1764979200000;
      return a;
    },
    path: "generatedAt",
  },
  {
    name: "a string where a repository language array belongs",
    build: () => {
      const a = base();
      firstRepoOf(a).languages = "TypeScript";
      return a;
    },
    path: "repositoryAnalyses[0].languages",
  },
  {
    name: "a non-string entry in topLanguages",
    build: () => {
      const a = base();
      scoresOf(a).topLanguages = [1, 2];
      return a;
    },
    path: "contributionScores.topLanguages[0]",
  },
  {
    name: "a non-string entry in domain evidence",
    build: () => {
      const a = base();
      firstDomainOf(a).evidence = [1];
      return a;
    },
    path: "domains[0].evidence[0]",
  },
  {
    name: "a string where domain evidence belongs",
    build: () => {
      const a = base();
      firstDomainOf(a).evidence = "Tech: React";
      return a;
    },
    path: "domains[0].evidence",
  },

  // ── unknown enum values ──
  {
    name: "an unknown primaryDomain",
    build: () => {
      const a = base();
      a.primaryDomain = "Blockchain";
      return a;
    },
    path: "primaryDomain",
  },
  {
    name: "an unknown domain name",
    build: () => {
      const a = base();
      firstDomainOf(a).domain = "Quantum";
      return a;
    },
    path: "domains[0].domain",
  },
  {
    name: "an unknown complexity",
    build: () => {
      const a = base();
      firstRepoOf(a).complexity = "extreme";
      return a;
    },
    path: "repositoryAnalyses[0].complexity",
  },
  {
    name: "an unknown detectedDomains entry",
    build: () => {
      const a = base();
      firstRepoOf(a).detectedDomains = ["Frontend", "Blockchain"];
      return a;
    },
    path: "repositoryAnalyses[0].detectedDomains[1]",
  },

  // ── out-of-range numbers ──
  {
    name: "a negative commit count",
    build: () => {
      const a = base();
      scoresOf(a).totalCommits = -1;
      return a;
    },
    path: "contributionScores.totalCommits",
  },
  {
    name: "a missing metric in contributionScores",
    build: () => {
      const a = base();
      delete scoresOf(a).topLanguages;
      return a;
    },
    path: "contributionScores.topLanguages",
  },
  {
    name: "a domain score above 100",
    build: () => {
      const a = base();
      firstDomainOf(a).score = 101;
      return a;
    },
    path: "domains[0].score",
  },
  {
    name: "a role relevance above 100",
    build: () => {
      const a = base();
      firstRepoOf(a).relevanceByRole = { "Frontend Developer": 101 };
      return a;
    },
    path: "repositoryAnalyses[0].relevanceByRole",
  },
  {
    name: "a non-numeric role relevance",
    build: () => {
      const a = base();
      firstRepoOf(a).relevanceByRole = { "Frontend Developer": "high" };
      return a;
    },
    path: "repositoryAnalyses[0].relevanceByRole",
  },

  // ── size caps ──
  {
    name: "too many repositoryAnalyses",
    build: () => {
      const a = base();
      a.repositoryAnalyses = Array.from({ length: 201 }, () =>
        JSON.parse(JSON.stringify(VALID.repositoryAnalyses[0]))
      );
      return a;
    },
    path: "repositoryAnalyses",
  },
  {
    name: "too many tech items in one bucket",
    build: () => {
      const a = base();
      techStackOf(a).languages = Array.from({ length: 1001 }, () => ({
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 1,
      }));
      return a;
    },
    path: "techStack.languages",
  },
  {
    name: "too many domains",
    build: () => {
      const a = base();
      a.domains = Array.from({ length: 33 }, () => ({
        domain: "Frontend",
        score: 1,
        evidence: [],
      }));
      return a;
    },
    path: "domains",
  },
  {
    name: "too many topLanguages",
    build: () => {
      const a = base();
      scoresOf(a).topLanguages = Array.from({ length: 33 }, () => "TypeScript");
      return a;
    },
    path: "contributionScores.topLanguages",
  },
  {
    name: "too many relevanceByRole keys",
    build: () => {
      const a = base();
      const roles: Record<string, number> = {};
      for (let i = 0; i < 65; i++) roles[`Role ${i}`] = 10;
      firstRepoOf(a).relevanceByRole = roles;
      return a;
    },
    path: "repositoryAnalyses[0].relevanceByRole",
  },
  {
    name: "a non-array detectedDomains",
    build: () => {
      const a = base();
      firstRepoOf(a).detectedDomains = "Frontend";
      return a;
    },
    path: "repositoryAnalyses[0].detectedDomains",
  },
  {
    name: "a null entry in a tech bucket",
    build: () => {
      const a = base();
      techStackOf(a).languages = [null];
      return a;
    },
    path: "techStack.languages[0]",
  },
  {
    name: "an over-long relevanceByRole key",
    build: () => {
      const a = base();
      firstRepoOf(a).relevanceByRole = { ["r".repeat(513)]: 10 };
      return a;
    },
    path: "repositoryAnalyses[0].relevanceByRole",
  },
  {
    name: "an over-long repository name",
    build: () => {
      const a = base();
      firstRepoOf(a).name = "x".repeat(513);
      return a;
    },
    path: "repositoryAnalyses[0].name",
  },
  {
    name: "an over-long description",
    build: () => {
      const a = base();
      firstRepoOf(a).description = "x".repeat(4097);
      return a;
    },
    path: "repositoryAnalyses[0].description",
  },
];

/* ------------------------------------------------------------------ */
/*  Accepted payloads                                                 */
/* ------------------------------------------------------------------ */

const VALID_CASES: Array<{ name: string; build: () => unknown }> = [
  { name: "a fully-populated classification", build: () => VALID },
  { name: "a zero-activity account", build: () => ZERO_ACTIVITY },
  {
    name: "a null repository description",
    build: () => {
      const a = base();
      firstRepoOf(a).description = null;
      return a;
    },
  },
  {
    name: "custom relevanceByRole keys",
    build: () => {
      const a = base();
      firstRepoOf(a).relevanceByRole = { "Staff Platform Engineer": 73 };
      return a;
    },
  },
  {
    name: "an empty relevanceByRole map",
    build: () => {
      const a = base();
      firstRepoOf(a).relevanceByRole = {};
      return a;
    },
  },
  {
    name: "extra unknown keys at every level",
    build: () => {
      const a = base();
      a.futureField = { anything: true };
      techStackOf(a).extras = [1, 2, 3];
      firstRepoOf(a).stars = 12;
      scoresOf(a).totalForks = 4;
      (techStackOf(a).languages as Mutable[])[0].trending = true;
      return a;
    },
  },
  {
    name: "scores at both ends of the 0-100 range",
    build: () => {
      const a = base();
      a.domains = [
        { domain: "Frontend", score: 0, evidence: [] },
        { domain: "Backend", score: 100, evidence: [] },
      ];
      firstRepoOf(a).relevanceByRole = {
        "Frontend Developer": 0,
        "Backend Developer": 100,
      };
      return a;
    },
  },
  {
    name: "a fractional average PR size (only negative and non-finite are rejected)",
    build: () => {
      const a = base();
      scoresOf(a).avgPRSize = 12.5;
      return a;
    },
  },
  {
    name: "arrays exactly at their caps",
    build: () => {
      const a = base();
      scoresOf(a).topLanguages = Array.from({ length: 32 }, () => "TypeScript");
      firstRepoOf(a).topics = Array.from({ length: 64 }, () => "react");
      return a;
    },
  },
];

/* ------------------------------------------------------------------ */
/*  Tests                                                             */
/* ------------------------------------------------------------------ */

describe("validateClassification", () => {
  it.each(INVALID_CASES)("rejects $name", ({ build, path }) => {
    const result = expectFailure(build());

    expect(result.path).toBe(path);
    expect(result.reason).toBeTruthy();
  });

  it.each(VALID_CASES)("accepts $name", ({ build }) => {
    const payload = build();
    const result = validateClassification(payload);

    expect(result).toEqual({ ok: true, value: payload });
  });

  // JSON cannot carry NaN or Infinity, so these only arrive via direct calls.
  it.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
  ])("rejects %s in a numeric metric", (_label, value) => {
    const a = base();
    scoresOf(a).avgPRSize = value;

    expect(expectFailure(a).path).toBe("contributionScores.avgPRSize");
  });

  it("returns the payload unchanged so the generator still sees extra keys", () => {
    const payload = base();
    payload.futureField = "kept";
    const result = validateClassification(payload);

    expect(result.ok).toBe(true);
    expect(result.ok && result.value).toBe(payload);
  });

  it("never echoes a submitted value back in the failure", () => {
    const a = base();
    firstRepoOf(a).relevanceByRole = { "s3cr3t-role-name": 9001 };
    const result = expectFailure(a);

    const message = formatClassificationError(result);
    expect(message).not.toContain("s3cr3t-role-name");
    expect(message).not.toContain("9001");
    expect(message).toBe(
      "Invalid analysis: repositoryAnalyses[0].relevanceByRole role scores must be numbers between 0 and 100"
    );
  });
});

describe("isClassification", () => {
  it("accepts a valid classification", () => {
    expect(isClassification(VALID)).toBe(true);
  });

  it("rejects the shallow #4351 payload that the old guard accepted", () => {
    expect(
      isClassification({
        repositoryAnalyses: [],
        domains: [],
        techStack: {},
        contributionScores: {},
      })
    ).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/*  Real classifier output must survive the round trip                 */
/* ------------------------------------------------------------------ */

const makePR = (overrides: Partial<PullRequestData> = {}): PullRequestData => ({
  title: "Add React dashboard component",
  body: "Uses TypeScript and Docker for the deploy pipeline.",
  additions: 1200,
  deletions: 300,
  changedFiles: 14,
  labels: ["frontend"],
  state: "MERGED",
  mergedAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const makeCommit = (overrides: Partial<CommitData> = {}): CommitData => ({
  message: "feat: add api endpoint and kubernetes manifest",
  committedDate: "2026-01-01T00:00:00.000Z",
  additions: 400,
  deletions: 50,
  ...overrides,
});

const makeRepo = (overrides: Partial<RepositoryData> = {}): RepositoryData => ({
  name: "devtrack",
  nameWithOwner: "owner/devtrack",
  description: "Track developer activity across repositories.",
  url: "https://github.com/owner/devtrack",
  stargazerCount: 42,
  forkCount: 7,
  isForked: false,
  languages: ["TypeScript", "CSS"],
  topics: ["react", "docker"],
  pullRequests: [makePR(), makePR({ state: "OPEN" })],
  commits: [makeCommit(), makeCommit({ message: "chore: bump terraform" })],
  ...overrides,
});

const makeContributionData = (
  overrides: Partial<GitHubContributionData> = {}
): GitHubContributionData => ({
  user: {
    login: "octocat",
    avatarUrl: "https://example.com/avatar.png",
    bio: null,
  },
  repositories: [],
  contributionStats: {
    totalCommitContributions: 60,
    totalPullRequestContributions: 12,
    totalIssueContributions: 3,
    totalPullRequestReviewContributions: 9,
    totalContributions: 84,
  },
  fetchedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

describe("real classifier output passes the validator", () => {
  // The client holds whatever /api/cv/analyze returned and posts it back, so
  // the validator must accept classifier output after a JSON round trip.
  const overTheWire = (analysis: ContributionClassification): unknown =>
    JSON.parse(JSON.stringify(analysis));

  const SCENARIOS: Array<{ name: string; data: GitHubContributionData }> = [
    {
      name: "a multi-repository contributor",
      data: makeContributionData({
        repositories: [
          makeRepo(),
          makeRepo({
            name: "ml-pipeline",
            nameWithOwner: "owner/ml-pipeline",
            description: null,
            languages: ["Python"],
            topics: ["pytorch", "jupyter"],
            commits: [makeCommit({ message: "train the neural model" })],
          }),
        ],
      }),
    },
    {
      name: "an account with no repositories",
      data: makeContributionData({ repositories: [] }),
    },
    {
      name: "a repository with no activity at all",
      data: makeContributionData({
        repositories: [
          makeRepo({
            languages: [],
            topics: [],
            pullRequests: [],
            commits: [],
            description: null,
            stargazerCount: 0,
            forkCount: 0,
          }),
        ],
      }),
    },
    {
      name: "a repository at the fetcher's 10-language and 10-topic limits",
      data: makeContributionData({
        repositories: [
          makeRepo({
            languages: Array.from({ length: 10 }, (_, i) => `Lang${i}`),
            topics: Array.from({ length: 10 }, (_, i) => `topic-${i}`),
          }),
        ],
      }),
    },
    {
      name: "the fetcher's 50-repository ceiling",
      data: makeContributionData({
        repositories: Array.from({ length: 50 }, (_, i) =>
          makeRepo({ name: `repo-${i}`, nameWithOwner: `owner/repo-${i}` })
        ),
      }),
    },
  ];

  it.each(SCENARIOS)(
    "accepts classifyContributions output for $name",
    ({ data }) => {
      const analysis = classifyContributions(data);

      expect(validateClassification(overTheWire(analysis)).ok).toBe(true);
    }
  );

  it("produces non-trivial data in the rich scenario, so the pass is meaningful", () => {
    const analysis = classifyContributions(SCENARIOS[0].data);

    expect(analysis.techStack.languages.length).toBeGreaterThan(0);
    expect(analysis.techStack.frameworks.length).toBeGreaterThan(0);
    expect(analysis.techStack.tools.length).toBeGreaterThan(0);
    expect(analysis.domains.length).toBeGreaterThan(0);
    expect(analysis.repositoryAnalyses.length).toBeGreaterThan(0);
    expect(analysis.contributionScores.topLanguages.length).toBeGreaterThan(0);
    expect(
      Object.keys(analysis.repositoryAnalyses[0].relevanceByRole).length
    ).toBeGreaterThan(0);
  });
});
