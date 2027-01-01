import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import type { ContributionClassification, TargetRole } from "@/types/cv-types";

/**
 * End-to-end regression tests proving cv-qualitative-grounding.ts is wired
 * into the real generation pipeline (generateResumeContent), the same way
 * cv-ai-generator.test.ts proves numeric/technology grounding is wired in.
 * Detection logic itself is covered directly in cv-qualitative-grounding.test.ts.
 */

const mocks = vi.hoisted(() => ({ groqChatCompletion: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groqChatCompletion }));

import { generateResumeContent } from "@/lib/cv/cv-ai-generator";

const role: TargetRole = "Full Stack Developer";

/** A modest solo contributor: nothing here could ground a leadership, deployment, or expertise claim. */
const classification: ContributionClassification = {
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "low",
        source: "pr_content",
        occurrences: 1,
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
      description: "A small internal tool",
      detectedDomains: ["FullStack"],
      languages: ["TypeScript"],
      topics: [],
      complexity: "low",
      prsMerged: 2,
      totalAdditions: 80,
      totalDeletions: 10,
      relevanceByRole: { [role]: 70 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 2,
    totalCommits: 5,
    totalAdditions: 80,
    totalDeletions: 10,
    totalReposContributed: 1,
    totalIssues: 0,
    totalReviews: 0,
    avgPRSize: 45,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-01-01T00:00:00.000Z",
};

/** A contributor with substantial, evidenced ownership of a complex repo. */
const substantialClassification: ContributionClassification = {
  ...classification,
  techStack: {
    languages: [
      { name: "Go", confidence: "high", source: "language", occurrences: 12 },
    ],
    frameworks: [],
    tools: [],
  },
  repositoryAnalyses: [
    {
      name: "platform",
      nameWithOwner: "owner/platform",
      url: "https://github.com/owner/platform",
      description: "Core distributed platform",
      detectedDomains: ["Backend"],
      languages: ["Go"],
      topics: [],
      complexity: "high",
      prsMerged: 6,
      totalAdditions: 4000,
      totalDeletions: 900,
      relevanceByRole: { [role]: 95 },
      contributionHighlights: [
        "perf: cut p95 query latency in the search path",
      ],
    },
  ],
  contributionScores: {
    totalPRsMerged: 6,
    totalCommits: 40,
    totalAdditions: 4000,
    totalDeletions: 900,
    totalReposContributed: 1,
    totalIssues: 3,
    totalReviews: 2,
    avgPRSize: 816,
    topLanguages: ["Go"],
  },
};

function modelReply(content: string): Response {
  return new Response(
    JSON.stringify({
      choices: [{ finish_reason: "stop", message: { content } }],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

/** Four replies in call order: bulletPoints, projectDescriptions, professionalSummary, skillSummary. */
function queueReplies(
  bulletPointsJson: unknown[],
  projectDescriptionsJson: unknown[],
  professionalSummaryText: string,
  skillSummaryJson: { summary: string; skills: unknown[] }
) {
  mocks.groqChatCompletion
    .mockResolvedValueOnce(modelReply(JSON.stringify(bulletPointsJson)))
    .mockResolvedValueOnce(modelReply(JSON.stringify(projectDescriptionsJson)))
    .mockResolvedValueOnce(modelReply(professionalSummaryText))
    .mockResolvedValueOnce(modelReply(JSON.stringify(skillSummaryJson)));
}

const UNSUPPORTED_CLAIM_RE =
  /\b(led|leading|headed|managed|managing)\b.{0,40}\b(team|engineers)\b|\bproduction-ready\b|\bdeployed\b.{0,20}\bproduction\b|\boptimi[sz]ed\b.{0,30}\bperformance\b|\bdeep expertise\b|\bscalable architecture\b|\barchitected\b/i;

beforeEach(() => {
  mocks.groqChatCompletion.mockReset();
  vi.stubEnv("GROQ_API_KEY", "test-key");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("qualitative hallucination regression (end to end)", () => {
  it("rejects a fully fabricated resume and falls back to grounded content", async () => {
    queueReplies(
      [
        {
          text: "Led a cross-functional engineering team to architect and deploy a production-ready, highly scalable microservices platform.",
          repository: "owner/demo",
          technologies: ["TypeScript"],
          confidence: 95,
        },
      ],
      [
        {
          name: "demo",
          description:
            "Designed and owned the scalable architecture end to end, managing a team of engineers through deployment.",
          highlights: ["Optimized application performance across the platform"],
          technologies: ["TypeScript"],
        },
      ],
      "A seasoned engineering leader who managed teams and deployed production-ready systems at scale.",
      {
        summary:
          "Demonstrated deep expertise in distributed systems and cloud architecture.",
        skills: [{ category: "Languages", skills: ["TypeScript"] }],
      }
    );

    const result = await generateResumeContent(classification, role);
    const allText = [
      result.professionalSummary,
      result.skillSummary,
      ...result.bulletPoints.map((b) => b.text),
      ...result.projectDescriptions.flatMap((p) => [
        p.description,
        ...p.highlights,
      ]),
    ].join("\n");

    expect(UNSUPPORTED_CLAIM_RE.test(allText)).toBe(false);
    expect(result.source).toBe("fallback");
  });

  it("keeps maintainer-reported legitimate phrasing (#4624), drops only genuinely unsupported bullets", async () => {
    queueReplies(
      [
        {
          text: "Managed PDF reports generation for demo.",
          repository: "owner/demo",
          technologies: ["TypeScript"],
          confidence: 90,
        },
        {
          text: "Led the effort to add member invitations to demo.",
          repository: "owner/demo",
          technologies: ["TypeScript"],
          confidence: 90,
        },
        {
          text: "Released a fix so production builds of demo no longer crash.",
          repository: "owner/demo",
          technologies: ["TypeScript"],
          confidence: 90,
        },
        {
          text: "Led a team of engineers to manage demo.",
          repository: "owner/demo",
          technologies: ["TypeScript"],
          confidence: 90,
        },
      ],
      [
        {
          name: "demo",
          description: "desc",
          highlights: [],
          technologies: ["TypeScript"],
        },
      ],
      "Built and maintained internal tools using TypeScript.",
      {
        summary: "Comfortable with TypeScript.",
        skills: [{ category: "Languages", skills: ["TypeScript"] }],
      }
    );

    const result = await generateResumeContent(classification, role);
    const texts = result.bulletPoints.map((b) => b.text);

    expect(texts).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Managed PDF reports generation"),
        expect.stringContaining("Led the effort to add member invitations"),
        expect.stringContaining("Released a fix so production builds"),
      ])
    );
    expect(texts.some((t) => /led a team of engineers/i.test(t))).toBe(false);
    expect(result.source).toBe("ai");
  });

  it("allows evidence-backed architecture/performance/expertise claims for a substantial contributor", async () => {
    queueReplies(
      [
        {
          text: "Architected the platform's core search service in Go, optimizing query performance.",
          repository: "owner/platform",
          technologies: ["Go"],
          confidence: 95,
        },
      ],
      [
        {
          name: "platform",
          description:
            "Architected the scalable Go platform backing the product.",
          highlights: ["Optimized performance of the search query path"],
          technologies: ["Go"],
        },
      ],
      "Experienced Go engineer who architected and optimized the performance of a distributed platform.",
      {
        summary: "Deep expertise in Go and distributed systems.",
        skills: [{ category: "Languages", skills: ["Go"] }],
      }
    );

    const result = await generateResumeContent(substantialClassification, role);

    expect(result.source).toBe("ai");
    expect(result.bulletPoints[0].text).toContain("Architected");
    expect(result.professionalSummary).toContain("architected");
  });

  it("is compatible with existing numeric grounding: a bullet failing either check is dropped", async () => {
    queueReplies(
      [
        {
          text: "Merged 40+ pull requests, demonstrating expertise in Kubernetes.",
          repository: "owner/demo",
          technologies: ["TypeScript"],
          confidence: 95,
        },
      ],
      [{ name: "demo", description: "desc", highlights: [], technologies: [] }],
      "Delivered small, focused improvements to internal tooling.",
      {
        summary: "Comfortable with TypeScript for internal tooling.",
        skills: [{ category: "Languages", skills: ["TypeScript"] }],
      }
    );

    const result = await generateResumeContent(classification, role);

    expect(result.bulletPoints.some((b) => b.text.includes("40+"))).toBe(false);
    expect(result.bulletPoints.some((b) => /expertise/i.test(b.text))).toBe(
      false
    );
  });

  it("drops slash-separated ungrounded expertise while keeping grounded slash pairs end-to-end", async () => {
    const dualExpert: ContributionClassification = {
      ...substantialClassification,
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
            name: "React",
            confidence: "high",
            source: "file_path",
            occurrences: 10,
          },
        ],
        tools: [],
      },
      repositoryAnalyses: [
        {
          ...substantialClassification.repositoryAnalyses[0],
          languages: ["TypeScript"],
          technologies: ["TypeScript", "React"],
        },
      ],
    };

    queueReplies(
      [
        {
          text: "Demonstrated expertise in TypeScript / Kubernetes across backend services.",
          repository: "owner/platform",
          technologies: ["TypeScript"],
          confidence: 95,
        },
        {
          text: "Demonstrated expertise in TypeScript/React across web interfaces.",
          repository: "owner/platform",
          technologies: ["TypeScript", "React"],
          confidence: 95,
        },
      ],
      [
        {
          name: "platform",
          description: "Core web platform.",
          highlights: ["Built interactive views in React"],
          technologies: ["TypeScript", "React"],
        },
      ],
      "Engineer with expertise in TypeScript/React delivering web platform features.",
      {
        summary: "Strong background in TypeScript and React.",
        skills: [{ category: "Core", skills: ["TypeScript", "React"] }],
      }
    );

    const result = await generateResumeContent(dualExpert, role);

    expect(result.source).toBe("ai");
    expect(result.bulletPoints).toHaveLength(1);
    expect(result.bulletPoints[0].text).toContain("TypeScript/React");
    expect(result.professionalSummary).toContain("TypeScript/React");
  });
});
