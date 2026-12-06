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

function modelReply(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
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
          repository: "demo",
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

  it("drops bullets referencing unknown repositories instead of crediting the top repo", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    queueModelReplies(
      JSON.stringify([
        {
          text: "Built a dashboard",
          repository: "repo-name",
          confidence: 95,
          technologies: ["TypeScript"],
        },
        {
          text: "Refactored API",
          repository: "owner/unknown-repo",
          confidence: 90,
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
        skills: [{ category: "Languages", skills: ["TypeScript"] }],
      })
    );

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("fallback");
    expect(result.bulletPoints.every((b) => b.repository === "demo")).toBe(
      true
    );
    expect(result.bulletPoints[0].text).not.toBe("Built a dashboard");
  });

  it("strips bullets, project highlights/descriptions, and summaries with fabricated numbers", async () => {
    queueModelReplies(
      JSON.stringify([
        {
          text: "Cut page load time by 40% for 10,000 users",
          repository: "demo",
          confidence: 95,
          technologies: ["TypeScript"],
        },
        {
          text: "Merged 4 pull requests and added 1,200 lines of code",
          repository: "demo",
          confidence: 95,
          technologies: ["TypeScript"],
        },
        {
          text: "Merged 3 pull requests in demo, adding 350 lines of TypeScript",
          repository: "demo",
          confidence: 92,
          technologies: ["TypeScript"],
        },
      ]),
      JSON.stringify([
        {
          name: "demo",
          description:
            "Served 10,000 daily active users with high reliability.",
          highlights: [
            "Reduced latency by 45%",
            "Merged 3 pull requests adding 350 lines",
            "Served thousands of users",
          ],
          technologies: ["TypeScript"],
        },
      ]),
      "Full-stack engineer with 5+ years of experience building TypeScript applications.",
      JSON.stringify({
        summary: "Over 7 years of experience in TypeScript development.",
        skills: [{ category: "Languages", skills: ["TypeScript"] }],
      })
    );

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("fallback");
    expect(result.bulletPoints).toEqual([
      {
        text: "Merged 3 pull requests in demo, adding 350 lines of TypeScript",
        repository: "demo",
        confidence: 92,
        technologies: ["TypeScript"],
      },
    ]);
    expect(result.projectDescriptions[0].description).toBe("A sample project");
    expect(result.projectDescriptions[0].highlights).toEqual([
      "Merged 3 pull requests adding 350 lines",
    ]);
    expect(result.professionalSummary).not.toContain("5+");
    expect(result.professionalSummary).toContain("3 merged pull requests");
    expect(result.skillSummary).not.toContain("7 years");
  });

  it("allows digits inside known repo names, tech names, and alphanumeric tokens like i18n", async () => {
    const numberedClassification: ContributionClassification = {
      ...classification,
      techStack: {
        ...classification.techStack,
        languages: [
          {
            name: "Python 3",
            confidence: "high",
            source: "language",
            occurrences: 1,
          },
        ],
      },
      repositoryAnalyses: [
        {
          ...classification.repositoryAnalyses[0],
          name: "2048-game",
          nameWithOwner: "owner/2048-game",
          languages: ["Python 3"],
        },
      ],
    };

    queueModelReplies(
      JSON.stringify([
        {
          text: "Built i18n support in owner/2048-game with Python 3 across 3 merged pull requests",
          repository: "owner/2048-game",
          confidence: 95,
          technologies: ["Python 3"],
        },
      ]),
      JSON.stringify([
        {
          name: "2048-game",
          description: "Built 2048-game using Python 3 with i18n support.",
          highlights: ["Merged 3 pull requests"],
          technologies: ["Python 3"],
        },
      ]),
      "Full-stack engineer experienced with Python 3, i18n, and 3 merged pull requests across 1 repository.",
      JSON.stringify({
        summary: "Proficient in Python 3 for web application development.",
        skills: [{ category: "Languages", skills: ["Python 3"] }],
      })
    );

    const result = await generateResumeContent(numberedClassification, role);

    expect(result.source).toBe("ai");
    expect(result.bulletPoints).toHaveLength(1);
    expect(result.projectDescriptions[0].description).toBe(
      "Built 2048-game using Python 3 with i18n support."
    );
  });
});
