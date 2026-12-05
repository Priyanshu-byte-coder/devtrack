import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionClassification } from "@/types/cv-types";

vi.mock("server-only", () => ({}));

const groqChatCompletionMock = vi.fn();
vi.mock("@/lib/groq", () => ({
  groqChatCompletion: (...args: unknown[]) => groqChatCompletionMock(...args),
}));

import {
  cleanPlainText,
  generateResumeContent,
  safeParseJSON,
} from "../src/lib/cv/cv-ai-generator";

function makeClassification(
  overrides: Partial<ContributionClassification> = {}
): ContributionClassification {
  return {
    techStack: {
      languages: [
        {
          name: "TypeScript",
          confidence: "high",
          source: "language",
          occurrences: 10,
        },
      ],
      frameworks: [
        {
          name: "React",
          confidence: "high",
          source: "topic",
          occurrences: 5,
        },
      ],
      tools: [],
    },
    domains: [],
    primaryDomain: "FullStack",
    repositoryAnalyses: [
      {
        name: "devtrack",
        nameWithOwner: "owner/devtrack",
        url: "https://github.com/owner/devtrack",
        description: "Developer analytics dashboard",
        detectedDomains: ["FullStack"],
        languages: ["TypeScript"],
        topics: ["nextjs"],
        complexity: "high",
        prsMerged: 4,
        totalAdditions: 1200,
        totalDeletions: 300,
        relevanceByRole: { "Full-Stack Developer": 90 },
      },
    ],
    contributionScores: {
      totalPRsMerged: 4,
      totalCommits: 30,
      totalAdditions: 1200,
      totalDeletions: 300,
      totalReposContributed: 1,
      totalIssues: 2,
      totalReviews: 3,
      avgPRSize: 375,
      topLanguages: ["TypeScript"],
    },
    generatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("cv-ai-generator", () => {
  const originalGroqKey = process.env.GROQ_API_KEY;

  beforeEach(() => {
    groqChatCompletionMock.mockReset();
    process.env.GROQ_API_KEY = "test-groq-key";
  });

  afterEach(() => {
    if (originalGroqKey === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = originalGroqKey;
    }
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

  it("returns source='fallback' and omits trailing 'Proficient in .' when topLanguages is empty", async () => {
    delete process.env.GROQ_API_KEY;
    const classification = makeClassification({
      contributionScores: {
        ...makeClassification().contributionScores,
        topLanguages: [],
      },
    });

    const result = await generateResumeContent(
      classification,
      "Full-Stack Developer"
    );

    expect(result.source).toBe("fallback");
    expect(result.professionalSummary).not.toContain("Proficient in .");
    expect(result.bulletPoints.length).toBeGreaterThan(0);
    expect(groqChatCompletionMock).not.toHaveBeenCalled();
  });

  it("returns source='fallback' when all Groq calls fail or reject", async () => {
    groqChatCompletionMock.mockRejectedValue(
      new DOMException("Timed out", "TimeoutError")
    );

    const result = await generateResumeContent(
      makeClassification(),
      "Full-Stack Developer"
    );

    expect(result.source).toBe("fallback");
    expect(groqChatCompletionMock).toHaveBeenCalledTimes(4);
    for (const call of groqChatCompletionMock.mock.calls) {
      const init = call[1] as { signal?: AbortSignal } | undefined;
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("validates AI outputs, cleans skillSummary, and marks source='ai'", async () => {
    groqChatCompletionMock.mockImplementation(
      async (req: { messages: Array<{ content: string }> }) => {
        const prompt = req.messages[0].content;
        let content = "";
        if (prompt.includes("RELEVANT PROJECTS:")) {
          content = JSON.stringify([
            {
              name: "devtrack",
              nameWithOwner: "owner/devtrack",
              description: "Analytics dashboard",
              highlights: ["Shipped CV export"],
              technologies: ["TypeScript", "FakeLang"],
            },
            {
              name: "nonexistent",
              nameWithOwner: "owner/nonexistent",
              description: "Should be filtered out",
              highlights: [],
              technologies: [],
            },
          ]);
        } else if (prompt.includes("skills summary")) {
          content = JSON.stringify({
            summary: "   ",
            skills: [{ category: "Languages", skills: ["TypeScript", "Rust"] }],
          });
        } else if (prompt.includes("bullet points")) {
          content = JSON.stringify([
            {
              text: "  Built resume generator  ",
              repository: "hallucinated-repo",
              confidence: 150,
              technologies: ["TypeScript", "COBOL"],
            },
          ]);
        } else {
          content =
            'Here is the summary: "Full-Stack Developer experienced in building TypeScript and React web applications."';
        }

        return new Response(
          JSON.stringify({ choices: [{ message: { content } }] }),
          { status: 200 }
        );
      }
    );

    const result = await generateResumeContent(
      makeClassification(),
      "Full-Stack Developer"
    );

    expect(result.source).toBe("ai");
    expect(result.bulletPoints).toEqual([
      {
        text: "Built resume generator",
        repository: "devtrack",
        confidence: 100,
        technologies: ["TypeScript"],
      },
    ]);
    expect(result.projectDescriptions).toHaveLength(1);
    expect(result.projectDescriptions[0].technologies).toEqual(["TypeScript"]);
    expect(result.professionalSummary).toBe(
      "Full-Stack Developer experienced in building TypeScript and React web applications."
    );
    expect(result.skillSummary).toContain("Technical skills spanning");
    expect(result.skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
    ]);
  });

  it("marks source='fallback' when one Groq call times out and the other three succeed", async () => {
    groqChatCompletionMock.mockImplementation(
      async (req: { messages: Array<{ content: string }> }) => {
        const prompt = req.messages[0].content;
        if (prompt.includes("RELEVANT PROJECTS:")) {
          throw new DOMException("Timed out", "TimeoutError");
        }
        let content = "";
        if (prompt.includes("skills summary")) {
          content = JSON.stringify({
            summary: "Strong TypeScript and React skills.",
            skills: [{ category: "Languages", skills: ["TypeScript"] }],
          });
        } else if (prompt.includes("bullet points")) {
          content = JSON.stringify([
            {
              text: "Built resume generator",
              repository: "devtrack",
              confidence: 95,
              technologies: ["TypeScript"],
            },
          ]);
        } else {
          content =
            "Full-Stack Developer experienced in building TypeScript and React web applications.";
        }

        return new Response(
          JSON.stringify({ choices: [{ message: { content } }] }),
          { status: 200 }
        );
      }
    );

    const result = await generateResumeContent(
      makeClassification(),
      "Full-Stack Developer"
    );

    expect(result.source).toBe("fallback");
    expect(result.bulletPoints[0].text).toBe("Built resume generator");
    expect(result.projectDescriptions).toHaveLength(1);
    expect(result.skillSummary).toBe("Strong TypeScript and React skills.");
  });
});
