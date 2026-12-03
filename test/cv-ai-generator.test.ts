import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionClassification } from "@/types/cv-types";

const groqChatCompletionMock = vi.fn();

vi.mock("@/lib/groq", () => ({
  groqChatCompletion: groqChatCompletionMock,
}));

const baseClassification: ContributionClassification = {
  primaryDomain: "FullStack",
  domains: [
    { domain: "FullStack", score: 88, evidence: ["TypeScript", "Next.js"] },
  ],
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 15,
      },
    ],
    frameworks: [
      {
        name: "Next.js",
        confidence: "high",
        source: "topic",
        occurrences: 10,
      },
    ],
    tools: [
      {
        name: "Docker",
        confidence: "medium",
        source: "file_path",
        occurrences: 4,
      },
    ],
  },
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "Priyanshu-byte-coder/devtrack",
      url: "https://github.com/Priyanshu-byte-coder/devtrack",
      description: "Developer analytics platform",
      detectedDomains: ["FullStack"],
      languages: ["TypeScript"],
      topics: ["nextjs"],
      complexity: "high",
      prsMerged: 8,
      totalAdditions: 2400,
      totalDeletions: 600,
      relevanceByRole: { "Full Stack Developer": 95 },
    },
    {
      name: "helper-scripts",
      nameWithOwner: "dev/helper-scripts",
      url: "https://github.com/dev/helper-scripts",
      description: null,
      detectedDomains: ["Backend"],
      languages: [],
      topics: [],
      complexity: "low",
      prsMerged: 0,
      totalAdditions: 350,
      totalDeletions: 50,
      relevanceByRole: { "Full Stack Developer": 40 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 8,
    totalCommits: 42,
    totalAdditions: 2750,
    totalDeletions: 650,
    totalReposContributed: 2,
    totalIssues: 3,
    totalReviews: 5,
    avgPRSize: 425,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-12-01T00:00:00.000Z",
};

function groqOk(content: string) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("cv-ai-generator", () => {
  const originalGroqKey = process.env.GROQ_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GROQ_API_KEY;
  });

  afterEach(() => {
    if (originalGroqKey === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = originalGroqKey;
    }
  });

  describe("safeParseJSON", () => {
    it("parses raw JSON, fenced JSON with preamble, and bare JSON embedded in prose", async () => {
      const { safeParseJSON } = await import("@/lib/cv/cv-ai-generator");

      expect(safeParseJSON<{ a: number }>('{"a": 1}')).toEqual({ a: 1 });
      expect(
        safeParseJSON<number[]>(
          "Sure, here is the JSON:\n```json\n[1, 2, 3]\n```\nHope this [helps]!"
        )
      ).toEqual([1, 2, 3]);
      expect(
        safeParseJSON<Array<{ ok: boolean }>>(
          'Here are the bullets: [{"ok": true}]'
        )
      ).toEqual([{ ok: true }]);
      expect(safeParseJSON("not json at all")).toBeNull();
    });
  });

  describe("cleanPlainText", () => {
    it("strips preambles, markdown headings, code fences, and wrapping quotes", async () => {
      const { cleanPlainText } = await import("@/lib/cv/cv-ai-generator");

      expect(
        cleanPlainText(
          '```text\nSure, here is a summary:\n"Built scalable TypeScript services."\n```'
        )
      ).toBe("Built scalable TypeScript services.");

      expect(
        cleanPlainText("**Professional Summary:** “Full stack engineer.”")
      ).toBe("Full stack engineer.");
    });
  });

  describe("generateResumeContent fallback mode", () => {
    it("uses rule-based fallbacks when GROQ_API_KEY is unset and handles empty languages cleanly", async () => {
      const { generateResumeContent } =
        await import("@/lib/cv/cv-ai-generator");

      const emptyLangClassification: ContributionClassification = {
        ...baseClassification,
        repositoryAnalyses: [baseClassification.repositoryAnalyses[1]],
        contributionScores: {
          ...baseClassification.contributionScores,
          totalPRsMerged: 0,
          topLanguages: [],
        },
      };

      const result = await generateResumeContent(
        emptyLangClassification,
        "Full Stack Developer"
      );

      expect(groqChatCompletionMock).not.toHaveBeenCalled();
      expect(result.role).toBe("Full Stack Developer");
      expect(result.bulletPoints[0]?.text).toBe(
        "Developed features for helper-scripts, contributing 350 lines of code."
      );
      expect(result.projectDescriptions[0]?.description).toBe(
        "A low-complexity project."
      );
      expect(result.professionalSummary).not.toContain("Proficient in .");
    });
  });

  describe("generateResumeContent with Groq", () => {
    it("validates AI outputs against known repos/tech and passes an AbortSignal timeout", async () => {
      process.env.GROQ_API_KEY = "test-groq-key";

      groqChatCompletionMock
        // 1. Bullet points
        .mockResolvedValueOnce(
          groqOk(
            JSON.stringify([
              {
                text: "  Engineered Next.js analytics views in TypeScript.  ",
                repository: "unknown-repo",
                confidence: 140,
                technologies: [
                  "TypeScript",
                  "HallucinatedFramework",
                  "Next.js",
                ],
              },
              {
                text: "   ",
                repository: "devtrack",
                confidence: 80,
                technologies: ["TypeScript"],
              },
            ])
          )
        )
        // 2. Project descriptions
        .mockResolvedValueOnce(
          groqOk(
            JSON.stringify([
              {
                name: "devtrack",
                nameWithOwner: "Priyanshu-byte-coder/devtrack",
                description: "  Built full-stack analytics.  ",
                highlights: ["Merged 8 PRs", "   "],
                technologies: ["TypeScript", "FakeDB"],
              },
              {
                name: "fabricated-repo",
                nameWithOwner: "evil/fabricated-repo",
                description: "Should be filtered out",
                highlights: [],
                technologies: ["TypeScript"],
              },
            ])
          )
        )
        // 3. Professional summary
        .mockResolvedValueOnce(
          groqOk(
            "Here is the summary: Full Stack Developer with 42 commits across TypeScript and Next.js applications."
          )
        )
        // 4. Skill summary
        .mockResolvedValueOnce(
          groqOk(
            JSON.stringify({
              summary: "Core skills in TypeScript, Next.js, and Docker.",
              skills: [
                {
                  category: "Languages",
                  skills: ["TypeScript", "Brainfuck"],
                },
                {
                  category: "Hallucinated",
                  skills: ["QuantumLang"],
                },
              ],
            })
          )
        );

      const { generateResumeContent } =
        await import("@/lib/cv/cv-ai-generator");
      const result = await generateResumeContent(
        baseClassification,
        "Full Stack Developer"
      );

      expect(groqChatCompletionMock).toHaveBeenCalledTimes(4);
      for (const call of groqChatCompletionMock.mock.calls) {
        expect(call[1]?.signal).toBeInstanceOf(AbortSignal);
      }

      // Unknown repo falls back to top repo; confidence clamped; hallucinated tech stripped; blank bullet dropped
      expect(result.bulletPoints).toEqual([
        {
          text: "Engineered Next.js analytics views in TypeScript.",
          repository: "devtrack",
          confidence: 100,
          technologies: ["TypeScript", "Next.js"],
        },
      ]);

      // Fabricated project dropped; blank highlight dropped; FakeDB stripped
      expect(result.projectDescriptions).toEqual([
        {
          name: "devtrack",
          nameWithOwner: "Priyanshu-byte-coder/devtrack",
          url: "https://github.com/Priyanshu-byte-coder/devtrack",
          description: "Built full-stack analytics.",
          highlights: ["Merged 8 PRs"],
          technologies: ["TypeScript"],
        },
      ]);

      expect(result.professionalSummary).toBe(
        "Full Stack Developer with 42 commits across TypeScript and Next.js applications."
      );

      expect(result.skillSummary).toBe(
        "Core skills in TypeScript, Next.js, and Docker."
      );
      expect(result.skills).toEqual([
        { category: "Languages", skills: ["TypeScript"] },
      ]);
    });

    it("does not throw on malformed LLM item shapes and falls back cleanly on API errors", async () => {
      process.env.GROQ_API_KEY = "test-groq-key";

      groqChatCompletionMock
        // Malformed bullet items (null, non-array technologies, non-string tech)
        .mockResolvedValueOnce(
          groqOk(
            JSON.stringify([
              null,
              {
                text: "Shipped TypeScript features.",
                repository: "devtrack",
                confidence: "NaN",
                technologies: "TypeScript",
              },
              {
                text: "Added Next.js routes.",
                repository: "devtrack",
                confidence: 90,
                technologies: [123, null, "Next.js"],
              },
            ])
          )
        )
        // HTTP 500 -> fallback project descriptions
        .mockResolvedValueOnce(new Response("Upstream error", { status: 500 }))
        // Too-short summary -> fallback professional summary
        .mockResolvedValueOnce(groqOk("Short."))
        // Malformed skill categories -> fallback skill summary
        .mockResolvedValueOnce(
          groqOk(
            JSON.stringify({
              summary: "   ",
              skills: [null, { category: "Languages", skills: "TypeScript" }],
            })
          )
        );

      const { generateResumeContent } =
        await import("@/lib/cv/cv-ai-generator");
      const result = await generateResumeContent(
        baseClassification,
        "Full Stack Developer"
      );

      expect(result.bulletPoints).toEqual([
        {
          text: "Shipped TypeScript features.",
          repository: "devtrack",
          confidence: 50,
          technologies: [],
        },
        {
          text: "Added Next.js routes.",
          repository: "devtrack",
          confidence: 90,
          technologies: ["Next.js"],
        },
      ]);
      expect(result.projectDescriptions.length).toBeGreaterThan(0);
      expect(result.professionalSummary).toContain("Full Stack Developer");
      expect(result.skills.length).toBeGreaterThan(0);
    });
  });
});
