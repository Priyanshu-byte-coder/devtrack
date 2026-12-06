import { describe, expect, it } from "vitest";
import {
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

const ROLE = "Full Stack Developer";

/** A complete analysis in exactly the shape cv-classifier.ts emits. */
const makeValid = (): ContributionClassification => ({
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 4,
      },
    ],
    frameworks: [
      { name: "React", confidence: "medium", source: "topic", occurrences: 2 },
    ],
    tools: [
      {
        name: "Docker",
        confidence: "low",
        source: "file_path",
        occurrences: 1,
      },
    ],
  },
  domains: [{ domain: "Frontend", score: 80, evidence: ["Tech: React"] }],
  primaryDomain: "Frontend",
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "owner/devtrack",
      url: "https://github.com/owner/devtrack",
      description: "Developer analytics",
      detectedDomains: ["Frontend", "Backend"],
      languages: ["TypeScript", "CSS"],
      topics: ["nextjs"],
      complexity: "medium",
      prsMerged: 3,
      totalAdditions: 350,
      totalDeletions: 40,
      relevanceByRole: { [ROLE]: 90, "Frontend Developer": 100 },
      contributionHighlights: ["Added the contribution heatmap"],
    },
  ],
  contributionScores: {
    totalPRsMerged: 3,
    totalCommits: 12,
    totalAdditions: 350,
    totalDeletions: 40,
    totalReposContributed: 1,
    totalIssues: 2,
    totalReviews: 1,
    avgPRSize: 130,
    topLanguages: ["TypeScript", "CSS"],
  },
  generatedAt: "2026-12-05T10:00:00.000Z",
});

/** Loosely typed view of the fixture so cases can inject malformed values. */
type Loose = Record<string, unknown>;

const mutated = (mutate: (analysis: Loose) => void): Loose => {
  const analysis = makeValid() as unknown as Loose;
  mutate(analysis);
  return analysis;
};

const firstRepo = (analysis: Loose): Loose =>
  (analysis.repositoryAnalyses as Loose[])[0];

const techStack = (analysis: Loose): Loose => analysis.techStack as Loose;

const scores = (analysis: Loose): Loose => analysis.contributionScores as Loose;

/* ------------------------------------------------------------------ */
/*  Rejected input                                                     */
/* ------------------------------------------------------------------ */

interface InvalidCase {
  name: string;
  value: unknown;
  path: string;
  reason: string;
}

const INVALID_CASES: InvalidCase[] = [
  /* ---- the analysis itself ---- */
  {
    name: "a string instead of an object",
    value: "nope",
    path: "analysis",
    reason: "must be an object",
  },
  {
    name: "null",
    value: null,
    path: "analysis",
    reason: "must be an object",
  },
  {
    name: "an array",
    value: [],
    path: "analysis",
    reason: "must be an object",
  },
  {
    name: "an empty object",
    value: {},
    path: "techStack",
    reason: "must be an object",
  },

  /* ---- techStack ---- */
  {
    name: "the issue #4351 payload: empty nested objects",
    value: {
      repositoryAnalyses: [],
      domains: [],
      techStack: {},
      contributionScores: {},
    },
    path: "techStack.languages",
    reason: "must be an array",
  },
  {
    name: "techStack missing",
    value: mutated((a) => delete a.techStack),
    path: "techStack",
    reason: "must be an object",
  },
  {
    name: "techStack as an array",
    value: mutated((a) => {
      a.techStack = [];
    }),
    path: "techStack",
    reason: "must be an object",
  },
  {
    name: "techStack.languages as an object",
    value: mutated((a) => {
      techStack(a).languages = {};
    }),
    path: "techStack.languages",
    reason: "must be an array",
  },
  {
    name: "techStack.frameworks missing",
    value: mutated((a) => delete techStack(a).frameworks),
    path: "techStack.frameworks",
    reason: "must be an array",
  },
  {
    name: "techStack.tools missing",
    value: mutated((a) => delete techStack(a).tools),
    path: "techStack.tools",
    reason: "must be an array",
  },
  {
    name: "a tech entry that is a bare string",
    value: mutated((a) => {
      techStack(a).languages = ["TypeScript"];
    }),
    path: "techStack.languages[0]",
    reason: "must be an object",
  },
  {
    name: "a tech entry with no name",
    value: mutated((a) => {
      delete (techStack(a).languages as Loose[])[0].name;
    }),
    path: "techStack.languages[0].name",
    reason: "must be a string",
  },
  {
    name: "a tech entry with an unknown confidence",
    value: mutated((a) => {
      (techStack(a).languages as Loose[])[0].confidence = "certain";
    }),
    path: "techStack.languages[0].confidence",
    reason: "must be one of the known confidence levels",
  },
  {
    name: "a tech entry with an unknown source",
    value: mutated((a) => {
      (techStack(a).frameworks as Loose[])[0].source = "vibes";
    }),
    path: "techStack.frameworks[0].source",
    reason: "must be one of the known detection sources",
  },
  {
    name: "a tech entry with negative occurrences",
    value: mutated((a) => {
      (techStack(a).tools as Loose[])[0].occurrences = -1;
    }),
    path: "techStack.tools[0].occurrences",
    reason: "must not be negative",
  },
  {
    name: "a tech entry with a string occurrence count",
    value: mutated((a) => {
      (techStack(a).languages as Loose[])[0].occurrences = "4";
    }),
    path: "techStack.languages[0].occurrences",
    reason: "must be a finite number",
  },

  /* ---- domains ---- */
  {
    name: "domains missing",
    value: mutated((a) => delete a.domains),
    path: "domains",
    reason: "must be an array",
  },
  {
    name: "a domain entry that is null",
    value: mutated((a) => {
      a.domains = [null];
    }),
    path: "domains[0]",
    reason: "must be an object",
  },
  {
    name: "an unknown domain name",
    value: mutated((a) => {
      (a.domains as Loose[])[0].domain = "Blockchain";
    }),
    path: "domains[0].domain",
    reason: "must be one of the known engineering domains",
  },
  {
    name: "a domain score above 100",
    value: mutated((a) => {
      (a.domains as Loose[])[0].score = 101;
    }),
    path: "domains[0].score",
    reason: "must be between 0 and 100",
  },
  {
    name: "a negative domain score",
    value: mutated((a) => {
      (a.domains as Loose[])[0].score = -5;
    }),
    path: "domains[0].score",
    reason: "must not be negative",
  },
  {
    name: "domain evidence that is not an array",
    value: mutated((a) => {
      (a.domains as Loose[])[0].evidence = "Tech: React";
    }),
    path: "domains[0].evidence",
    reason: "must be an array",
  },
  {
    name: "a non-string domain evidence entry",
    value: mutated((a) => {
      (a.domains as Loose[])[0].evidence = [42];
    }),
    path: "domains[0].evidence[0]",
    reason: "must be a string",
  },

  /* ---- primaryDomain ---- */
  {
    name: "primaryDomain missing",
    value: mutated((a) => delete a.primaryDomain),
    path: "primaryDomain",
    reason: "must be one of the known engineering domains",
  },
  {
    name: "an unknown primaryDomain",
    value: mutated((a) => {
      a.primaryDomain = "Fullstack";
    }),
    path: "primaryDomain",
    reason: "must be one of the known engineering domains",
  },

  /* ---- repositoryAnalyses ---- */
  {
    name: "repositoryAnalyses missing",
    value: mutated((a) => delete a.repositoryAnalyses),
    path: "repositoryAnalyses",
    reason: "must be an array",
  },
  {
    name: "repositoryAnalyses as an object",
    value: mutated((a) => {
      a.repositoryAnalyses = {};
    }),
    path: "repositoryAnalyses",
    reason: "must be an array",
  },
  {
    name: "a repository entry that is null",
    value: mutated((a) => {
      a.repositoryAnalyses = [null];
    }),
    path: "repositoryAnalyses[0]",
    reason: "must be an object",
  },
  {
    name: "a repository with no name",
    value: mutated((a) => delete firstRepo(a).name),
    path: "repositoryAnalyses[0].name",
    reason: "must be a string",
  },
  {
    name: "a repository with no url",
    value: mutated((a) => delete firstRepo(a).url),
    path: "repositoryAnalyses[0].url",
    reason: "must be a string",
  },
  {
    name: "a numeric repository description",
    value: mutated((a) => {
      firstRepo(a).description = 7;
    }),
    path: "repositoryAnalyses[0].description",
    reason: "must be a string",
  },
  {
    name: "an unknown detected domain",
    value: mutated((a) => {
      firstRepo(a).detectedDomains = ["Frontend", "Quantum"];
    }),
    path: "repositoryAnalyses[0].detectedDomains[1]",
    reason: "must be one of the known engineering domains",
  },
  {
    name: "repository languages that are not an array",
    value: mutated((a) => {
      firstRepo(a).languages = "TypeScript";
    }),
    path: "repositoryAnalyses[0].languages",
    reason: "must be an array",
  },
  {
    name: "repository topics missing",
    value: mutated((a) => delete firstRepo(a).topics),
    path: "repositoryAnalyses[0].topics",
    reason: "must be an array",
  },
  {
    name: "an unknown complexity level",
    value: mutated((a) => {
      firstRepo(a).complexity = "extreme";
    }),
    path: "repositoryAnalyses[0].complexity",
    reason: "must be one of the known complexity levels",
  },
  {
    name: "a negative merged-PR count",
    value: mutated((a) => {
      firstRepo(a).prsMerged = -3;
    }),
    path: "repositoryAnalyses[0].prsMerged",
    reason: "must not be negative",
  },
  {
    name: "a null additions total",
    value: mutated((a) => {
      firstRepo(a).totalAdditions = null;
    }),
    path: "repositoryAnalyses[0].totalAdditions",
    reason: "must be a finite number",
  },
  {
    name: "relevanceByRole missing",
    value: mutated((a) => delete firstRepo(a).relevanceByRole),
    path: "repositoryAnalyses[0].relevanceByRole",
    reason: "must be an object",
  },
  {
    name: "relevanceByRole as an array",
    value: mutated((a) => {
      firstRepo(a).relevanceByRole = [90];
    }),
    path: "repositoryAnalyses[0].relevanceByRole",
    reason: "must be an object",
  },
  {
    name: "a non-numeric relevance score",
    value: mutated((a) => {
      firstRepo(a).relevanceByRole = { [ROLE]: "high" };
    }),
    path: "repositoryAnalyses[0].relevanceByRole",
    reason: "must map each role to a number between 0 and 100",
  },
  {
    name: "a relevance score above 100",
    value: mutated((a) => {
      firstRepo(a).relevanceByRole = { [ROLE]: 140 };
    }),
    path: "repositoryAnalyses[0].relevanceByRole",
    reason: "must map each role to a number between 0 and 100",
  },
  {
    name: "contributionHighlights that are not an array",
    value: mutated((a) => {
      firstRepo(a).contributionHighlights = "Added the heatmap";
    }),
    path: "repositoryAnalyses[0].contributionHighlights",
    reason: "must be an array",
  },
  {
    name: "a non-string contribution highlight",
    value: mutated((a) => {
      firstRepo(a).contributionHighlights = [{ text: "Added the heatmap" }];
    }),
    path: "repositoryAnalyses[0].contributionHighlights[0]",
    reason: "must be a string",
  },

  /* ---- contributionScores ---- */
  {
    name: "contributionScores missing",
    value: mutated((a) => delete a.contributionScores),
    path: "contributionScores",
    reason: "must be an object",
  },
  {
    name: "contributionScores as an empty object",
    value: mutated((a) => {
      a.contributionScores = {};
    }),
    path: "contributionScores.totalPRsMerged",
    reason: "must be a finite number",
  },
  {
    name: "a missing commit total",
    value: mutated((a) => delete scores(a).totalCommits),
    path: "contributionScores.totalCommits",
    reason: "must be a finite number",
  },
  {
    name: "a negative average PR size",
    value: mutated((a) => {
      scores(a).avgPRSize = -1;
    }),
    path: "contributionScores.avgPRSize",
    reason: "must not be negative",
  },
  {
    name: "topLanguages missing",
    value: mutated((a) => delete scores(a).topLanguages),
    path: "contributionScores.topLanguages",
    reason: "must be an array",
  },
  {
    name: "topLanguages as a comma-joined string",
    value: mutated((a) => {
      scores(a).topLanguages = "TypeScript,CSS";
    }),
    path: "contributionScores.topLanguages",
    reason: "must be an array",
  },
  {
    name: "a non-string entry in topLanguages",
    value: mutated((a) => {
      scores(a).topLanguages = ["TypeScript", null];
    }),
    path: "contributionScores.topLanguages[1]",
    reason: "must be a string",
  },

  /* ---- generatedAt ---- */
  {
    name: "generatedAt missing",
    value: mutated((a) => delete a.generatedAt),
    path: "generatedAt",
    reason: "must be a string",
  },

  /* ---- size caps ---- */
  {
    name: "more repository analyses than the scan can produce",
    value: mutated((a) => {
      const repo = firstRepo(a);
      a.repositoryAnalyses = Array.from({ length: 501 }, () => repo);
    }),
    path: "repositoryAnalyses",
    reason: "must have at most 500 entries",
  },
  {
    name: "more top languages than the classifier keeps",
    value: mutated((a) => {
      scores(a).topLanguages = Array.from({ length: 51 }, (_, i) => `L${i}`);
    }),
    path: "contributionScores.topLanguages",
    reason: "must have at most 50 entries",
  },
  {
    name: "more role keys than any role list needs",
    value: mutated((a) => {
      const relevanceByRole: Record<string, number> = {};
      for (let i = 0; i < 201; i++) relevanceByRole[`Role ${i}`] = 50;
      firstRepo(a).relevanceByRole = relevanceByRole;
    }),
    path: "repositoryAnalyses[0].relevanceByRole",
    reason: "must have at most 200 entries",
  },
  {
    name: "an oversized string",
    value: mutated((a) => {
      firstRepo(a).name = "a".repeat(4001);
    }),
    path: "repositoryAnalyses[0].name",
    reason: "must be at most 4000 characters",
  },
];

describe("validateClassification — rejected input", () => {
  it.each(INVALID_CASES)("rejects $name", ({ value, path, reason }) => {
    const result = validateClassification(value);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.path).toBe(path);
    expect(result.reason).toBe(reason);
  });
});

/**
 * NaN and Infinity do not survive JSON transport, so they can only reach the
 * validator through a direct call. They are still rejected.
 */
describe("validateClassification — non-finite numbers", () => {
  const NON_FINITE_CASES: InvalidCase[] = [
    {
      name: "NaN as the average PR size",
      value: mutated((a) => {
        scores(a).avgPRSize = Number.NaN;
      }),
      path: "contributionScores.avgPRSize",
      reason: "must be a finite number",
    },
    {
      name: "Infinity as the commit total",
      value: mutated((a) => {
        scores(a).totalCommits = Number.POSITIVE_INFINITY;
      }),
      path: "contributionScores.totalCommits",
      reason: "must be a finite number",
    },
    {
      name: "NaN as a domain score",
      value: mutated((a) => {
        (a.domains as Loose[])[0].score = Number.NaN;
      }),
      path: "domains[0].score",
      reason: "must be a finite number",
    },
    {
      name: "NaN as a role relevance score",
      value: mutated((a) => {
        firstRepo(a).relevanceByRole = { [ROLE]: Number.NaN };
      }),
      path: "repositoryAnalyses[0].relevanceByRole",
      reason: "must map each role to a number between 0 and 100",
    },
    {
      name: "-Infinity as an occurrence count",
      value: mutated((a) => {
        (techStack(a).languages as Loose[])[0].occurrences =
          Number.NEGATIVE_INFINITY;
      }),
      path: "techStack.languages[0].occurrences",
      reason: "must be a finite number",
    },
  ];

  it.each(NON_FINITE_CASES)("rejects $name", ({ value, path, reason }) => {
    const result = validateClassification(value);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.path).toBe(path);
    expect(result.reason).toBe(reason);
  });
});

describe("validateClassification — reported failures", () => {
  it("never echoes a submitted value back", () => {
    const result = validateClassification(
      mutated((a) => {
        firstRepo(a).complexity = "secret-internal-project";
      })
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(`${result.path} ${result.reason}`).not.toContain(
      "secret-internal-project"
    );
  });

  it("rethrows an unexpected error instead of reporting it as invalid input", () => {
    // JSON.parse never produces getters, so this cannot come from a request
    // body. It pins the contract that a real bug is not masked as a 400.
    const exploding = {
      get techStack(): never {
        throw new RangeError("boom");
      },
    };

    expect(() => validateClassification(exploding)).toThrow(RangeError);
  });

  it("reports the first offending field when several are malformed", () => {
    const result = validateClassification({
      techStack: {},
      domains: "nope",
      primaryDomain: 1,
      repositoryAnalyses: "nope",
      contributionScores: "nope",
      generatedAt: 0,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.path).toBe("techStack.languages");
  });
});

/* ------------------------------------------------------------------ */
/*  Accepted input                                                     */
/* ------------------------------------------------------------------ */

interface ValidCase {
  name: string;
  value: unknown;
}

/** A user with no qualifying activity at all, as the classifier emits it. */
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
  generatedAt: "2026-12-05T10:00:00.000Z",
};

const VALID_CASES: ValidCase[] = [
  { name: "a complete analysis", value: makeValid() },
  { name: "a zero-activity user", value: ZERO_ACTIVITY },
  {
    name: "a null repository description",
    value: mutated((a) => {
      firstRepo(a).description = null;
    }),
  },
  {
    name: "a repository with no contributionHighlights key",
    value: mutated((a) => delete firstRepo(a).contributionHighlights),
  },
  {
    name: "a null contributionHighlights",
    value: mutated((a) => {
      firstRepo(a).contributionHighlights = null;
    }),
  },
  {
    name: "empty nested arrays",
    value: mutated((a) => {
      firstRepo(a).detectedDomains = [];
      firstRepo(a).languages = [];
      firstRepo(a).topics = [];
      firstRepo(a).contributionHighlights = [];
      (a.domains as Loose[])[0].evidence = [];
    }),
  },
  {
    name: "an empty relevanceByRole map",
    value: mutated((a) => {
      firstRepo(a).relevanceByRole = {};
    }),
  },
  {
    name: "custom role keys",
    value: mutated((a) => {
      firstRepo(a).relevanceByRole = {
        "Developer Advocate": 55,
        "Site Reliability Engineer": 0,
      };
    }),
  },
  {
    name: "scores at both ends of the 0-100 range",
    value: mutated((a) => {
      (a.domains as Loose[])[0].score = 0;
      firstRepo(a).relevanceByRole = { [ROLE]: 100 };
    }),
  },
  {
    name: "zero counts throughout",
    value: mutated((a) => {
      firstRepo(a).prsMerged = 0;
      firstRepo(a).totalAdditions = 0;
      firstRepo(a).totalDeletions = 0;
      (techStack(a).languages as Loose[])[0].occurrences = 0;
    }),
  },
  {
    // The client copy may be an older cached row, so numeric shape is not
    // pinned to the integers today's classifier happens to produce.
    name: "a fractional average PR size",
    value: mutated((a) => {
      scores(a).avgPRSize = 130.5;
    }),
  },
  {
    name: "extra unknown keys",
    value: mutated((a) => {
      a.schemaVersion = 3;
      firstRepo(a).stargazerCount = 12;
      scores(a).totalForks = 4;
    }),
  },
  {
    name: "every enum member",
    value: mutated((a) => {
      firstRepo(a).detectedDomains = [
        "Frontend",
        "Backend",
        "AI_ML",
        "DevOps",
        "DataScience",
        "Security",
        "Mobile",
        "Systems",
        "FullStack",
      ];
      techStack(a).languages = [
        { name: "a", confidence: "high", source: "language", occurrences: 1 },
        { name: "b", confidence: "medium", source: "topic", occurrences: 1 },
        { name: "c", confidence: "low", source: "file_path", occurrences: 1 },
        { name: "d", confidence: "high", source: "pr_content", occurrences: 1 },
        {
          name: "e",
          confidence: "high",
          source: "commit_message",
          occurrences: 1,
        },
      ];
    }),
  },
];

describe("validateClassification — accepted input", () => {
  it.each(VALID_CASES)("accepts $name", ({ value }) => {
    const result = validateClassification(value);

    expect(result.ok).toBe(true);
  });

  it("returns a normalised copy with only known fields", () => {
    const result = validateClassification(
      mutated((a) => {
        a.schemaVersion = 3;
        firstRepo(a).stargazerCount = 12;
      })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).not.toHaveProperty("schemaVersion");
    expect(result.value.repositoryAnalyses[0]).not.toHaveProperty(
      "stargazerCount"
    );
    // Everything the generator reads survives untouched.
    expect(result.value).toMatchObject({
      primaryDomain: "Frontend",
      generatedAt: "2026-12-05T10:00:00.000Z",
    });
    expect(result.value.contributionScores.topLanguages).toEqual([
      "TypeScript",
      "CSS",
    ]);
    expect(result.value.repositoryAnalyses[0].relevanceByRole).toEqual({
      [ROLE]: 90,
      "Frontend Developer": 100,
    });
  });

  it("does not mutate its input", () => {
    const value = makeValid();
    const before = JSON.stringify(value);

    validateClassification(value);

    expect(JSON.stringify(value)).toBe(before);
  });
});

/* ------------------------------------------------------------------ */
/*  Real classifier output                                             */
/* ------------------------------------------------------------------ */

const makePR = (overrides: Partial<PullRequestData> = {}): PullRequestData => ({
  title: "Add feature",
  body: null,
  additions: 120,
  deletions: 14,
  changedFiles: 6,
  labels: ["enhancement"],
  state: "MERGED",
  mergedAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const makeCommit = (overrides: Partial<CommitData> = {}): CommitData => ({
  message: "fix: tighten the dashboard query",
  committedDate: "2026-01-01T00:00:00.000Z",
  additions: 20,
  deletions: 3,
  ...overrides,
});

const makeRepo = (overrides: Partial<RepositoryData> = {}): RepositoryData => ({
  name: "my-repo",
  nameWithOwner: "owner/my-repo",
  description: null,
  url: "https://github.com/owner/my-repo",
  stargazerCount: 3,
  forkCount: 1,
  isForked: false,
  languages: [],
  topics: [],
  pullRequests: [],
  commits: [],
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
    totalCommitContributions: 40,
    totalPullRequestContributions: 9,
    totalIssueContributions: 5,
    totalPullRequestReviewContributions: 7,
    totalContributions: 61,
  },
  fetchedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

/** What the browser actually sends back: the analysis after JSON transport. */
const overTheWire = (analysis: ContributionClassification): unknown =>
  JSON.parse(JSON.stringify(analysis));

describe("validateClassification — real classifier pipeline", () => {
  it("accepts a rich classification exactly as the client sends it", () => {
    const analysis = classifyContributions(
      makeContributionData({
        repositories: [
          makeRepo({
            name: "web-dashboard",
            nameWithOwner: "octocat/web-dashboard",
            description: "Next.js analytics dashboard",
            languages: ["TypeScript", "CSS"],
            languageShares: { TypeScript: 0.82, CSS: 0.18 },
            topics: ["react", "nextjs", "tailwind"],
            stargazerCount: 42,
            forkCount: 9,
            pullRequests: [
              makePR(),
              makePR({ additions: 900, deletions: 120 }),
              makePR({ state: "OPEN", mergedAt: null }),
            ],
            commits: [makeCommit(), makeCommit({ additions: 400 })],
            commitCount: 180,
          }),
          makeRepo({
            name: "ml-pipeline",
            nameWithOwner: "octocat/ml-pipeline",
            description: null,
            languages: ["Python"],
            topics: ["pytorch", "machine-learning", "kubernetes"],
            pullRequests: [makePR({ additions: 40, deletions: 2 })],
            commits: [makeCommit()],
          }),
          makeRepo({
            name: "forked-tool",
            nameWithOwner: "octocat/forked-tool",
            isForked: true,
            languages: ["Go"],
            topics: ["docker", "terraform"],
            commits: [makeCommit()],
          }),
        ],
      })
    );

    const result = validateClassification(overTheWire(analysis));

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error(
        `real classifier output rejected: ${result.path} ${result.reason}`
      );
    }
    // Guard against the fixture accidentally degenerating into empty data.
    expect(result.value.repositoryAnalyses).toHaveLength(3);
    expect(result.value.techStack.languages.length).toBeGreaterThan(0);
    expect(result.value.domains.length).toBeGreaterThan(0);
  });

  it("accepts the classification of a user with no repositories", () => {
    const analysis = classifyContributions(makeContributionData());

    const result = validateClassification(overTheWire(analysis));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.primaryDomain).toBe("FullStack");
    expect(result.value.repositoryAnalyses).toEqual([]);
  });

  it("accepts a classification whose repositories have no activity", () => {
    const analysis = classifyContributions(
      makeContributionData({
        contributionStats: {
          totalCommitContributions: 0,
          totalPullRequestContributions: 0,
          totalIssueContributions: 0,
          totalPullRequestReviewContributions: 0,
          totalContributions: 0,
        },
        repositories: [makeRepo({ stargazerCount: 0, forkCount: 0 })],
      })
    );

    const result = validateClassification(overTheWire(analysis));

    expect(result.ok).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/*  isClassification                                                   */
/* ------------------------------------------------------------------ */

describe("isClassification", () => {
  it("accepts a complete analysis", () => {
    expect(isClassification(makeValid())).toBe(true);
  });

  it("still accepts a top-level-only payload, which is why the deep validator exists", () => {
    const shallowOnly = {
      repositoryAnalyses: [],
      domains: [],
      techStack: {},
      contributionScores: {},
    };

    expect(isClassification(shallowOnly)).toBe(true);
    expect(validateClassification(shallowOnly).ok).toBe(false);
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "nope"],
    ["an empty object", {}],
    [
      "a missing repositoryAnalyses array",
      { ...makeValid(), repositoryAnalyses: undefined },
    ],
    ["a non-array domains field", { ...makeValid(), domains: {} }],
    ["a missing techStack", { ...makeValid(), techStack: undefined }],
    [
      "a missing contributionScores",
      { ...makeValid(), contributionScores: undefined },
    ],
  ])("rejects %s", (_name, value) => {
    expect(isClassification(value)).toBe(false);
  });
});
