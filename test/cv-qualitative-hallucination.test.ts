import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import type { ContributionClassification, TargetRole } from "@/types/cv-types";

/**
 * End-to-end regression tests for: the AI Resume Generator fabricating
 * qualitative, non-numeric claims (leadership, production deployment,
 * performance optimization, architectural ownership, expertise level) that
 * the user's GitHub data doesn't support.
 *
 * cv-qualitative-grounding.test.ts covers the detection logic directly, in
 * isolation. This file proves the fix is correctly wired into the actual
 * generation pipeline (generateResumeContent), the same way
 * cv-ai-generator.test.ts proves numeric/technology grounding is wired in.
 */

const mocks = vi.hoisted(() => ({
  groqChatCompletion: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));

import { generateResumeContent } from "@/lib/cv/cv-ai-generator";

const role: TargetRole = "Full Stack Developer";

/**
 * A modest, realistic solo contributor: one repository, a handful of merged
 * PRs, no team, no deployment status, no "primary contributor" signal of
 * any kind — nothing in this data could ground a leadership, deployment,
 * optimization, architecture-ownership or expertise-level claim.
 */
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
      {
        name: "Go",
        confidence: "high",
        source: "language",
        occurrences: 12,
      },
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

describe("qualitative hallucination regression", () => {
  it("rejects a fully fabricated, unsupported resume and falls back to grounded content", async () => {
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
    // Every section was unsupported, so every section correctly fell back —
    // this is "safely corrected ... with an evidence-grounded fallback",
    // not a partial edit of fabricated text.
    expect(result.source).toBe("fallback");
    expect(result.bulletPoints[0].text).toContain("demo");
  });

  it("drops only the fabricated bullet, keeping legitimate grounded bullets (mixed supported/unsupported)", async () => {
    queueReplies(
      [
        {
          text: "Implemented the authentication module for demo using TypeScript.",
          repository: "owner/demo",
          technologies: ["TypeScript"],
          confidence: 90,
        },
        {
          text: "Led a team of engineers to manage the demo project.",
          repository: "owner/demo",
          technologies: ["TypeScript"],
          confidence: 90,
        },
      ],
      [
        {
          name: "demo",
          description: "A small internal tool used by the team.",
          highlights: ["Implemented the authentication module"],
          technologies: ["TypeScript"],
        },
      ],
      "Built and maintained internal tools, implementing features end to end using TypeScript.",
      {
        summary: "Comfortable working across the stack with TypeScript.",
        skills: [{ category: "Languages", skills: ["TypeScript"] }],
      }
    );

    const result = await generateResumeContent(classification, role);

    expect(result.bulletPoints).toHaveLength(1);
    expect(result.bulletPoints[0].text).toContain(
      "Implemented the authentication module"
    );
    expect(
      UNSUPPORTED_CLAIM_RE.test(
        result.bulletPoints.map((b) => b.text).join("\n")
      )
    ).toBe(false);
    // The legitimate sections were accepted as-is — this isn't an
    // all-or-nothing fallback, it's a targeted rejection of the bad bullet.
    expect(result.source).toBe("ai");
  });

  it("allows an evidence-backed architecture/performance claim for a genuinely substantial contributor", async () => {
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

    // Legitimate, evidence-backed claims survive untouched.
    expect(result.source).toBe("ai");
    expect(result.bulletPoints[0].text).toContain("Architected");
    expect(result.professionalSummary).toContain("architected");
    expect(result.skillSummary).toContain("Deep expertise in Go");
  });

  it("is compatible with existing numeric grounding: a bullet failing either check is dropped", async () => {
    queueReplies(
      [
        // Fails numeric grounding (data shows 2 merged PRs, not 40) AND would
        // also be a fabricated-expertise claim either way.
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

  it("falls back to grounded rule-based content when the AI call fails entirely (no GROQ_API_KEY)", async () => {
    vi.stubEnv("GROQ_API_KEY", "");

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("fallback");
    expect(UNSUPPORTED_CLAIM_RE.test(result.professionalSummary)).toBe(false);
    expect(
      UNSUPPORTED_CLAIM_RE.test(
        result.bulletPoints.map((b) => b.text).join("\n")
      )
    ).toBe(false);
  });

  it("preserves ordinary, well-evidenced resume prose with no narrative claims at all", async () => {
    queueReplies(
      [
        {
          text: "Implemented and tested new features for demo using TypeScript.",
          repository: "owner/demo",
          technologies: ["TypeScript"],
          confidence: 85,
        },
      ],
      [
        {
          name: "demo",
          description: "A small internal tool.",
          highlights: ["Implemented new features"],
          technologies: ["TypeScript"],
        },
      ],
      "A software engineer who implements and maintains internal tools using TypeScript.",
      {
        summary: "Familiar with TypeScript for building internal tools.",
        skills: [{ category: "Languages", skills: ["TypeScript"] }],
      }
    );

    const result = await generateResumeContent(classification, role);

    expect(result.source).toBe("ai");
    expect(result.bulletPoints[0].text).toContain("Implemented and tested");
    expect(result.professionalSummary).toContain("implements and maintains");
  });
});
