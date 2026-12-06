// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cvBulletPointPrompt,
  cvProfessionalSummaryPrompt,
  cvProjectDescriptionPrompt,
  cvSkillSummaryPrompt,
} from "../../../src/lib/cv/cv-prompts";

const mocks = vi.hoisted(() => ({ groqChatCompletion: vi.fn() }));

vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));

import { generateResumeContent } from "../../../src/lib/cv/cv-ai-generator";
import { CV_CASES } from "./cases";
import { gradeResumeContent } from "./checks";

function groqJsonReply(content: string) {
  return new Response(
    JSON.stringify({
      choices: [{ finish_reason: "stop", message: { content } }],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

describe("cv resume generation pipeline (offline)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-groq-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each(CV_CASES)(
    "builds grounded prompts and safe fallback resume for: $name",
    async ({ role, classification }) => {
      const bulletPrompt = cvBulletPointPrompt(classification, role);
      const projectPrompt = cvProjectDescriptionPrompt(classification, role);
      const summaryPrompt = cvProfessionalSummaryPrompt(classification, role);
      const skillPrompt = cvSkillSummaryPrompt(classification, role);

      expect(bulletPrompt).toContain(`TARGET ROLE: ${role}`);
      expect(bulletPrompt).toContain("CONTRIBUTION HIGHLIGHTS SAFETY RULES:");
      expect(projectPrompt).toContain("CONTRIBUTION HIGHLIGHTS SAFETY RULES:");
      expect(summaryPrompt).toContain(
        `Total Commits: ${classification.contributionScores.totalCommits}`
      );
      expect(skillPrompt).toContain(`TARGET ROLE: ${role}`);

      for (const repo of classification.repositoryAnalyses) {
        expect(bulletPrompt).toContain(repo.nameWithOwner);
        expect(projectPrompt).toContain(repo.nameWithOwner);
        if (repo.prsMerged === 0) {
          expect(bulletPrompt).not.toContain("0 merged PR");
        }
      }

      // Without usable model replies, rule-based fallbacks still satisfy every grader rule.
      vi.stubEnv("GROQ_API_KEY", "");
      const fallbackResume = await generateResumeContent(classification, role);
      expect(fallbackResume.source).toBe("fallback");
      expect(gradeResumeContent(fallbackResume, classification)).toEqual([]);
    }
  );

  it("drops hallucinated numbers across all sections including skillSummary", async () => {
    const { role, classification } = CV_CASES[0];

    mocks.groqChatCompletion.mockImplementation(
      async ({ messages }: { messages: Array<{ content: string }> }) => {
        const prompt = messages[0].content;
        if (prompt.includes("resume bullet points")) {
          return groqJsonReply(
            JSON.stringify([
              {
                text: "Built Next.js analytics features in TypeScript, merging 12 pull requests in acme/devtrack.",
                repository: "acme/devtrack",
                technologies: ["TypeScript", "Next.js", "Kubernetes"],
                confidence: 95,
              },
              {
                text: "Sped up CI by 45% across 10,000 developers.",
                repository: "acme/devtrack",
                technologies: ["TypeScript"],
                confidence: 90,
              },
            ])
          );
        }
        if (prompt.includes("project descriptions")) {
          return groqJsonReply(
            JSON.stringify([
              {
                name: "devtrack",
                nameWithOwner: "acme/devtrack",
                url: "https://github.com/acme/devtrack",
                description: "Trusted by 50,000 engineers worldwide.",
                highlights: [
                  "Merged 12 pull requests adding 1,234 lines of code",
                  "Cut latency by 60%",
                ],
                technologies: ["TypeScript", "Next.js", "GraphQL"],
              },
            ])
          );
        }
        if (prompt.includes("professional summary")) {
          return groqJsonReply(
            "Full Stack Developer with 5+ years of experience building TypeScript applications across 2 repositories."
          );
        }
        return groqJsonReply(
          JSON.stringify({
            summary:
              "5+ years of production TypeScript and Python experience across 100 microservices.",
            skills: [
              {
                category: "Languages",
                skills: ["TypeScript", "Python", "Haskell"],
              },
            ],
          })
        );
      }
    );

    const content = await generateResumeContent(classification, role);
    expect(gradeResumeContent(content, classification)).toEqual([]);
    expect(content.bulletPoints).toHaveLength(1);
    expect(content.bulletPoints[0].technologies).toEqual([
      "TypeScript",
      "Next.js",
    ]);
    expect(content.projectDescriptions[0].highlights).toEqual([
      "Merged 12 pull requests adding 1,234 lines of code",
    ]);
    expect(content.skillSummary).not.toContain("5+ years");
    expect(content.skillSummary).not.toContain("100 microservices");
    expect(content.skills).toEqual([
      { category: "Languages", skills: ["TypeScript", "Python"] },
    ]);
  });
});
