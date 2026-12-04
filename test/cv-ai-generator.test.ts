import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionClassification } from "@/types/cv-types";

const mocks = vi.hoisted(() => ({
  groqChatCompletion: vi.fn(),
}));

vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));

import {
  cleanPlainText,
  generateResumeContent,
  safeParseJSON,
} from "@/lib/cv/cv-ai-generator";

function makeClassification(): ContributionClassification {
  return {
    primaryDomain: "FullStack",
    domains: [
      {
        domain: "FullStack",
        score: 85,
        evidence: ["Tech: TypeScript", "Tech: React"],
      },
    ],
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
        {
          name: "React",
          confidence: "high",
          source: "language",
          occurrences: 3,
        },
      ],
      tools: [
        {
          name: "Docker",
          confidence: "medium",
          source: "topic",
          occurrences: 2,
        },
      ],
    },
    repositoryAnalyses: [
      {
        name: "devtrack",
        nameWithOwner: "owner/devtrack",
        url: "https://github.com/owner/devtrack",
        description: "Developer analytics platform",
        detectedDomains: ["FullStack"],
        languages: ["TypeScript", "React"],
        topics: ["nextjs", "dashboard"],
        complexity: "high",
        prsMerged: 6,
        totalAdditions: 1500,
        totalDeletions: 300,
        relevanceByRole: { "Full Stack Developer": 90 },
      },
    ],
    contributionScores: {
      totalPRsMerged: 6,
      totalCommits: 40,
      totalAdditions: 1500,
      totalDeletions: 300,
      totalReposContributed: 1,
      totalIssues: 3,
      totalReviews: 5,
      avgPRSize: 300,
      topLanguages: ["TypeScript", "React"],
    },
    generatedAt: "2026-12-01T00:00:00.000Z",
  };
}

function groqJsonResponse(content: string, status = 200) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
    }),
    { status, headers: { "Content-Type": "application/json" } }
  );
}

describe("cv-ai-generator helpers", () => {
  describe("safeParseJSON", () => {
    it("parses raw JSON wrapped in markdown fences", () => {
      const parsed = safeParseJSON<{ ok: boolean }>(
        '```json\n{"ok":true}\n```'
      );
      expect(parsed).toEqual({ ok: true });
    });

    it("extracts JSON arrays or objects wrapped in prose", () => {
      const arr = safeParseJSON<number[]>(
        "Here is the array:\n[1, 2, 3]\nHope that helps!"
      );
      const obj = safeParseJSON<{ a: string }>('Sure! {"a":"b"}');
      expect(arr).toEqual([1, 2, 3]);
      expect(obj).toEqual({ a: "b" });
    });

    it("returns null on unparseable input", () => {
      expect(safeParseJSON("not json at all")).toBeNull();
    });
  });

  describe("cleanPlainText", () => {
    it("strips preambles, markdown headings, and wrapping quotes", () => {
      const cleaned = cleanPlainText(
        'Sure! Here is a professional summary:\n"Full Stack Developer building TypeScript apps."'
      );
      expect(cleaned).toBe("Full Stack Developer building TypeScript apps.");
    });
  });
});

describe("generateResumeContent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-groq-key");
  });

  it("validates AI outputs, strips hallucinated technologies/repos, and handles malformed elements", async () => {
    mocks.groqChatCompletion.mockImplementation(
      async (req: { messages: Array<{ content: string }> }) => {
        const prompt = req.messages[0]?.content ?? "";
        if (prompt.includes("3-5 ATS-optimised resume bullet points")) {
          return groqJsonResponse(
            JSON.stringify([
              null,
              {
                text: "Built analytics dashboard in TypeScript and React.",
                repository: "devtrack",
                confidence: 0,
                technologies: ["TypeScript", "Kubernetes", 123, null],
              },
              {
                text: "Worked on imaginary repo.",
                repository: "hallucinated-repo",
                confidence: 150,
                technologies: ["React"],
              },
            ])
          );
        }
        if (prompt.includes("project descriptions")) {
          return groqJsonResponse(
            JSON.stringify([
              {
                name: "devtrack",
                nameWithOwner: "owner/devtrack",
                description: "  Tracks GitHub metrics.  ",
                highlights: ["Merged 6 PRs", "", 42],
                technologies: ["TypeScript", "FakeLang", null],
              },
              {
                name: "nonexistent-project",
                nameWithOwner: "other/nonexistent",
                description: "Should be dropped",
                highlights: ["Fake"],
                technologies: ["TypeScript"],
              },
            ])
          );
        }
        if (prompt.includes("Write a professional summary paragraph")) {
          return groqJsonResponse(
            "Here is your summary: Full Stack Developer experienced in TypeScript and React across open-source repositories."
          );
        }
        return groqJsonResponse(
          JSON.stringify({
            summary: "   ",
            skills: [
              null,
              { category: "Languages", skills: ["TypeScript", "Haskell", 99] },
              { category: "Hallucinated", skills: ["Haskell"] },
            ],
          })
        );
      }
    );

    const result = await generateResumeContent(
      makeClassification(),
      "Full Stack Developer"
    );

    expect(result.role).toBe("Full Stack Developer");
    expect(result.bulletPoints).toEqual([
      {
        text: "Built analytics dashboard in TypeScript and React.",
        repository: "devtrack",
        confidence: 0,
        technologies: ["TypeScript"],
      },
      {
        text: "Worked on imaginary repo.",
        repository: "devtrack",
        confidence: 100,
        technologies: ["React"],
      },
    ]);
    expect(result.projectDescriptions).toEqual([
      {
        name: "devtrack",
        nameWithOwner: "owner/devtrack",
        url: "https://github.com/owner/devtrack",
        description: "Tracks GitHub metrics.",
        highlights: ["Merged 6 PRs"],
        technologies: ["TypeScript"],
      },
    ]);
    expect(result.professionalSummary).toBe(
      "Full Stack Developer experienced in TypeScript and React across open-source repositories."
    );
    expect(result.skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
    ]);
    expect(result.skillSummary.length).toBeGreaterThan(0);
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(4);
    for (const call of mocks.groqChatCompletion.mock.calls) {
      expect(call[1]).toEqual(
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      );
    }
  });

  it("falls back to rule-based content when GROQ_API_KEY is missing", async () => {
    vi.stubEnv("GROQ_API_KEY", "");

    const result = await generateResumeContent(
      makeClassification(),
      "Full Stack Developer"
    );

    expect(mocks.groqChatCompletion).not.toHaveBeenCalled();
    expect(result.bulletPoints.length).toBeGreaterThan(0);
    expect(result.projectDescriptions).toHaveLength(1);
    expect(result.professionalSummary).toContain("Full Stack Developer");
    expect(result.skills.length).toBeGreaterThan(0);
  });

  it("falls back gracefully when Groq returns HTTP errors, invalid JSON, or rejects", async () => {
    mocks.groqChatCompletion
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(groqJsonResponse("not valid json"))
      .mockResolvedValueOnce(groqJsonResponse("too short"))
      .mockRejectedValueOnce(new DOMException("Aborted", "AbortError"));

    const result = await generateResumeContent(
      makeClassification(),
      "Full Stack Developer"
    );

    expect(result.bulletPoints.length).toBeGreaterThan(0);
    expect(result.projectDescriptions).toHaveLength(1);
    expect(result.professionalSummary).toContain("Full Stack Developer");
    expect(result.skills.length).toBeGreaterThan(0);
  });
});
