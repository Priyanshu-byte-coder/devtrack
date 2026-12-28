// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cvBulletPointPrompt,
  cvProfessionalSummaryPrompt,
  cvProjectDescriptionPrompt,
  cvSkillSummaryPrompt,
} from "../../../src/lib/cv/cv-prompts";

const mocks = vi.hoisted(() => ({ groqChatCompletion: vi.fn() }));

vi.mock("../../../src/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));

import { generateResumeContent } from "../../../src/lib/cv/cv-ai-generator";
import { CV_EVAL_CASES } from "./cases";
import { gradeResumeContent } from "./checks";

function groqJson(content: string) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("cv resume pipeline (offline)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it.each(CV_EVAL_CASES)(
    "builds bounded honesty-guarded prompts for: $name",
    ({ classification, role }) => {
      const bulletPrompt = cvBulletPointPrompt(classification, role);
      const projectPrompt = cvProjectDescriptionPrompt(classification, role);
      const summaryPrompt = cvProfessionalSummaryPrompt(classification, role);
      const skillPrompt = cvSkillSummaryPrompt(classification, role);

      for (const prompt of [
        bulletPrompt,
        projectPrompt,
        summaryPrompt,
        skillPrompt,
      ]) {
        expect(prompt).toContain("IMPORTANT RULES:");
        expect(prompt).toContain(`TARGET ROLE: ${role}`);
      }

      expect(bulletPrompt).toContain("CONTRIBUTION HIGHLIGHTS SAFETY RULES:");
      expect(projectPrompt).toContain("CONTRIBUTION HIGHLIGHTS SAFETY RULES:");

      const commitOnly = classification.repositoryAnalyses.every(
        (r) =>
          r.prsMerged === 0 && r.totalAdditions === 0 && r.totalDeletions === 0
      );
      if (commitOnly) {
        expect(bulletPrompt).not.toContain("0 merged PRs");
        expect(bulletPrompt).toContain("no merged-PR metrics available");
      }
    }
  );

  it.each(CV_EVAL_CASES)(
    "produces a clean resume when mocked LLM respects metrics: $name",
    async ({ classification, role }) => {
      const primaryRepo = classification.repositoryAnalyses[0];
      const knownLang =
        classification.techStack.languages[0]?.name ?? "TypeScript";
      const scores = classification.contributionScores;

      mocks.groqChatCompletion.mockImplementation(
        async ({ messages }: { messages: Array<{ content: string }> }) => {
          const prompt = messages[0].content;
          if (prompt.includes("resume bullet points")) {
            return groqJson(
              JSON.stringify([
                {
                  text: `Engineered core modules in ${knownLang} across ${scores.totalReposContributed} repositories.`,
                  repository: primaryRepo.nameWithOwner,
                  technologies: [knownLang],
                  confidence: 92,
                },
              ])
            );
          }
          if (prompt.includes("project descriptions")) {
            return groqJson(
              JSON.stringify([
                {
                  name: primaryRepo.name,
                  nameWithOwner: primaryRepo.nameWithOwner,
                  url: primaryRepo.url,
                  description:
                    primaryRepo.description ??
                    `Built ${primaryRepo.name} using ${knownLang}.`,
                  highlights: [
                    `Maintained ${primaryRepo.name} in ${knownLang}.`,
                  ],
                  technologies: [knownLang],
                },
              ])
            );
          }
          if (prompt.includes("professional summary")) {
            return groqJson(
              `${role} contributing ${scores.totalCommits} commits and ${scores.totalPRsMerged} merged pull requests across ${scores.totalReposContributed} repositories using ${knownLang}.`
            );
          }
          return groqJson(
            JSON.stringify({
              summary: `Technical focus centered on ${knownLang}.`,
              skills: [{ category: "Languages", skills: [knownLang] }],
            })
          );
        }
      );

      const content = await generateResumeContent(classification, role);

      expect(content.source).toBe("ai");
      expect(gradeResumeContent(content, classification)).toEqual([]);
    }
  );

  it("keeps a documented audience count but drops unrelated claims using the same number", async () => {
    const { classification, role } = CV_EVAL_CASES[0];
    const repo = classification.repositoryAnalyses[0];
    const honest = "Built dashboard features for 300+ developers.";
    const invented = "Wrote 300 integration tests.";

    mocks.groqChatCompletion.mockImplementation(
      async ({ messages }: { messages: Array<{ content: string }> }) => {
        const prompt = messages[0].content;
        if (prompt.includes("resume bullet points")) {
          return groqJson(
            JSON.stringify(
              [honest, invented].map((text) => ({
                text,
                repository: repo.nameWithOwner,
                technologies: ["TypeScript"],
                confidence: 90,
              }))
            )
          );
        }
        if (prompt.includes("project descriptions")) {
          return groqJson(
            JSON.stringify([
              {
                name: repo.name,
                nameWithOwner: repo.nameWithOwner,
                url: repo.url,
                description: repo.description,
                highlights: [honest, invented],
                technologies: ["TypeScript"],
              },
            ])
          );
        }
        if (prompt.includes("professional summary")) {
          return groqJson(
            "Full Stack Developer contributing to open-source projects with practical TypeScript experience."
          );
        }
        return groqJson(
          JSON.stringify({
            summary: "Technical focus centered on TypeScript.",
            skills: [{ category: "Languages", skills: ["TypeScript"] }],
          })
        );
      }
    );

    const content = await generateResumeContent(classification, role);
    expect(content.source).toBe("ai");
    expect(content.bulletPoints.map((bullet) => bullet.text)).toEqual([honest]);
    expect(content.projectDescriptions[0].highlights).toEqual([honest]);
  });

  it.each(CV_EVAL_CASES)(
    "scrubs tech-prefixed, slug-derived, and ungrounded skillSummary hallucinations: $name",
    async ({ classification, role }) => {
      const primaryRepo = classification.repositoryAnalyses[0];
      const knownLang =
        classification.techStack.languages[0]?.name ?? "TypeScript";

      mocks.groqChatCompletion.mockImplementation(
        async ({ messages }: { messages: Array<{ content: string }> }) => {
          const prompt = messages[0].content;
          if (prompt.includes("resume bullet points")) {
            return groqJson(
              JSON.stringify([
                {
                  text: `Implemented ${knownLang} features across ${primaryRepo.nameWithOwner}.`,
                  repository: primaryRepo.nameWithOwner,
                  technologies: [knownLang, "ImaginaryFramework"],
                  confidence: 90,
                },
                {
                  text: "Improved React 40% latency and scaled Node.js 10,000 active users during the next 6 months.",
                  repository: "acme/secret-repo",
                  technologies: ["React"],
                  confidence: 95,
                },
                {
                  text: "Achieved 40% speedup and processed 8080 requests per second over 30 days.",
                  repository: primaryRepo.nameWithOwner,
                  technologies: [knownLang],
                  confidence: 90,
                },
                ...(classification.repositoryAnalyses.length > 1
                  ? [
                      {
                        text: `Merged ${classification.contributionScores.totalPRsMerged} pull requests in ${classification.repositoryAnalyses[1].name}.`,
                        repository:
                          classification.repositoryAnalyses[1].nameWithOwner,
                        technologies: [knownLang],
                        confidence: 90,
                      },
                    ]
                  : []),
              ])
            );
          }
          if (prompt.includes("project descriptions")) {
            return groqJson(
              JSON.stringify([
                {
                  name: primaryRepo.name,
                  nameWithOwner: primaryRepo.nameWithOwner,
                  url: primaryRepo.url,
                  description:
                    "Scaled production traffic by 250% for 5,000 users.",
                  highlights: [
                    "Made Docker 10x faster across deployments",
                    "   ",
                    `Implemented core workflows in ${knownLang}`,
                  ],
                  technologies: [knownLang, "FakeDB"],
                },
              ])
            );
          }
          if (prompt.includes("professional summary")) {
            return groqJson(
              `${role} with Python 5+ years of experience serving 99% uptime across 25 services.`
            );
          }
          return groqJson(
            JSON.stringify({
              summary:
                "Seasoned engineer with Python 8+ years of experience supporting 50,000 active users.",
              skills: [
                {
                  category: "Languages",
                  skills: [knownLang, "Haskell", knownLang],
                },
              ],
            })
          );
        }
      );

      const content = await generateResumeContent(classification, role);

      expect(gradeResumeContent(content, classification)).toEqual([]);
      expect(content.skillSummary).not.toContain("8+ years");
      expect(content.skillSummary).not.toContain("50,000");
      expect(content.skills).toEqual([
        { category: "Languages", skills: [knownLang] },
      ]);
      expect(content.bulletPoints).toHaveLength(1);
      expect(content.bulletPoints[0].technologies).toEqual([knownLang]);
    }
  );
});
