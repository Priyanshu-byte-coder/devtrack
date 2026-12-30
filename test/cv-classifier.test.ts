import { describe, it, expect } from "vitest";
import {
  detectTechnologies,
  mentionsTech,
  mapToDomains,
  scoreContributions,
  analyzeRepository,
  classifyContributions,
  filterByRole,
} from "@/lib/cv/cv-classifier";
import type {
  RepositoryData,
  PullRequestData,
  CommitData,
  GitHubContributionData,
  ContributionClassification,
  TechStack,
} from "@/types/cv-types";

/* ------------------------------------------------------------------ */
/*  Fixture builders                                                   */
/* ------------------------------------------------------------------ */

const makePR = (overrides: Partial<PullRequestData> = {}): PullRequestData => ({
  title: "Add feature",
  body: null,
  additions: 0,
  deletions: 0,
  changedFiles: 0,
  labels: [],
  state: "MERGED",
  mergedAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const makeCommit = (overrides: Partial<CommitData> = {}): CommitData => ({
  message: "fix: update code",
  committedDate: "2026-01-01T00:00:00.000Z",
  additions: 0,
  deletions: 0,
  ...overrides,
});

const makeRepo = (overrides: Partial<RepositoryData> = {}): RepositoryData => ({
  name: "my-repo",
  nameWithOwner: "owner/my-repo",
  description: null,
  url: "https://github.com/owner/my-repo",
  stargazerCount: 0,
  forkCount: 0,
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
    totalCommitContributions: 0,
    totalPullRequestContributions: 0,
    totalIssueContributions: 0,
    totalPullRequestReviewContributions: 0,
    totalContributions: 0,
  },
  fetchedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const emptyTechStack: TechStack = { languages: [], frameworks: [], tools: [] };

const makeClassification = (
  overrides: Partial<ContributionClassification> = {}
): ContributionClassification => ({
  techStack: emptyTechStack,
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
  generatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

/* ------------------------------------------------------------------ */
/*  detectTechnologies                                                 */
/* ------------------------------------------------------------------ */

describe("detectTechnologies", () => {
  it("keeps data science libraries separate from programming languages", () => {
    const repo = makeRepo({
      languages: ["Python"],
      topics: ["pandas", "numpy", "opencv"],
    });
    const stack = detectTechnologies([repo]);
    expect(stack.languages.map((item) => item.name)).toEqual(["Python"]);
    expect(stack.frameworks.map((item) => item.name).sort()).toEqual([
      "NumPy",
      "OpenCV",
      "Pandas",
    ]);

    const topicOnlyStack = detectTechnologies([
      makeRepo({ topics: ["pandas", "numpy", "opencv"] }),
    ]);
    expect(topicOnlyStack.languages).toEqual([]);
    expect(topicOnlyStack.frameworks.map((item) => item.name).sort()).toEqual([
      "NumPy",
      "OpenCV",
      "Pandas",
    ]);
  });

  it("matches GitHub topic aliases to canonical technology names", () => {
    const repo = makeRepo({
      topics: [
        "nextjs",
        "nodejs",
        "tailwindcss",
        "github-actions",
        "typescript",
      ],
    });

    const stack = detectTechnologies([repo]);
    const names = [...stack.languages, ...stack.frameworks, ...stack.tools].map(
      (item) => item.name
    );

    expect(names).toEqual(
      expect.arrayContaining([
        "Next.js",
        "Node.js",
        "Tailwind",
        "GitHub Actions",
        "TypeScript",
      ])
    );
  });

  it("maps common topic shorthands for C++ and C#", () => {
    const stack = detectTechnologies([makeRepo({ topics: ["cpp", "csharp"] })]);
    const names = [...stack.languages, ...stack.frameworks, ...stack.tools].map(
      (item) => item.name
    );

    expect(names).toEqual(expect.arrayContaining(["C++", "C#"]));
  });

  it("does not match topic substrings as technologies", () => {
    const stack = detectTechnologies([
      makeRepo({ topics: ["nextjs-tutorial", "my-node-project"] }),
    ]);
    const names = [...stack.languages, ...stack.frameworks, ...stack.tools].map(
      (item) => item.name
    );

    expect(names).not.toContain("Next.js");
    expect(names).not.toContain("Node.js");
  });

  it("ignores topics that collide with Object prototype keys", () => {
    const stack = detectTechnologies([
      makeRepo({ topics: ["constructor", "__proto__", "hasOwnProperty"] }),
    ]);

    expect(stack).toEqual(emptyTechStack);
  });

  it("returns empty buckets for no repositories", () => {
    const result = detectTechnologies([]);
    expect(result).toEqual(emptyTechStack);
  });

  it("buckets languages, frameworks, and tools correctly", () => {
    const repo = makeRepo({ languages: ["TypeScript", "React", "Docker"] });
    const result = detectTechnologies([repo]);

    expect(result.languages.map((t) => t.name)).toContain("TypeScript");
    expect(result.frameworks.map((t) => t.name)).toContain("React");
    expect(result.tools.map((t) => t.name)).toContain("Docker");
  });

  it("sums occurrences for the same technology found across signals", () => {
    const repo = makeRepo({
      languages: ["TypeScript"],
      topics: ["typescript"],
      pullRequests: [makePR({ title: "Migrate to TypeScript" })],
    });
    const result = detectTechnologies([repo]);

    const ts = result.languages.find((t) => t.name === "TypeScript");
    expect(ts).toBeDefined();
    // language (1) + topic (1) + PR title mention (1) = 3
    expect(ts?.occurrences).toBe(3);
  });

  it("upgrades confidence to the highest seen for a technology", () => {
    const repo = makeRepo({
      // commit_message signal gives "low" confidence
      commits: [makeCommit({ message: "chore: bump Docker version" })],
      // language signal gives "high" confidence
      languages: ["Docker"],
    });
    const result = detectTechnologies([repo]);

    const docker = result.tools.find((t) => t.name === "Docker");
    expect(docker?.confidence).toBe("high");
  });

  it("sorts each bucket by occurrences descending", () => {
    const repo = makeRepo({
      languages: ["TypeScript", "Python"],
      topics: ["typescript"],
    });
    const result = detectTechnologies([repo]);

    const names = result.languages.map((t) => t.name);
    const tsIndex = names.indexOf("TypeScript");
    const pyIndex = names.indexOf("Python");
    // TypeScript has 2 occurrences (language + topic), Python has 1
    expect(tsIndex).toBeLessThan(pyIndex);
  });

  it("detects technologies from PR body mentions with low confidence", () => {
    const repo = makeRepo({
      pullRequests: [
        makePR({ title: "Update deps", body: "Bumps Kubernetes config" }),
      ],
    });
    const result = detectTechnologies([repo]);

    const k8s = result.tools.find((t) => t.name === "Kubernetes");
    expect(k8s).toBeDefined();
    expect(k8s?.confidence).toBe("low");
    expect(k8s?.source).toBe("pr_content");
  });

  it("does not falsely match C, R, Go, Java, or CSS inside unrelated substrings", () => {
    const repo = makeRepo({
      languages: ["TypeScript"],
      pullRequests: [
        makePR({
          title: "fix: refactor card layout for JavaScript modules",
          body: "Updated MongoDB logo and styles.scss without touching Django",
        }),
      ],
      commits: [
        makeCommit({
          message: "chore: improve algorithm error reporting in readme",
        }),
      ],
    });
    const result = detectTechnologies([repo]);
    const allNames = [
      ...result.languages,
      ...result.frameworks,
      ...result.tools,
    ].map((t) => t.name);

    expect(allNames).toContain("TypeScript");
    expect(allNames).toContain("SCSS");
    expect(allNames).not.toContain("C");
    expect(allNames).not.toContain("R");
    expect(allNames).not.toContain("Go");
    expect(allNames).not.toContain("Java");
    expect(allNames).not.toContain("CSS");
  });

  it("distinguishes compound C variants from standalone C while matching valid tokens", () => {
    const cppRepo = makeRepo({
      commits: [
        makeCommit({ message: "feat: add C++, C#, and Objective-C bindings" }),
      ],
    });
    const cppNames = detectTechnologies([cppRepo]).languages.map((t) => t.name);
    expect(cppNames).toContain("C++");
    expect(cppNames).toContain("C#");
    expect(cppNames).toContain("Objective-C");
    expect(cppNames).not.toContain("C");

    const standaloneRepo = makeRepo({
      pullRequests: [
        makePR({
          title: "feat(React): update styles.css, main.c, and script.r",
          body: "Built Express.js service in Go and Next.js",
        }),
      ],
    });
    const standaloneResult = detectTechnologies([standaloneRepo]);
    const standaloneNames = [
      ...standaloneResult.languages,
      ...standaloneResult.frameworks,
      ...standaloneResult.tools,
    ].map((t) => t.name);

    expect(standaloneNames).toContain("React");
    expect(standaloneNames).toContain("CSS");
    // C, R and Go are too ambiguous in free text; they count only when
    // GitHub's linguist reports them (see "does not invent C, R, Rust...").
    expect(standaloneNames).not.toContain("C");
    expect(standaloneNames).not.toContain("R");
    expect(standaloneNames).not.toContain("Go");
    expect(standaloneNames).toContain("Express");
    expect(standaloneNames).toContain("Next.js");
  });
});

describe("detectTechnologies: false skills", () => {
  it("ignores every signal from forked repositories", () => {
    const fork = makeRepo({
      isForked: true,
      languages: ["R", "Python"],
      languageShares: { R: 0.6, Python: 0.4 },
      commits: [makeCommit({ message: "Port model to Kubernetes" })],
    });
    const result = detectTechnologies([fork]);
    expect(result).toEqual(emptyTechStack);
  });

  it("drops languages under the minimum byte share", () => {
    const repo = makeRepo({
      languages: ["Python", "Batchfile", "R"],
      languageShares: { Python: 0.97, Batchfile: 0.022, R: 0.00002 },
    });
    const names = detectTechnologies([repo]).languages.map((t) => t.name);
    expect(names).toEqual(["Python"]);
  });

  it("sets language confidence from byte share", () => {
    const repo = makeRepo({
      languages: ["Java", "HTML", "CSS"],
      languageShares: { Java: 0.8, HTML: 0.15, CSS: 0.05 },
    });
    const byName = Object.fromEntries(
      detectTechnologies([repo]).languages.map((t) => [t.name, t.confidence])
    );
    expect(byName).toEqual({ Java: "high", HTML: "medium", CSS: "low" });
  });

  it("does not invent C, R, Rust or SQL from ordinary words", () => {
    const repo = makeRepo({
      commits: [
        makeCommit({
          message: "Increase trust score; read records from MySQL",
        }),
      ],
      pullRequests: [
        makePR({ title: "Refactor scraper", body: "Go to the docs" }),
      ],
    });
    const names = detectTechnologies([repo]).languages.map((t) => t.name);
    expect(names).not.toEqual(expect.arrayContaining(["C"]));
    expect(names).not.toContain("R");
    expect(names).not.toContain("Rust");
    expect(names).not.toContain("SQL");
    expect(names).not.toContain("Go");
  });

  it("files libraries such as Pandas outside the languages bucket", () => {
    const repo = makeRepo({ topics: ["pandas", "numpy"] });
    const result = detectTechnologies([repo]);
    expect(result.languages).toEqual([]);
    expect(result.frameworks.map((t) => t.name).sort()).toEqual([
      "NumPy",
      "Pandas",
    ]);
  });
});

describe("mentionsTech", () => {
  it("matches whole words only", () => {
    expect(mentionsTech("Rewrite in Rust", "Rust")).toBe(true);
    expect(mentionsTech("build trust", "Rust")).toBe(false);
    expect(mentionsTech("use MySQL", "SQL")).toBe(false);
    expect(mentionsTech("plain SQL query", "SQL")).toBe(true);
    expect(mentionsTech("JavaScript only", "Java")).toBe(false);
    expect(mentionsTech("port to C++", "C++")).toBe(true);
    expect(mentionsTech("upgrade Next.js", "Next.js")).toBe(true);
  });

  it("matches a version number stuck to the technology name", () => {
    expect(mentionsTech("port to C++17", "C++")).toBe(true);
    expect(mentionsTech("upgrade to C#12", "C#")).toBe(true);
    expect(mentionsTech("migrate to Java17", "Java")).toBe(true);
    expect(mentionsTech("Python3.11 scripts", "Python")).toBe(true);
    expect(mentionsTech("HTML5 canvas", "HTML")).toBe(true);
    // The version must end the token: a word glued on after it is not a match.
    expect(mentionsTech("Java17Script only", "Java")).toBe(false);
    expect(mentionsTech("Python3x scripts", "Python")).toBe(false);
  });

  it("never matches single-letter or common-word languages in text", () => {
    expect(mentionsTech("Written in C", "C")).toBe(false);
    expect(mentionsTech("R analysis", "R")).toBe(false);
    expect(mentionsTech("Go service", "Go")).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/*  mapToDomains                                                       */
/* ------------------------------------------------------------------ */

describe("mapToDomains", () => {
  it("returns an empty array when there is no signal at all", () => {
    const result = mapToDomains(emptyTechStack, []);
    expect(result).toEqual([]);
  });

  it("computes a Frontend score from direct tech matches", () => {
    const techStack = detectTechnologies([
      makeRepo({ languages: ["React", "TypeScript"] }),
    ]);
    const result = mapToDomains(techStack, [
      makeRepo({ languages: ["React", "TypeScript"] }),
    ]);

    const frontend = result.find((d) => d.domain === "Frontend");
    expect(frontend).toBeDefined();
    expect(frontend!.score).toBeGreaterThan(0);
  });

  it("adds keyword-match evidence when repo text contains domain keywords", () => {
    const repo = makeRepo({
      description: "A responsive frontend component library",
    });
    const techStack = detectTechnologies([repo]);
    const result = mapToDomains(techStack, [repo]);

    const frontend = result.find((d) => d.domain === "Frontend");
    expect(frontend).toBeDefined();
    expect(frontend!.evidence.some((e) => e.includes("keyword matches"))).toBe(
      true
    );
  });

  it("adds a synthetic FullStack domain when Frontend and Backend both exceed 30", () => {
    const repo = makeRepo({
      languages: ["React", "TypeScript", "CSS", "Node.js", "Express", "Python"],
      description:
        "A responsive frontend component ui layout design with rest api endpoint middleware server database",
    });
    const techStack = detectTechnologies([repo]);
    const result = mapToDomains(techStack, [repo]);

    const frontend = result.find((d) => d.domain === "Frontend");
    const backend = result.find((d) => d.domain === "Backend");
    const fullStack = result.find((d) => d.domain === "FullStack");

    expect(frontend!.score).toBeGreaterThan(30);
    expect(backend!.score).toBeGreaterThan(30);
    expect(fullStack).toBeDefined();
    expect(fullStack!.score).toBe(Math.min(frontend!.score, backend!.score));
  });

  it("does not add FullStack when only one of Frontend/Backend exceeds 30", () => {
    const repo = makeRepo({ languages: ["React", "TypeScript"] });
    const techStack = detectTechnologies([repo]);
    const result = mapToDomains(techStack, [repo]);

    const fullStack = result.find((d) => d.domain === "FullStack");
    expect(fullStack).toBeUndefined();
  });

  it("sorts domains by score descending", () => {
    const repo = makeRepo({
      languages: ["React", "TypeScript", "Node.js"],
    });
    const techStack = detectTechnologies([repo]);
    const result = mapToDomains(techStack, [repo]);

    for (let i = 1; i < result.length; i++) {
      expect(result[i - 1].score).toBeGreaterThanOrEqual(result[i].score);
    }
  });

  it("caps score at 100", () => {
    // Heavily saturate Frontend signal: all techs + lots of keyword hits + popularity
    const repo = makeRepo({
      languages: [
        "React",
        "Vue",
        "Angular",
        "TypeScript",
        "CSS",
        "Tailwind",
        "Next.js",
        "Svelte",
        "HTML",
        "SCSS",
        "Sass",
        "Webpack",
        "Vite",
      ],
      description:
        "component ui responsive frontend layout design css tailwind react vue angular svelte markup",
      stargazerCount: 1000,
      forkCount: 1000,
    });
    const techStack = detectTechnologies([repo]);
    const result = mapToDomains(techStack, [repo]);

    const frontend = result.find((d) => d.domain === "Frontend");
    expect(frontend!.score).toBeLessThanOrEqual(100);
  });

  it("does not inflate unrelated domains from substring collisions in prose", () => {
    const repo = makeRepo({
      languages: ["TypeScript", "React"],
      description:
        "Build test suite and apply snapshot mapping for rapid refactoring",
      stargazerCount: 50,
    });
    const techStack = detectTechnologies([repo]);
    const result = mapToDomains(techStack, [repo]);

    const systems = result.find((d) => d.domain === "Systems");
    const dataScience = result.find((d) => d.domain === "DataScience");
    const mobile = result.find((d) => d.domain === "Mobile");

    expect(systems).toBeUndefined();
    expect(dataScience).toBeUndefined();
    expect(mobile).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/*  scoreContributions                                                 */
/* ------------------------------------------------------------------ */

describe("scoreContributions", () => {
  it("returns all zeros for empty contribution data", () => {
    const result = scoreContributions(makeContributionData());
    expect(result).toEqual({
      totalPRsMerged: 0,
      totalCommits: 0,
      totalAdditions: 0,
      totalDeletions: 0,
      totalReposContributed: 0,
      totalIssues: 0,
      totalReviews: 0,
      avgPRSize: 0,
      topLanguages: [],
    });
  });

  it("sums merged PRs, commits, additions, and deletions across repos", () => {
    const data = makeContributionData({
      repositories: [
        makeRepo({
          pullRequests: [
            makePR({ state: "MERGED", additions: 10, deletions: 5 }),
            makePR({ state: "OPEN", additions: 100, deletions: 100 }), // not counted
          ],
          commits: [makeCommit({ additions: 3, deletions: 1 })],
        }),
        makeRepo({
          pullRequests: [
            makePR({ state: "MERGED", additions: 20, deletions: 0 }),
          ],
          commits: [],
        }),
      ],
    });

    const result = scoreContributions(data);

    expect(result.totalPRsMerged).toBe(2);
    expect(result.totalCommits).toBe(1);
    // additions: 10 (merged PR) + 3 (commit) + 20 (merged PR) = 33 (open PR excluded)
    expect(result.totalAdditions).toBe(33);
    // deletions: 5 + 1 + 0 = 6
    expect(result.totalDeletions).toBe(6);
    expect(result.totalReposContributed).toBe(2);
  });

  it("counts each repository's real commit count, not the 30-commit sample", () => {
    // The fetcher samples at most 30 commits per repository and keeps GitHub's
    // count of the user's commits as commitCount.
    const sample = (n: number) => Array.from({ length: n }, () => makeCommit());
    const data = makeContributionData({
      repositories: [
        makeRepo({ name: "a", commits: sample(30), commitCount: 400 }),
        makeRepo({ name: "b", commits: sample(30), commitCount: 120 }),
        makeRepo({ name: "c", commits: sample(12), commitCount: 12 }),
        // No count from GitHub: fall back to the sample.
        makeRepo({ name: "d", commits: sample(3) }),
      ],
    });

    expect(scoreContributions(data).totalCommits).toBe(535);
  });

  it("counts each repository's real merged PRs, not the 20-PR sample", () => {
    const sample = (n: number) =>
      Array.from({ length: n }, () => makePR({ additions: 10, deletions: 5 }));
    const busy = makeRepo({ pullRequests: sample(20), mergedPRCount: 189 });
    // No count from GitHub: fall back to the sample.
    const quiet = makeRepo({ name: "b", pullRequests: sample(3) });

    expect(
      scoreContributions(makeContributionData({ repositories: [busy, quiet] }))
    ).toMatchObject({
      totalPRsMerged: 192,
      // Only the sampled pull requests have a known size.
      totalAdditions: 230,
      avgPRSize: 15,
    });
    expect(analyzeRepository(busy)).toMatchObject({
      prsMerged: 189,
      totalAdditions: 200,
      partialLines: true,
    });
    expect(analyzeRepository(quiet)).toMatchObject({
      prsMerged: 3,
      partialLines: false,
    });
  });

  it("computes avgPRSize correctly from merged PRs only", () => {
    const data = makeContributionData({
      repositories: [
        makeRepo({
          pullRequests: [
            makePR({ state: "MERGED", additions: 10, deletions: 10 }), // size 20
            makePR({ state: "MERGED", additions: 30, deletions: 10 }), // size 40
            makePR({ state: "CLOSED", additions: 1000, deletions: 1000 }), // excluded
          ],
        }),
      ],
    });

    const result = scoreContributions(data);
    // (20 + 40) / 2 = 30
    expect(result.avgPRSize).toBe(30);
  });

  it("returns avgPRSize of 0 when there are no merged PRs", () => {
    const data = makeContributionData({
      repositories: [makeRepo({ pullRequests: [makePR({ state: "OPEN" })] })],
    });
    const result = scoreContributions(data);
    expect(result.avgPRSize).toBe(0);
  });

  it("returns topLanguages sorted by frequency across repos, capped at 5", () => {
    const data = makeContributionData({
      repositories: [
        makeRepo({ languages: ["TypeScript", "Python"] }),
        makeRepo({ languages: ["TypeScript", "Go"] }),
        makeRepo({
          languages: ["TypeScript", "Rust", "Java", "C#", "Ruby", "Elixir"],
        }),
      ],
    });

    const result = scoreContributions(data);

    expect(result.topLanguages[0]).toBe("TypeScript");
    expect(result.topLanguages.length).toBeLessThanOrEqual(5);
  });

  it("carries totalIssues and totalReviews through from contributionStats", () => {
    const data = makeContributionData({
      contributionStats: {
        totalCommitContributions: 0,
        totalPullRequestContributions: 0,
        totalIssueContributions: 7,
        totalPullRequestReviewContributions: 4,
        totalContributions: 11,
      },
    });

    const result = scoreContributions(data);
    expect(result.totalIssues).toBe(7);
    expect(result.totalReviews).toBe(4);
  });
});

/* ------------------------------------------------------------------ */
/*  analyzeRepository                                                  */
/* ------------------------------------------------------------------ */

describe("analyzeRepository", () => {
  it("drops languages below the minimum share", () => {
    const repo = makeRepo({
      languages: ["TypeScript", "CSS", "Shell", "Dockerfile"],
      languageShares: {
        TypeScript: 0.89,
        CSS: 0.08,
        Shell: 0.02,
        Dockerfile: 0.01,
      },
    });
    expect(analyzeRepository(repo).languages).toEqual(["TypeScript", "CSS"]);
    expect(
      analyzeRepository(makeRepo({ languages: ["Go"] })).languages
    ).toEqual(["Go"]);
  });

  it("classifies complexity as low for small repos", () => {
    const repo = makeRepo({
      pullRequests: [makePR({ state: "MERGED", additions: 50, deletions: 20 })],
    });
    const result = analyzeRepository(repo);
    expect(result.complexity).toBe("low");
  });

  it("classifies complexity as medium when lines changed exceed 1000", () => {
    const repo = makeRepo({
      pullRequests: [
        makePR({ state: "MERGED", additions: 800, deletions: 300 }),
      ],
    });
    const result = analyzeRepository(repo);
    expect(result.complexity).toBe("medium");
  });

  it("classifies complexity as medium when merged PR count exceeds 3", () => {
    const repo = makeRepo({
      pullRequests: Array.from({ length: 4 }, () =>
        makePR({ state: "MERGED", additions: 1, deletions: 1 })
      ),
    });
    const result = analyzeRepository(repo);
    expect(result.complexity).toBe("medium");
  });

  it("classifies complexity as high when lines changed exceed 5000", () => {
    const repo = makeRepo({
      pullRequests: [
        makePR({ state: "MERGED", additions: 4000, deletions: 2000 }),
      ],
    });
    const result = analyzeRepository(repo);
    expect(result.complexity).toBe("high");
  });

  it("classifies complexity as high when merged PR count exceeds 10", () => {
    const repo = makeRepo({
      pullRequests: Array.from({ length: 11 }, () =>
        makePR({ state: "MERGED", additions: 1, deletions: 1 })
      ),
    });
    const result = analyzeRepository(repo);
    expect(result.complexity).toBe("high");
  });

  it("rates a repository pushed to directly by its commit count, not its zero line count", () => {
    // Commits carry no line stats, so these repos report 0 lines changed.
    const result = (commitCount: number) =>
      analyzeRepository(makeRepo({ commits: [makeCommit()], commitCount }));
    expect(result(12).complexity).toBe("low");
    expect(result(41).complexity).toBe("medium");
    expect(result(151).complexity).toBe("high");
    expect(result(151).totalAdditions).toBe(0);
  });

  it("falls back to the fetched commits when commitCount is missing", () => {
    const repo = makeRepo({
      commits: Array.from({ length: 41 }, () => makeCommit()),
    });
    expect(analyzeRepository(repo).complexity).toBe("medium");
  });

  it("raises a repository with one small merged PR but a long direct-commit history", () => {
    const repo = makeRepo({
      pullRequests: [makePR({ state: "MERGED", additions: 30, deletions: 5 })],
      commitCount: 200,
    });
    expect(analyzeRepository(repo).complexity).toBe("high");
  });

  it("only counts merged PRs toward prsMerged", () => {
    const repo = makeRepo({
      pullRequests: [
        makePR({ state: "MERGED" }),
        makePR({ state: "OPEN" }),
        makePR({ state: "CLOSED" }),
      ],
    });
    const result = analyzeRepository(repo);
    expect(result.prsMerged).toBe(1);
  });

  it("populates detectedDomains for a repo with clear frontend signal", () => {
    const repo = makeRepo({
      languages: [
        "React",
        "Vue",
        "Angular",
        "TypeScript",
        "CSS",
        "Tailwind",
        "Next.js",
        "Svelte",
        "HTML",
        "SCSS",
      ],
      description: "component ui responsive frontend layout design",
    });
    const result = analyzeRepository(repo);
    expect(result.detectedDomains).toContain("Frontend");
  });

  it("computes relevanceByRole with all expected role keys", () => {
    const repo = makeRepo({ languages: ["React"] });
    const result = analyzeRepository(repo);

    expect(Object.keys(result.relevanceByRole)).toEqual(
      expect.arrayContaining([
        "Machine Learning Engineer",
        "Frontend Developer",
        "Backend Developer",
        "Full Stack Developer",
        "DevOps Engineer",
        "Data Analyst",
        "Mobile Developer",
        "Security Engineer",
      ])
    );
  });

  it("caps relevanceByRole scores at 100", () => {
    const repo = makeRepo({
      languages: [
        "React",
        "Vue",
        "Angular",
        "TypeScript",
        "CSS",
        "Tailwind",
        "Next.js",
        "Svelte",
        "HTML",
        "SCSS",
        "Sass",
        "Webpack",
        "Vite",
      ],
      description:
        "component ui responsive frontend layout design css tailwind react vue angular svelte markup",
      stargazerCount: 1000,
      forkCount: 1000,
    });
    const result = analyzeRepository(repo);
    expect(result.relevanceByRole["Frontend Developer"]).toBeLessThanOrEqual(
      100
    );
  });

  it("extracts contributionHighlights from merged PR titles prioritised by diff size", () => {
    const repo = makeRepo({
      pullRequests: [
        makePR({
          state: "MERGED",
          title: "Add pagination to notifications feed",
          additions: 40,
          deletions: 10,
        }),
        makePR({
          state: "OPEN",
          title: "Draft WIP notification redesign",
          additions: 500,
          deletions: 200,
        }),
        makePR({
          state: "MERGED",
          title: "Implement Redis rate limiter for API routes",
          additions: 300,
          deletions: 50,
        }),
        makePR({
          state: "CLOSED",
          title: "Abandoned experiment",
          additions: 100,
          deletions: 0,
        }),
      ],
    });

    const result = analyzeRepository(repo);
    expect(result.contributionHighlights).toEqual([
      "Implement Redis rate limiter for API routes",
      "Add pagination to notifications feed",
    ]);
  });

  it("extracts first-line commit summaries when PRs are absent", () => {
    const repo = makeRepo({
      commits: [
        makeCommit({
          message:
            "feat(auth): support PKCE flow for OAuth\n\nDetailed body explaining edge cases\nCo-authored-by: Bob <bob@example.com>",
        }),
        makeCommit({
          message: "fix(cache): avoid stale read after invalidation",
        }),
      ],
    });

    const result = analyzeRepository(repo);
    expect(result.contributionHighlights).toEqual([
      "feat(auth): support PKCE flow for OAuth",
      "fix(cache): avoid stale read after invalidation",
    ]);
  });

  it("filters merge-generated messages, trivial entries, and empty values", () => {
    const repo = makeRepo({
      pullRequests: [
        makePR({ state: "MERGED", title: "   " }),
        makePR({ state: "MERGED", title: "WIP" }),
        makePR({
          state: "MERGED",
          title: "Merge pull request #42 from user/branch",
        }),
        makePR({ state: "MERGED", title: "Build webhook retry queue" }),
      ],
      commits: [
        makeCommit({ message: "Merge branch 'main' into feature/webhooks" }),
        makeCommit({ message: "Merge remote-tracking branch 'origin/main'" }),
        makeCommit({ message: "fix: typo" }),
        makeCommit({ message: "update" }),
        makeCommit({ message: "Initial commit" }),
        makeCommit({ message: "Update README.md" }),
        makeCommit({ message: "Add dead-letter queue metrics" }),
      ],
    });

    const result = analyzeRepository(repo);
    expect(result.contributionHighlights).toEqual([
      "Build webhook retry queue",
      "Add dead-letter queue metrics",
    ]);
  });

  it("deduplicates contributionHighlights case-insensitively across PRs and commits", () => {
    const repo = makeRepo({
      pullRequests: [
        makePR({
          state: "MERGED",
          title: "Add GraphQL caching layer",
          additions: 120,
        }),
        makePR({
          state: "MERGED",
          title: "  add   graphql caching layer ",
          additions: 80,
        }),
      ],
      commits: [
        makeCommit({ message: "ADD GRAPHQL CACHING LAYER" }),
        makeCommit({ message: "Add unit tests for cache invalidation" }),
        makeCommit({ message: "add unit tests for cache invalidation" }),
      ],
    });

    const result = analyzeRepository(repo);
    expect(result.contributionHighlights).toEqual([
      "Add GraphQL caching layer",
      "Add unit tests for cache invalidation",
    ]);
  });

  it("enforces highlight item-count and character-budget limits", () => {
    const longTitle = "A".repeat(150);
    const repo = makeRepo({
      pullRequests: [
        makePR({ state: "MERGED", title: `${longTitle} 1`, additions: 700 }),
        makePR({
          state: "MERGED",
          title: `${"B".repeat(130)} 2`,
          additions: 600,
        }),
        makePR({
          state: "MERGED",
          title: `${"C".repeat(130)} 3`,
          additions: 500,
        }),
        makePR({
          state: "MERGED",
          title: `${"D".repeat(130)} 4`,
          additions: 400,
        }),
        makePR({
          state: "MERGED",
          title: `${"E".repeat(130)} 5`,
          additions: 300,
        }),
        makePR({
          state: "MERGED",
          title: `${"F".repeat(130)} 6`,
          additions: 200,
        }),
      ],
    });

    const result = analyzeRepository(repo);
    const highlights = result.contributionHighlights ?? [];
    expect(highlights.length).toBeLessThanOrEqual(5);
    expect(highlights.length).toBe(3);
    for (const h of highlights) {
      expect(h.length).toBeLessThanOrEqual(120);
      expect(h.endsWith("...")).toBe(true);
    }
    const totalChars = highlights.reduce((sum, h) => sum + h.length, 0);
    expect(totalChars).toBeLessThanOrEqual(400);

    const manyShortRepo = makeRepo({
      commits: Array.from({ length: 10 }, (_, i) =>
        makeCommit({ message: `Implement feature module ${i + 1}` })
      ),
    });
    const shortHighlights =
      analyzeRepository(manyShortRepo).contributionHighlights ?? [];
    expect(shortHighlights).toHaveLength(5);
  });

  it("returns empty contributionHighlights when PR and commit data are empty", () => {
    const result = analyzeRepository(makeRepo());
    expect(result.contributionHighlights).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/*  classifyContributions                                              */
/* ------------------------------------------------------------------ */

describe("classifyContributions", () => {
  it("produces a valid ContributionClassification with all required fields", () => {
    const data = makeContributionData({
      repositories: [
        makeRepo({
          languages: ["React", "TypeScript"],
          pullRequests: [
            makePR({ state: "MERGED", additions: 100, deletions: 20 }),
          ],
        }),
      ],
    });

    const result = classifyContributions(data);

    expect(result).toHaveProperty("techStack");
    expect(result).toHaveProperty("domains");
    expect(result).toHaveProperty("primaryDomain");
    expect(result).toHaveProperty("repositoryAnalyses");
    expect(result).toHaveProperty("contributionScores");
    expect(result).toHaveProperty("generatedAt");
    expect(result.repositoryAnalyses).toHaveLength(1);
    expect(typeof result.generatedAt).toBe("string");
  });

  it("falls back to FullStack as primaryDomain when no domains are detected", () => {
    const result = classifyContributions(makeContributionData());
    expect(result.primaryDomain).toBe("FullStack");
    expect(result.domains).toEqual([]);
  });

  it("sets primaryDomain to the highest-scoring detected domain", () => {
    const data = makeContributionData({
      repositories: [
        makeRepo({
          languages: ["React", "Vue", "Angular", "TypeScript"],
          description: "component ui responsive frontend layout design",
        }),
      ],
    });

    const result = classifyContributions(data);
    expect(result.primaryDomain).toBe(result.domains[0]?.domain);
  });
});

/* ------------------------------------------------------------------ */
/*  filterByRole                                                       */
/* ------------------------------------------------------------------ */

describe("filterByRole", () => {
  it.each(["Frontend Developer", "Full Stack Developer"])(
    "retains JavaScript-only repository evidence for %s",
    (role) => {
      const repo = makeRepo({ languages: ["JavaScript"] });
      const classification = classifyContributions(
        makeContributionData({ repositories: [repo] })
      );
      expect(
        classification.repositoryAnalyses[0].relevanceByRole[role]
      ).toBeGreaterThan(0);
      const result = filterByRole(classification, role);
      expect(result.repositoryAnalyses.map((item) => item.name)).toEqual([
        repo.name,
      ]);
      expect(result.techStack.languages.map((item) => item.name)).toEqual([
        "JavaScript",
      ]);
    }
  );

  it("returns the classification unchanged for an unrecognized role", () => {
    const classification = makeClassification({
      techStack: {
        languages: [
          {
            name: "React",
            confidence: "high",
            source: "language",
            occurrences: 1,
          },
        ],
        frameworks: [],
        tools: [],
      },
    });
    const result = filterByRole(classification, "Unknown Role");
    expect(result).toEqual(classification);
  });

  it("removes technologies not associated with the target role's domains", () => {
    const classification = makeClassification({
      techStack: {
        languages: [
          {
            name: "React",
            confidence: "high",
            source: "language",
            occurrences: 1,
          },
          {
            name: "Go",
            confidence: "high",
            source: "language",
            occurrences: 1,
          },
        ],
        frameworks: [],
        tools: [],
      },
    });

    const result = filterByRole(classification, "Frontend Developer");

    const names = result.techStack.languages.map((t) => t.name);
    expect(names).toContain("React");
    expect(names).not.toContain("Go");
  });

  it("removes repositories with zero relevance for the target role", () => {
    const classification = makeClassification({
      repositoryAnalyses: [
        {
          name: "frontend-repo",
          nameWithOwner: "owner/frontend-repo",
          url: "https://github.com/owner/frontend-repo",
          description: null,
          detectedDomains: ["Frontend"],
          languages: ["React"],
          topics: [],
          complexity: "low",
          prsMerged: 1,
          totalAdditions: 10,
          totalDeletions: 5,
          relevanceByRole: { "Frontend Developer": 40, "Backend Developer": 0 },
        },
        {
          name: "backend-only-repo",
          nameWithOwner: "owner/backend-only-repo",
          url: "https://github.com/owner/backend-only-repo",
          description: null,
          detectedDomains: ["Backend"],
          languages: ["Go"],
          topics: [],
          complexity: "low",
          prsMerged: 1,
          totalAdditions: 10,
          totalDeletions: 5,
          relevanceByRole: { "Frontend Developer": 0, "Backend Developer": 40 },
        },
      ],
    });

    const result = filterByRole(classification, "Frontend Developer");

    expect(result.repositoryAnalyses).toHaveLength(1);
    expect(result.repositoryAnalyses[0].name).toBe("frontend-repo");
  });

  it("sorts remaining repositories by role relevance descending", () => {
    const classification = makeClassification({
      repositoryAnalyses: [
        {
          name: "low-relevance",
          nameWithOwner: "owner/low-relevance",
          url: "https://github.com/owner/low-relevance",
          description: null,
          detectedDomains: [],
          languages: [],
          topics: [],
          complexity: "low",
          prsMerged: 1,
          totalAdditions: 10,
          totalDeletions: 5,
          relevanceByRole: { "Frontend Developer": 10 },
        },
        {
          name: "high-relevance",
          nameWithOwner: "owner/high-relevance",
          url: "https://github.com/owner/high-relevance",
          description: null,
          detectedDomains: [],
          languages: [],
          topics: [],
          complexity: "low",
          prsMerged: 1,
          totalAdditions: 10,
          totalDeletions: 5,
          relevanceByRole: { "Frontend Developer": 90 },
        },
      ],
    });

    const result = filterByRole(classification, "Frontend Developer");

    expect(result.repositoryAnalyses[0].name).toBe("high-relevance");
    expect(result.repositoryAnalyses[1].name).toBe("low-relevance");
  });

  it("preserves domains array unfiltered", () => {
    const classification = makeClassification({
      domains: [
        { domain: "Frontend", score: 80, evidence: [] },
        { domain: "Backend", score: 20, evidence: [] },
      ],
    });

    const result = filterByRole(classification, "Frontend Developer");
    expect(result.domains).toEqual(classification.domains);
  });
});

describe("linguist language names", () => {
  const notebookRepo = makeRepo({
    languages: ["Jupyter Notebook", "Python"],
    languageShares: { "Jupyter Notebook": 0.9, Python: 0.1 },
  });

  it("counts a Jupyter Notebook repo as Jupyter", () => {
    const result = detectTechnologies([notebookRepo]);
    const jupyter = result.tools.find((t) => t.name === "Jupyter");
    expect(jupyter?.confidence).toBe("high");
    expect(result.languages.map((t) => t.name)).not.toContain(
      "Jupyter Notebook"
    );
  });

  it("gives a notebook repo AI/ML and data-science credit", () => {
    const domains = mapToDomains(detectTechnologies([notebookRepo]), [
      notebookRepo,
    ]);
    const evidence = (d: string) =>
      domains.find((s) => s.domain === d)?.evidence ?? [];
    expect(evidence("AI_ML")).toContain("Tech: Jupyter");
    expect(evidence("DataScience")).toContain("Tech: Jupyter");
  });

  it("makes a notebook repo relevant to a Machine Learning Engineer role", () => {
    const notebooksOnly = makeRepo({
      languages: ["Jupyter Notebook"],
      languageShares: { "Jupyter Notebook": 1 },
    });
    const analysis = analyzeRepository(notebooksOnly);
    expect(
      analysis.relevanceByRole["Machine Learning Engineer"]
    ).toBeGreaterThan(0);
  });

  it("counts a Dockerfile as Docker", () => {
    const repo = makeRepo({
      languages: ["Go", "Dockerfile"],
      languageShares: { Go: 0.8, Dockerfile: 0.2 },
    });
    const result = detectTechnologies([repo]);
    expect(result.tools.map((t) => t.name)).toContain("Docker");
    expect(result.languages.map((t) => t.name)).not.toContain("Dockerfile");
  });
});
