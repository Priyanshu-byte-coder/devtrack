import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionClassification } from "@/types/cv-types";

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

function modelReply(content: string, finishReason = "stop"): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content }, finish_reason: finishReason }],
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

describe("generateResumeContent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("safeParseJSON strips markdown fences and prose wrappers", () => {
    expect(safeParseJSON<{ a: number }>('```json\n{"a": 1}\n```')).toEqual({
      a: 1,
    });
    expect(
      safeParseJSON<number[]>("Here is the list: [1, 2, 3] done.")
    ).toEqual([1, 2, 3]);
    expect(
      safeParseJSON<number[]>(
        "Here are the bullets:\n```json\n[1, 2, 3]\n```\n[Note: derived from 2026 commits]"
      )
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
        repository: "demo",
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

  it("preserves explicit confidence=0 and ignores non-finite confidence", async () => {
    queueModelReplies(
      JSON.stringify([
        {
          text: "First bullet",
          repository: "owner/demo",
          confidence: 0,
          technologies: ["TypeScript"],
        },
        {
          text: "Second bullet",
          repository: "owner/demo",
          confidence: "",
          technologies: ["TypeScript"],
        },
      ]),
      "",
      "",
      ""
    );

    const { bulletPoints } = await generateResumeContent(classification, role);

    expect(bulletPoints.map((b) => b.confidence)).toEqual([0, 50]);
  });

  it("drops unfinished sentences on truncated summaries and falls back on truncated JSON", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const truncatedBullets =
      '[{"text":"Built a typed API","repository":"owner/demo","confidence":90,"technologies":["TypeScript"]}';
    const truncatedSummary =
      "Full Stack Developer experienced in building reliable TypeScript web apps. Currently focused on scaling";

    mocks.groqChatCompletion
      .mockResolvedValueOnce(modelReply(truncatedBullets, "length"))
      .mockResolvedValueOnce(modelReply("[]", "length"))
      .mockResolvedValueOnce(modelReply(truncatedSummary, "length"))
      .mockResolvedValueOnce(modelReply('{"summary":"ok"', "length"));

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("fallback");
    expect(result.bulletPoints[0].text).toContain("3 merged pull requests");
    expect(result.professionalSummary).toBe(
      "Full Stack Developer experienced in building reliable TypeScript web apps."
    );
  });

  it("falls back when a truncated summary has fewer than 50 chars of complete sentences", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});

    mocks.groqChatCompletion
      .mockResolvedValueOnce(modelReply("", "stop"))
      .mockResolvedValueOnce(modelReply("", "stop"))
      .mockResolvedValueOnce(
        modelReply(
          "Short intro. And an unfinished second sentence that",
          "length"
        )
      )
      .mockResolvedValueOnce(modelReply("", "stop"));

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("fallback");
    expect(result.professionalSummary).toContain(role);
    expect(result.professionalSummary).not.toContain("unfinished");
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
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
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
});
