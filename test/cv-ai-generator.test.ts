import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionClassification } from "@/types/cv-types";

const mocks = vi.hoisted(() => ({
  groqChatCompletion: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));

const CLASSIFICATION: ContributionClassification = {
  primaryDomain: "Frontend",
  domains: [
    { domain: "Frontend", score: 90, evidence: ["TypeScript", "React"] },
  ],
  techStack: {
    languages: [
      {
        name: "TypeScript",
        occurrences: 5,
        confidence: "high",
        source: "language",
      },
    ],
    frameworks: [
      { name: "React", occurrences: 4, confidence: "high", source: "topic" },
    ],
    tools: [],
  },
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "alice/devtrack",
      url: "https://github.com/alice/devtrack",
      description: "Developer analytics dashboard",
      detectedDomains: ["Frontend"],
      languages: ["TypeScript", "React"],
      topics: ["nextjs"],
      complexity: "high",
      prsMerged: 6,
      totalAdditions: 1500,
      totalDeletions: 300,
      relevanceByRole: { "Frontend Developer": 95 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 6,
    totalCommits: 40,
    totalAdditions: 1500,
    totalDeletions: 300,
    totalReposContributed: 1,
    totalIssues: 2,
    totalReviews: 3,
    avgPRSize: 300,
    topLanguages: ["TypeScript", "React"],
  },
  generatedAt: "2026-12-01T00:00:00.000Z",
};

function groqText(content: string) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("generateResumeContent — malformed LLM output resilience", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-groq-key");
  });

  it("handles null elements, non-string fields, and non-array technologies without throwing", async () => {
    // 4 parallel calls: bullets, projects, summary, skills
    mocks.groqChatCompletion
      .mockResolvedValueOnce(
        groqText(
          JSON.stringify([
            null,
            {
              text: "Built analytics UI in TypeScript",
              repository: 123,
              technologies: "React",
              confidence: 90,
            },
            {
              text: "Shipped dashboard",
              repository: "devtrack",
              technologies: [null, 42, "TypeScript", "HallucinatedTech"],
              confidence: 85,
            },
          ])
        )
      )
      .mockResolvedValueOnce(
        groqText(
          JSON.stringify([
            null,
            {
              name: 999,
              nameWithOwner: "alice/devtrack",
              description: "Custom desc",
              highlights: [null, "Merged 6 PRs"],
              technologies: "TypeScript",
            },
          ])
        )
      )
      .mockResolvedValueOnce(
        groqText(
          "Frontend Developer with strong TypeScript and React experience across 6 merged pull requests."
        )
      )
      .mockResolvedValueOnce(
        groqText(
          JSON.stringify({
            summary: "Skilled in TypeScript and React.",
            skills: [
              null,
              { category: "Languages", skills: "TypeScript" },
              { category: "Frameworks", skills: [{ name: "React" }] },
            ],
          })
        )
      );

    const { generateResumeContent } = await import("@/lib/cv/cv-ai-generator");
    const result = await generateResumeContent(
      CLASSIFICATION,
      "Frontend Developer"
    );

    expect(result.bulletPoints).toHaveLength(2);
    expect(result.bulletPoints[0].repository).toBe("devtrack");
    expect(result.bulletPoints[0].technologies).toEqual([]);
    expect(result.bulletPoints[1].technologies).toEqual(["TypeScript"]);

    expect(result.projectDescriptions).toHaveLength(1);
    expect(result.projectDescriptions[0].name).toBe("devtrack");
    expect(result.projectDescriptions[0].highlights).toEqual(["Merged 6 PRs"]);
    expect(result.projectDescriptions[0].technologies).toEqual([]);

    // Malformed skills fell back cleanly to rule-based skills
    expect(result.skills.length).toBeGreaterThan(0);
    expect(result.skills[0].skills).toContain("TypeScript");
  });
});
