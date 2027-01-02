import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  analyzeRepository,
  classifyContributions,
} from "@/lib/cv/cv-classifier";
import {
  cvBulletPointPrompt,
  cvProjectDescriptionPrompt,
} from "@/lib/cv/cv-prompts";
import type {
  ContributionClassification,
  RepositoryData,
} from "@/types/cv-types";

const mocks = vi.hoisted(() => ({
  groqChatCompletion: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));

import {
  cleanPlainText,
  generateResumeContent,
  safeParseJSON,
} from "@/lib/cv/cv-ai-generator";
import {
  isTemporaryFallback,
  markTemporaryFallback,
} from "@/lib/groq-response";

const role = "Full Stack Developer";

const classification: ContributionClassification = {
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 5,
      },
    ],
    frameworks: [],
    tools: [],
  },
  domains: [],
  primaryDomain: "FullStack",
  repositoryAnalyses: [
    {
      name: "demo",
      nameWithOwner: "owner/demo",
      url: "https://github.com/owner/demo",
      description: "A sample project",
      detectedDomains: ["FullStack"],
      languages: ["TypeScript"],
      topics: ["nextjs"],
      complexity: "medium",
      prsMerged: 3,
      totalAdditions: 350,
      totalDeletions: 40,
      relevanceByRole: { [role]: 90 },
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
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-01-01T00:00:00.000Z",
};

const trackerClassification: ContributionClassification = {
  ...classification,
  repositoryAnalyses: ["dev", "team"].map((owner) => ({
    ...classification.repositoryAnalyses[0],
    name: "tracker",
    nameWithOwner: `${owner}/tracker`,
    url: `https://github.com/${owner}/tracker`,
  })),
};

function modelReply(content: string, finishReason = "stop"): Response {
  return new Response(
    JSON.stringify({
      choices: [{ finish_reason: finishReason, message: { content } }],
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
}

function queueModelReplies(...contents: string[]) {
  for (const content of contents) {
    mocks.groqChatCompletion.mockResolvedValueOnce(modelReply(content));
  }
}

function queueProjectReply(projects: object[]) {
  queueModelReplies(
    JSON.stringify([{ text: "Built a typed API" }]),
    JSON.stringify(projects),
    "A full-stack engineer with experience building reliable TypeScript applications.",
    JSON.stringify({
      summary: "Experienced with typed web application development.",
      skills: [{ category: "Languages", skills: ["TypeScript"] }],
    })
  );
}

beforeEach(() => {
  mocks.groqChatCompletion.mockReset();
  vi.stubEnv("GROQ_API_KEY", "test-key");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  mocks.groqChatCompletion.mockReset();
});

describe("generateResumeContent", () => {
  it("safeParseJSON strips markdown fences and prose wrappers", () => {
    expect(safeParseJSON<{ a: number }>('```json\n{"a": 1}\n```')).toEqual({
      a: 1,
    });
    expect(
      safeParseJSON<number[]>("Here is the list: [1, 2, 3] done.")
    ).toEqual([1, 2, 3]);
    expect(safeParseJSON("not json")).toBeNull();
  });

  it("cleanPlainText removes preambles and wrapping quotes", () => {
    expect(
      cleanPlainText('Here is your summary: "Built scalable TypeScript apps."')
    ).toBe("Built scalable TypeScript apps.");
    expect(cleanPlainText("**Professional Summary:** Focused engineer.")).toBe(
      "Focused engineer."
    );
  });

  it("cleanPlainText removes typographic-apostrophe, polite and heading preambles", () => {
    expect(
      cleanPlainText("Here’s a professional summary:\nBuilt scalable apps.")
    ).toBe("Built scalable apps.");
    expect(
      cleanPlainText("Sure! Here’s your summary: Built scalable apps.")
    ).toBe("Built scalable apps.");
    expect(
      cleanPlainText("Certainly! Here is a summary:\nBuilt scalable apps.")
    ).toBe("Built scalable apps.");
    expect(
      cleanPlainText("Of course, here is the summary:\n“Built scalable apps.”")
    ).toBe("Built scalable apps.");
    expect(
      cleanPlainText("## Professional Summary\nBuilt scalable apps.")
    ).toBe("Built scalable apps.");
  });

  it("uses valid model output and filters unsupported technologies", async () => {
    queueModelReplies(
      JSON.stringify([
        {
          text: "Built a typed API",
          repository: "owner/demo",
          confidence: 92,
          technologies: ["TypeScript", "Unknown"],
        },
      ]),
      JSON.stringify([
        {
          name: "demo",
          description: "A role-relevant project",
          highlights: ["Shipped API improvements"],
          technologies: ["TypeScript", "Unknown"],
        },
      ]),
      "A full-stack engineer with experience building reliable TypeScript applications.",
      JSON.stringify({
        summary: 'Here is the summary: "Experienced with typed web apps."',
        skills: [{ category: "Languages", skills: ["TypeScript", "Unknown"] }],
      })
    );

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("ai");
    expect(result.bulletPoints).toEqual([
      {
        text: "Built a typed API",
        repository: "owner/demo",
        confidence: 92,
        technologies: ["TypeScript"],
      },
    ]);
    expect(result.projectDescriptions[0]).toMatchObject({
      name: "demo",
      nameWithOwner: "owner/demo",
      technologies: ["TypeScript"],
    });
    expect(result.skillSummary).toBe("Experienced with typed web apps.");
    expect(result.skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
    ]);
    for (const call of mocks.groqChatCompletion.mock.calls) {
      const init = call[1] as { signal?: AbortSignal } | undefined;
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it.each(["bullet points", "project descriptions", "skill summary"])(
    "preserves the AI %s after a JSON fragment of the wrong shape",
    async (section) => {
      const bullets = JSON.stringify([
        {
          text: "Built a typed API",
          repository: "owner/demo",
          confidence: 92,
          technologies: ["TypeScript"],
        },
      ]);
      const projects = JSON.stringify([
        {
          name: "demo",
          description: "A role-relevant project",
          highlights: ["Shipped API improvements"],
          technologies: ["TypeScript"],
        },
      ]);
      const skills = JSON.stringify({
        summary: "Experienced with typed web apps.",
        skills: [{ category: "Languages", skills: ["TypeScript"] }],
      });
      const metadata = 'Draft metadata: {"note":"example"}. Result: ';
      queueModelReplies(
        section === "bullet points" ? metadata + bullets : bullets,
        section === "project descriptions" ? metadata + projects : projects,
        "A full-stack engineer with experience building reliable TypeScript applications.",
        section === "skill summary" ? "Based on [1], result: " + skills : skills
      );

      const result = await generateResumeContent(classification, role);

      expect(result.source).toBe("ai");
      expect(result.bulletPoints[0].text).toBe("Built a typed API");
      expect(result.projectDescriptions[0].description).toBe(
        "A role-relevant project"
      );
      expect(result.skillSummary).toBe("Experienced with typed web apps.");
    }
  );

  it("uses the full repository name when two repositories share a short name", async () => {
    queueProjectReply([
      {
        name: "tracker",
        nameWithOwner: "dev/tracker",
        description: "Tracks work for the dev team",
      },
    ]);

    const result = await generateResumeContent(trackerClassification, role);

    expect(result.projectDescriptions).toMatchObject([
      {
        nameWithOwner: "dev/tracker",
        url: "https://github.com/dev/tracker",
        description: "Tracks work for the dev team",
      },
    ]);
  });

  it("matches a full repository name in the name field case-insensitively", async () => {
    queueProjectReply([
      { name: "DeV/TrAcKeR", description: "Tracks work for the dev team" },
    ]);

    const result = await generateResumeContent(trackerClassification, role);

    expect(result.projectDescriptions).toMatchObject([
      {
        nameWithOwner: "dev/tracker",
        url: "https://github.com/dev/tracker",
        description: "Tracks work for the dev team",
      },
    ]);
  });

  it("accepts a case-insensitive short name when duplicate records identify the same repository", async () => {
    const [repo] = classification.repositoryAnalyses;
    queueProjectReply([
      { name: "DeMo", description: "A generated demo description" },
    ]);

    const result = await generateResumeContent(
      {
        ...classification,
        repositoryAnalyses: [{ ...repo, nameWithOwner: "OWNER/DEMO" }, repo],
      },
      role
    );

    expect(result.projectDescriptions).toMatchObject([
      {
        nameWithOwner: "owner/demo",
        url: "https://github.com/owner/demo",
        description: "A generated demo description",
      },
    ]);
  });

  it.each([
    ["ambiguous short name", { name: "tracker" }],
    [
      "unknown full name in nameWithOwner",
      { name: "demo", nameWithOwner: "other/demo" },
    ],
    [
      "unknown full name in name",
      { name: "other/demo", nameWithOwner: "demo" },
    ],
  ])("rejects a project with an %s", async (_reason, invalidProject) => {
    queueProjectReply([
      {
        ...invalidProject,
        description: "A description for an unverified repository",
      },
      {
        nameWithOwner: "DEV/TRACKER",
        description: "Tracks work for the dev team",
      },
    ]);

    const result = await generateResumeContent(
      {
        ...classification,
        repositoryAnalyses: [
          ...trackerClassification.repositoryAnalyses,
          ...classification.repositoryAnalyses,
        ],
      },
      role
    );

    expect(result.projectDescriptions).toMatchObject([
      {
        nameWithOwner: "dev/tracker",
        url: "https://github.com/dev/tracker",
        description: "Tracks work for the dev team",
      },
    ]);
  });

  it("uses repository descriptions when no generated project can be validated", async () => {
    queueProjectReply([
      {
        name: "demo",
        nameWithOwner: "other/demo",
        description: "An unrelated demo",
      },
    ]);

    const result = await generateResumeContent(classification, role);

    expect(result.projectDescriptions).toMatchObject([
      {
        nameWithOwner: "owner/demo",
        url: "https://github.com/owner/demo",
        description: "A sample project",
      },
    ]);
  });

  it("safely filters malformed nested fields in model output", async () => {
    queueModelReplies(
      JSON.stringify([
        {
          text: "  Built a typed API  ",
          repository: 12,
          confidence: {},
          technologies: [null, {}, "TypeScript"],
        },
      ]),
      JSON.stringify([
        null,
        {
          name: {},
          nameWithOwner: "owner/demo",
          description: "A role-relevant project",
          highlights: [null, "Shipped API improvements"],
          technologies: [null, "TypeScript"],
        },
      ]),
      "A full-stack engineer with experience building reliable TypeScript applications.",
      JSON.stringify({
        summary: "Experienced with typed web application development.",
        skills: [null, { category: "Languages", skills: [null, "TypeScript"] }],
      })
    );

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("ai");
    expect(result.bulletPoints).toEqual([
      {
        text: "Built a typed API",
        // An invalid repository isn't credited to the top repo (#4080).
        repository: "",
        confidence: 50,
        technologies: ["TypeScript"],
      },
    ]);
    expect(result.projectDescriptions[0]).toMatchObject({
      name: "demo",
      highlights: ["Shipped API improvements"],
      technologies: ["TypeScript"],
    });
    expect(result.skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
    ]);
  });

  it("uses the repository description when AI output is whitespace-only", async () => {
    queueModelReplies(
      JSON.stringify([
        {
          text: "Built a typed API",
          repository: "owner/demo",
          confidence: 90,
          technologies: ["TypeScript"],
        },
      ]),
      JSON.stringify([
        {
          name: "demo",
          description: "   ",
          highlights: ["Shipped API improvements"],
          technologies: ["TypeScript"],
        },
      ]),
      "A full-stack engineer with experience building reliable TypeScript applications.",
      JSON.stringify({
        summary: "Experienced with typed web application development.",
        skills: [{ category: "Languages", skills: ["TypeScript"] }],
      })
    );

    const result = await generateResumeContent(classification, role);

    expect(result.projectDescriptions[0].description).toBe("A sample project");
  });

  it("falls back when the provider fails or model sections are unusable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.groqChatCompletion.mockRejectedValueOnce(
      new Error("provider unavailable")
    );
    queueModelReplies(
      "not valid JSON",
      "too short",
      JSON.stringify({ summary: 12, skills: [null] })
    );

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("fallback");
    expect(result.bulletPoints.length).toBeGreaterThan(0);
    expect(result.bulletPoints[0].text).toContain("3 merged pull requests");
    expect(result.projectDescriptions[0].name).toBe("demo");
    expect(result.professionalSummary).toContain(role);
    expect(result.skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
    ]);
  });

  it("omits trailing 'Proficient in .' when topLanguages is empty in fallback", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("GROQ_API_KEY", "");

    const noLangs: ContributionClassification = {
      ...classification,
      contributionScores: {
        ...classification.contributionScores,
        topLanguages: [],
      },
    };

    const result = await generateResumeContent(noLangs, role);

    expect(result.source).toBe("fallback");
    expect(result.professionalSummary).not.toContain("Proficient in .");
    expect(mocks.groqChatCompletion).not.toHaveBeenCalled();
  });

  it("writes whole sentences in the fallback when a repo has no languages and counts are 1", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("GROQ_API_KEY", "");

    const sparse: ContributionClassification = {
      ...classification,
      repositoryAnalyses: [
        {
          ...classification.repositoryAnalyses[0],
          description: null,
          languages: [],
          prsMerged: 0,
        },
      ],
      contributionScores: {
        ...classification.contributionScores,
        totalPRsMerged: 1,
        totalCommits: 1,
        totalReposContributed: 1,
      },
    };

    const result = await generateResumeContent(sparse, role);
    const text = [
      result.professionalSummary,
      ...result.bulletPoints.map((b) => b.text),
      ...result.projectDescriptions.map((p) => p.description),
    ].join("\n");

    expect(text).not.toMatch(/using [,.]/);
    expect(text).not.toMatch(
      /\b1 (commits|pull requests|merged pull requests|repositories)\b/
    );
    expect(result.bulletPoints[0].text).toBe(
      "Developed features for demo, contributing 350 lines of code."
    );
    expect(result.projectDescriptions[0].description).toBe(
      "A medium-complexity project."
    );
    expect(result.professionalSummary).toContain(
      "Contributed 1 commit and 1 merged pull request across 1 repository."
    );
  });

  it.each([
    { counts: [0, 1, 0], average: 0, expected: "Merged 1 pull request." },
    {
      counts: [2, 0, 1],
      average: 42,
      expected:
        "Merged 3 pull requests with an average size of 42 changed lines.",
    },
  ])(
    "keeps commit-only repositories out of the merged PR claim for $counts",
    async ({ counts, average, expected }) => {
      const result = await generateResumeContent(
        {
          ...classification,
          repositoryAnalyses: counts.map((prsMerged, i) => ({
            ...classification.repositoryAnalyses[0],
            name: `repo-${i}`,
            prsMerged,
          })),
          contributionScores: {
            ...classification.contributionScores,
            totalReposContributed: counts.length,
            totalPRsMerged: counts.reduce((sum, n) => sum + n, 0),
            avgPRSize: average,
          },
        },
        role,
        undefined,
        { useAi: false }
      );

      expect(result.bulletPoints.map((bullet) => bullet.text)).toContain(
        expected
      );
    }
  );

  it("gives only partial line totals as a minimum in the fallback", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("GROQ_API_KEY", "");

    const result = await generateResumeContent(
      {
        ...classification,
        repositoryAnalyses: [
          {
            ...classification.repositoryAnalyses[0],
            name: "widgets",
            prsMerged: 189,
            totalAdditions: 4000,
            partialLines: true,
          },
          classification.repositoryAnalyses[0],
        ],
      },
      role
    );

    expect(result.bulletPoints.slice(0, 2).map((b) => b.text)).toEqual([
      "Contributed 189 merged pull requests to widgets, adding at least 4,000 lines in TypeScript.",
      "Contributed 3 merged pull requests to demo, adding 350 lines in TypeScript.",
    ]);
    expect(
      result.projectDescriptions.map((p) => p.highlights.slice(0, 2))
    ).toEqual([
      ["189 pull requests merged", "At least 4,000 lines added"],
      ["3 pull requests merged", "350 lines added"],
    ]);
  });

  it("writes fallback bullets and summary for a developer with no merged PRs", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("GROQ_API_KEY", "");

    const commitOnly: ContributionClassification = {
      ...classification,
      repositoryAnalyses: [
        {
          ...classification.repositoryAnalyses[0],
          prsMerged: 0,
          totalAdditions: 0,
          totalDeletions: 0,
          contributionHighlights: ["Add offline sync for notes"],
        },
      ],
      contributionScores: {
        ...classification.contributionScores,
        totalPRsMerged: 0,
        totalAdditions: 0,
        totalDeletions: 0,
        avgPRSize: 0,
      },
    };

    const result = await generateResumeContent(commitOnly, role);

    expect(result.bulletPoints.map((b) => b.text)).toEqual([
      "Developed features for demo using TypeScript.",
    ]);
    expect(result.professionalSummary).toContain(
      "Contributed 12 commits across 1 repository."
    );
    expect(result.professionalSummary).not.toContain("0 merged");
  });

  it("marks source='fallback' when one Groq call times out and the other three succeed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.groqChatCompletion.mockImplementation(
      async (req: { messages: Array<{ content: string }> }) => {
        const prompt = req.messages[0].content;
        if (prompt.includes("RELEVANT PROJECTS:")) {
          throw new DOMException("Timed out", "TimeoutError");
        }
        if (prompt.includes("skills summary")) {
          return modelReply(
            JSON.stringify({
              summary: "Strong TypeScript skills.",
              skills: [{ category: "Languages", skills: ["TypeScript"] }],
            })
          );
        }
        if (prompt.includes("bullet points")) {
          return modelReply(
            JSON.stringify([
              {
                text: "Built a typed API",
                repository: "owner/demo",
                confidence: 95,
                technologies: ["TypeScript"],
              },
            ])
          );
        }
        return modelReply(
          "A full-stack engineer with experience building reliable TypeScript applications."
        );
      }
    );

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("fallback");
    expect(result.bulletPoints[0].text).toBe("Built a typed API");
    expect(result.projectDescriptions).toHaveLength(1);
    expect(result.skillSummary).toBe("Strong TypeScript skills.");
  });
});

describe("generateResumeContent with no repositories or technologies", () => {
  // An analysis can come back with no repositories and no detected
  // technologies, e.g. for an account whose activity is all in private repos.
  // Neither section can then pass validation, whatever the model writes.
  const empty: ContributionClassification = {
    ...classification,
    techStack: { languages: [], frameworks: [], tools: [] },
    repositoryAnalyses: [],
    contributionScores: {
      ...classification.contributionScores,
      totalPRsMerged: 0,
      totalAdditions: 0,
      totalDeletions: 0,
      totalReposContributed: 0,
      avgPRSize: 0,
      topLanguages: [],
    },
  };

  function answerEverySection() {
    mocks.groqChatCompletion.mockImplementation(
      async (req: { messages: Array<{ content: string }> }) => {
        const prompt = req.messages[0].content;
        if (prompt.includes("RELEVANT PROJECTS:")) {
          return modelReply(JSON.stringify([{ name: "anything" }]));
        }
        if (prompt.includes("skills summary")) {
          return modelReply(
            JSON.stringify({
              summary: "Strong TypeScript skills.",
              skills: [{ category: "Languages", skills: ["TypeScript"] }],
            })
          );
        }
        if (prompt.includes("bullet points")) {
          return modelReply(JSON.stringify([{ text: "Built a typed API" }]));
        }
        return modelReply(
          "A full-stack engineer with experience building reliable TypeScript applications."
        );
      }
    );
  }

  function promptsSent(): string[] {
    return mocks.groqChatCompletion.mock.calls.map(
      ([req]) =>
        (req as { messages: Array<{ content: string }> }).messages[0].content
    );
  }

  it("does not ask the model for sections it has no data for", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    answerEverySection();

    await generateResumeContent(empty, role);

    const prompts = promptsSent();
    expect(prompts).toHaveLength(2);
    expect(prompts.some((p) => p.includes("RELEVANT PROJECTS:"))).toBe(false);
    expect(prompts.some((p) => p.includes("skills summary"))).toBe(false);
  });

  it("keeps source 'ai' when the sections it did generate are usable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    answerEverySection();

    const result = await generateResumeContent(empty, role);

    // A "fallback" resume is never cached, so marking it as one made every
    // visit pay for four new Groq calls that could not produce anything else.
    expect(result.source).toBe("ai");
    expect(result.bulletPoints.map((b) => b.text)).toEqual([
      "Built a typed API",
    ]);
    expect(result.projectDescriptions).toEqual([]);
    expect(result.skills).toEqual([]);
    expect(result.skillSummary).toBe("");
  });

  it("leaves the skill summary empty in the rule-based fallback", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await generateResumeContent(empty, role, undefined, {
      useAi: false,
    });

    expect(result.skillSummary).toBe("");
    expect(result.skills).toEqual([]);
  });
});

describe("generateResumeContent with repeated model output", () => {
  const repoNames = ["api", "web", "cli", "docs", "infra"];

  const multiRepoClassification: ContributionClassification = {
    ...classification,
    techStack: {
      languages: classification.techStack.languages,
      frameworks: [
        { name: "React", confidence: "high", source: "topic", occurrences: 4 },
      ],
      tools: [
        {
          name: "Docker",
          confidence: "medium",
          source: "file_path",
          occurrences: 2,
        },
      ],
    },
    repositoryAnalyses: repoNames.map((name) => ({
      ...classification.repositoryAnalyses[0],
      name,
      nameWithOwner: `owner/${name}`,
      url: `https://github.com/owner/${name}`,
    })),
  };

  function project(name: string, nameWithOwner = `owner/${name}`) {
    return {
      name,
      nameWithOwner,
      description: `Built ${name}.`,
      highlights: ["Merged 3 pull requests"],
      technologies: ["TypeScript"],
    };
  }

  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  // Replies are consumed in call order: bullets, projects, summary, skills.
  // An empty reply sends that section to the rule-based fallback.

  it("lists a repository once when the model describes it more than once", async () => {
    queueModelReplies(
      "",
      JSON.stringify([
        project("api"),
        project("web"),
        project("API"),
        project("unknown-name", "owner/web"),
      ]),
      "",
      ""
    );

    const { projectDescriptions } = await generateResumeContent(
      multiRepoClassification,
      role
    );

    expect(projectDescriptions.map((p) => p.nameWithOwner)).toEqual([
      "owner/api",
      "owner/web",
    ]);
  });

  it("keeps at most four project descriptions", async () => {
    queueModelReplies(
      "",
      JSON.stringify(repoNames.map((name) => project(name))),
      "",
      ""
    );

    const { projectDescriptions } = await generateResumeContent(
      multiRepoClassification,
      role
    );

    expect(projectDescriptions.map((p) => p.name)).toEqual([
      "api",
      "web",
      "cli",
      "docs",
    ]);
  });

  it("lists each skill once across all categories", async () => {
    queueModelReplies(
      "",
      "",
      "",
      JSON.stringify({
        summary: "TypeScript and React across the stack.",
        skills: [
          { category: "Languages", skills: ["TypeScript", "typescript"] },
          { category: "Frontend", skills: ["React", "TypeScript"] },
          { category: "Tooling", skills: ["Docker", "REACT"] },
          { category: "Repeats only", skills: ["Docker"] },
        ],
      })
    );

    const { skills } = await generateResumeContent(
      multiRepoClassification,
      role
    );

    expect(skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
      { category: "Frontend", skills: ["React"] },
      { category: "Tooling", skills: ["Docker"] },
    ]);
  });

  it("does not let a blank category consume TypeScript before Languages", async () => {
    queueModelReplies(
      "",
      "",
      "",
      JSON.stringify({
        summary: "TypeScript and React across the stack.",
        skills: [
          { category: "   ", skills: ["TypeScript"] },
          { category: "Languages", skills: ["TypeScript"] },
          { category: "Frontend", skills: ["React"] },
        ],
      })
    );

    const { skills } = await generateResumeContent(
      multiRepoClassification,
      role
    );

    expect(skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
      { category: "Frontend", skills: ["React"] },
    ]);
  });
});

const cssNames = Array.from(
  { length: 6 },
  (_, index) => `css-tutorial-${index + 1}`
);
const operatorName = "cluster-autoscaler";
const expectedOrder = [operatorName, ...cssNames];
const customRole = "Kubernetes Platform Engineer";
const presetRole = "DevOps Engineer";

function makeRepository(
  name: string,
  languages: string[],
  topics: string[],
  description: string
): RepositoryData {
  return {
    name,
    nameWithOwner: `octocat/${name}`,
    url: `https://github.com/octocat/${name}`,
    description,
    languages,
    topics,
    stargazerCount: 0,
    forkCount: 0,
    isForked: false,
    pullRequests: [],
    commits: [
      {
        message: "Update documentation and examples",
        committedDate: "2026-01-01T00:00:00.000Z",
        additions: 18,
        deletions: 0,
      },
    ],
  };
}

function makeClassification() {
  return classifyContributions({
    user: { login: "octocat", avatarUrl: "", bio: null },
    repositories: [
      ...cssNames.map((name) =>
        makeRepository(name, ["CSS"], ["css"], "CSS tutorial")
      ),
      makeRepository(
        operatorName,
        ["Go"],
        ["kubernetes"],
        "Kubernetes operators and Helm deployment"
      ),
    ],
    contributionStats: {
      totalCommitContributions: 7,
      totalPullRequestContributions: 0,
      totalIssueContributions: 0,
      totalPullRequestReviewContributions: 0,
      totalContributions: 7,
    },
    fetchedAt: "2026-01-01T00:00:00.000Z",
  });
}

function bulletEvidence(prompt: string): string[] {
  return Array.from(
    prompt.matchAll(/^\d+\. REPOSITORY: octocat\/(\S+)$/gm),
    (match) => match[1]
  );
}

function projectEvidence(prompt: string): string[] {
  return Array.from(
    prompt.matchAll(/^\d+\. PROJECT: octocat\/(\S+)$/gm),
    (match) => match[1]
  );
}

describe("CV repository evidence selection", () => {
  beforeEach(() => {
    mocks.groqChatCompletion.mockImplementation(async () => modelReply(""));
  });

  it.each([
    ["Jupyter Data Scientist", "Jupyter Notebook"],
    ["Docker Platform Engineer", "Dockerfile"],
  ])("keeps %s evidence inside both prompt limits", (title, language) => {
    const profile = makeClassification();
    profile.repositoryAnalyses.push(
      analyzeRepository(makeRepository("match", [language], [], "Example"))
    );

    const bullets = cvBulletPointPrompt(profile, title);
    const projects = cvProjectDescriptionPrompt(profile, title);
    expect(bulletEvidence(bullets)[0]).toBe("match");
    expect(projectEvidence(projects)[0]).toBe("match");
    expect(bullets).toContain(`LANGUAGES: ${language}\n`);
  });

  it("places the Kubernetes operator first in the custom-role experience-bullet prompt", () => {
    expect(
      bulletEvidence(cvBulletPointPrompt(makeClassification(), customRole))
    ).toEqual(expectedOrder.slice(0, 5));
  });

  it("places the Kubernetes operator first in the custom-role project-description prompt", () => {
    expect(
      projectEvidence(
        cvProjectDescriptionPrompt(makeClassification(), customRole)
      )
    ).toEqual(expectedOrder.slice(0, 4));
  });

  it("places the Kubernetes operator first in custom-role fallback bullets", async () => {
    const content = await generateResumeContent(
      makeClassification(),
      customRole
    );

    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(4);
    expect(content.role).toBe(customRole);
    expect(content.bulletPoints.map((bullet) => bullet.repository)).toEqual(
      expectedOrder.slice(0, 6)
    );
  });

  it("places the Kubernetes operator first in custom-role fallback projects", async () => {
    const content = await generateResumeContent(
      makeClassification(),
      customRole
    );

    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(4);
    expect(content.projectDescriptions.map((project) => project.name)).toEqual(
      expectedOrder.slice(0, 4)
    );
  });

  it("keeps the predefined DevOps ordering across both prompts and fallbacks", async () => {
    const classification = makeClassification();
    const content = await generateResumeContent(classification, presetRole);

    expect(
      bulletEvidence(cvBulletPointPrompt(classification, presetRole))
    ).toEqual(expectedOrder.slice(0, 5));
    expect(
      projectEvidence(cvProjectDescriptionPrompt(classification, presetRole))
    ).toEqual(expectedOrder.slice(0, 4));
    expect(content.bulletPoints.map((bullet) => bullet.repository)).toEqual(
      expectedOrder.slice(0, 6)
    );
    expect(content.projectDescriptions.map((project) => project.name)).toEqual(
      expectedOrder.slice(0, 4)
    );
  });
});

describe("generateResumeContent truncation handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("rejects JSON sections cut off at max_tokens and trims truncated summary to complete sentences", async () => {
    mocks.groqChatCompletion
      .mockResolvedValueOnce(
        modelReply(
          '[{"text":"Built typed API","repository":"owner/demo","technologies":["TypeScript"],"confidence":90}]',
          "length"
        )
      )
      .mockResolvedValueOnce(
        modelReply(
          '[{"name":"demo","description":"Demo app","highlights":["Merged 3 PRs"],"technologies":["TypeScript"]}]',
          "length"
        )
      )
      .mockResolvedValueOnce(
        modelReply(
          "Full-stack engineer with strong TypeScript experience across production web apps. And built several",
          "length"
        )
      )
      .mockResolvedValueOnce(
        modelReply(
          '{"summary":"Typed web apps.","skills":[{"category":"Languages","skills":["TypeScript"]}]}',
          "length"
        )
      );

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("fallback");
    expect(result.professionalSummary).toBe(
      "Full-stack engineer with strong TypeScript experience across production web apps."
    );
    expect(result.bulletPoints[0].text).toContain("3 merged pull requests");
    expect(result.projectDescriptions[0].name).toBe("demo");
  });

  it("falls back on professionalSummary when truncation leaves too little complete text", async () => {
    mocks.groqChatCompletion
      .mockResolvedValueOnce(modelReply("", "stop"))
      .mockResolvedValueOnce(modelReply("", "stop"))
      .mockResolvedValueOnce(
        modelReply(
          "Short. And then cut off before finishing the thought",
          "length"
        )
      )
      .mockResolvedValueOnce(modelReply("", "stop"));

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("fallback");
    expect(result.professionalSummary).toContain(role);
    expect(result.professionalSummary).not.toContain("cut off");
  });

  it("skips Groq and returns full rule-based fallbacks when useAi is false", async () => {
    const result = await generateResumeContent(
      classification,
      role,
      undefined,
      { useAi: false }
    );

    expect(mocks.groqChatCompletion).not.toHaveBeenCalled();
    expect(result.source).toBe("fallback");
    expect(result.bulletPoints.length).toBeGreaterThan(0);
    expect(result.projectDescriptions[0].name).toBe("demo");
    expect(result.professionalSummary).toContain(role);
    expect(result.skills.length).toBeGreaterThan(0);
  });
});

describe("extractJson and CV validation hardening", () => {
  beforeEach(() => {
    mocks.groqChatCompletion.mockReset();
    vi.stubEnv("GROQ_API_KEY", "test-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    mocks.groqChatCompletion.mockReset();
  });

  it("extracts JSON even when surrounding prose includes brackets or braces", () => {
    expect(
      safeParseJSON<{ a: number }>(
        'Here (note {1}) is the JSON: {"a": 1} followed by {extra}'
      )
    ).toEqual({ a: 1 });
  });

  it("preserves explicit zero confidence and trims/dedupes skills across categories", async () => {
    queueModelReplies(
      JSON.stringify([
        {
          text: "Built a typed API",
          repository: "owner/demo",
          confidence: 0,
          technologies: ["TypeScript"],
        },
      ]),
      JSON.stringify([
        {
          name: "demo",
          description: "A role-relevant project",
          highlights: ["Shipped API improvements"],
          technologies: ["TypeScript"],
        },
      ]),
      "A full-stack engineer with experience building reliable TypeScript applications.",
      JSON.stringify({
        summary: "Experienced with typed web application development.",
        skills: [
          {
            category: "Languages",
            skills: ["  TypeScript  ", "typescript", "Unknown"],
          },
          { category: "Primary", skills: ["TypeScript"] },
        ],
      })
    );

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("ai");
    expect(result.bulletPoints[0]?.confidence).toBe(0);
    expect(result.skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
    ]);
  });
});

describe("temporary Groq model fallback propagation", () => {
  const validReplies = [
    JSON.stringify([
      {
        text: "Built typed TypeScript features across 3 merged pull requests.",
        repository: "owner/demo",
        confidence: 90,
        technologies: ["TypeScript"],
      },
    ]),
    JSON.stringify([
      {
        name: "demo",
        description: "A TypeScript developer sample project.",
        highlights: ["Merged 3 pull requests adding TypeScript improvements"],
        technologies: ["TypeScript"],
      },
    ]),
    "Full-stack developer with 12 TypeScript commits and 3 merged pull requests.",
    JSON.stringify({
      summary: "Strong TypeScript background across sample project work.",
      skills: [{ category: "Languages", skills: ["TypeScript"] }],
    }),
  ] as const;

  beforeEach(() => {
    mocks.groqChatCompletion.mockReset();
    vi.stubEnv("GROQ_API_KEY", "test-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    mocks.groqChatCompletion.mockReset();
  });

  it("does not mark the resume as temporary fallback when all four sections come from primary responses", async () => {
    queueModelReplies(...validReplies);
    const onAnswer = vi.fn();

    const result = await generateResumeContent(
      classification,
      role,
      undefined,
      { onAnswer }
    );

    expect(result.source).toBe("ai");
    expect(isTemporaryFallback(result)).toBe(false);
    expect(onAnswer).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["bulletPoints", 0],
    ["projectDescriptions", 1],
    ["professionalSummary", 2],
    ["skillSummary", 3],
  ] as const)(
    "propagates temporary fallback from %s while keeping source='ai' and onAnswer count",
    async (_section, fallbackIndex) => {
      validReplies.forEach((replyText, index) => {
        const res = modelReply(replyText);
        mocks.groqChatCompletion.mockResolvedValueOnce(
          index === fallbackIndex ? markTemporaryFallback(res) : res
        );
      });
      const onAnswer = vi.fn();

      const result = await generateResumeContent(
        classification,
        role,
        undefined,
        { onAnswer }
      );

      expect(result.source).toBe("ai");
      expect(isTemporaryFallback(result)).toBe(true);
      expect(onAnswer).toHaveBeenCalledTimes(4);
    }
  );

  it("preserves deterministic fallback classification when temporary-fallback output fails grounding", async () => {
    const replies = [...validReplies];
    // Ungrounded hallucinated metric triggers deterministic fallback on summary.
    replies[2] =
      "Engineered platforms serving 50,000 daily active users with 99.99% uptime across clouds.";
    replies.forEach((replyText, index) => {
      const res = modelReply(replyText);
      mocks.groqChatCompletion.mockResolvedValueOnce(
        index === 2 ? markTemporaryFallback(res) : res
      );
    });
    const onAnswer = vi.fn();

    const result = await generateResumeContent(
      classification,
      role,
      undefined,
      { onAnswer }
    );

    expect(result.source).toBe("fallback");
    expect(isTemporaryFallback(result)).toBe(false);
    expect(onAnswer).toHaveBeenCalledTimes(4);
  });

  it("keeps source='fallback' and does not mark temporary fallback when another section fails", async () => {
    mocks.groqChatCompletion
      .mockResolvedValueOnce(new Response("down", { status: 503 }))
      .mockResolvedValueOnce(modelReply(validReplies[1]))
      .mockResolvedValueOnce(markTemporaryFallback(modelReply(validReplies[2])))
      .mockResolvedValueOnce(modelReply(validReplies[3]));
    const onAnswer = vi.fn();

    const result = await generateResumeContent(
      classification,
      role,
      undefined,
      { onAnswer }
    );

    expect(result.source).toBe("fallback");
    expect(isTemporaryFallback(result)).toBe(false);
    expect(onAnswer).toHaveBeenCalledTimes(3);
  });

  it("does not mark temporary fallback when a temporary-fallback JSON response is truncated or invalid", async () => {
    mocks.groqChatCompletion
      .mockResolvedValueOnce(
        markTemporaryFallback(modelReply(validReplies[0], "length"))
      )
      .mockResolvedValueOnce(modelReply(validReplies[1]))
      .mockResolvedValueOnce(modelReply(validReplies[2]))
      .mockResolvedValueOnce(modelReply(validReplies[3]));
    const onAnswer = vi.fn();

    const result = await generateResumeContent(
      classification,
      role,
      undefined,
      { onAnswer }
    );

    expect(result.source).toBe("fallback");
    expect(isTemporaryFallback(result)).toBe(false);
    expect(onAnswer).toHaveBeenCalledTimes(4);
  });
});
