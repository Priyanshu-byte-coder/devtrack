import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionClassification } from "@/types/cv-types";

const mocks = vi.hoisted(() => ({
  groqChatCompletion: vi.fn(),
}));

vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));

import { generateResumeContent } from "@/lib/cv/cv-ai-generator";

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
        summary: "Experienced with typed web application development.",
        skills: [{ category: "Languages", skills: ["TypeScript", "Unknown"] }],
      })
    );

    const result = await generateResumeContent(classification, role);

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
    expect(result.skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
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

    expect(result.bulletPoints.length).toBeGreaterThan(0);
    expect(result.bulletPoints[0].text).toContain("3 merged pull requests");
    expect(result.projectDescriptions[0].name).toBe("demo");
    expect(result.professionalSummary).toContain(role);
    expect(result.skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
    ]);
  });

  it("parses JSON wrapped in bracketed prose and preserves explicit zero confidence", async () => {
    queueModelReplies(
      'Note {draft}:\n```json\n[{"text": "Built typed API", "repository": "owner/demo", "confidence": 0, "technologies": ["TypeScript"]}]\n```\nLet me know [if shorter].',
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
        summary: 'Here is a summary:\n"Typed web engineering."',
        skills: [
          {
            category: "  Languages ",
            skills: [" TypeScript ", "TypeScript", "typescript", "Unknown"],
          },
        ],
      })
    );

    const result = await generateResumeContent(classification, role);

    expect(result.bulletPoints[0].confidence).toBe(0);
    expect(result.skillSummary).toBe("Typed web engineering.");
    expect(result.skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
    ]);
    expect(mocks.groqChatCompletion).toHaveBeenCalledWith(
      expect.objectContaining({ messages: expect.any(Array) }),
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
  });

  it("falls back when skill summary becomes empty after cleaning", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    queueModelReplies(
      JSON.stringify([
        {
          text: "Built typed API",
          repository: "owner/demo",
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
        summary: "Here is your summary:",
        skills: [{ category: "Languages", skills: ["TypeScript"] }],
      })
    );

    const result = await generateResumeContent(classification, role);

    expect(result.skillSummary).toContain("Technical skills spanning");
  });
});
