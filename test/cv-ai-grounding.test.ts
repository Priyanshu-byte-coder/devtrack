import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionClassification } from "@/types/cv-types";

const mocks = vi.hoisted(() => ({ groqChatCompletion: vi.fn() }));

vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));

import { generateResumeContent } from "@/lib/cv/cv-ai-generator";

const classification: ContributionClassification = {
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 1,
      },
      {
        name: "Python",
        confidence: "high",
        source: "language",
        occurrences: 1,
      },
    ],
    frameworks: [
      { name: "Next.js", confidence: "high", source: "topic", occurrences: 1 },
      {
        name: "React",
        confidence: "high",
        source: "file_path",
        occurrences: 1,
      },
    ],
    tools: [],
  },
  domains: [{ domain: "Frontend", score: 80, evidence: [] }],
  primaryDomain: "Frontend",
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "acme/devtrack",
      url: "https://github.com/acme/devtrack",
      description: "GitHub stats dashboard used by 300+ developers",
      detectedDomains: ["Frontend"],
      languages: ["TypeScript"],
      topics: ["nextjs"],
      complexity: "high",
      prsMerged: 12,
      totalAdditions: 1234,
      totalDeletions: 210,
      relevanceByRole: { "Frontend Developer": 90 },
    },
    {
      name: "pixel-bot",
      nameWithOwner: "acme/pixel-bot",
      url: "https://github.com/acme/pixel-bot",
      description: "Discord bot",
      detectedDomains: ["Backend"],
      languages: ["Python"],
      topics: [],
      complexity: "low",
      prsMerged: 3,
      totalAdditions: 450,
      totalDeletions: 40,
      relevanceByRole: { "Frontend Developer": 40 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 15,
    totalCommits: 230,
    totalAdditions: 1684,
    totalDeletions: 250,
    totalReposContributed: 2,
    totalIssues: 4,
    totalReviews: 6,
    avgPRSize: 129,
    topLanguages: ["TypeScript", "Python"],
  },
  generatedAt: "2026-12-01T00:00:00.000Z",
};

// Replies of the kind the model sends back. The prompt's honesty rules ask
// it not to invent numbers, but nothing checked the text it returned.
const BULLETS = [
  {
    text: "Engineered a Next.js dashboard in TypeScript, merging 12 pull requests and adding 1.2K lines of code.",
    repository: "devtrack",
    technologies: ["Next.js", "TypeScript"],
    confidence: 95,
  },
  {
    text: "Optimized rendering with React 18, cutting page load time by 40%.",
    repository: "devtrack",
    technologies: ["React"],
    confidence: 90,
  },
  {
    text: "Scaled the dashboard to serve 10,000 active users.",
    repository: "devtrack",
    technologies: [],
    confidence: 85,
  },
  {
    text: "Merged 45 pull requests across 2 repositories.",
    repository: "acme/devtrack",
    technologies: [],
    confidence: 90,
  },
  {
    text: "Grew the dashboard's audience to 300+ developers.",
    repository: "devtrack",
    technologies: [],
    confidence: 80,
  },
  {
    text: "Built a Discord bot in Python, merging 3 pull requests.",
    repository: "pixel-bot",
    technologies: ["Python"],
    confidence: 90,
  },
  {
    // The example from the prompt, copied onto a repo the user doesn't have.
    text: "Engineered a responsive dashboard component using React and TypeScript, merging 4 pull requests and adding 1,200 lines of code.",
    repository: "repo-name",
    technologies: ["React", "TypeScript"],
    confidence: 95,
  },
  {
    text: "Reviewed pull requests across 2 repositories.",
    repository: "various",
    technologies: [],
    confidence: 70,
  },
  {
    text: "Improved React 40% latency and scaled Node.js 10,000 users.",
    repository: "devtrack",
    technologies: ["React"],
    confidence: 88,
  },
];

const PROJECTS = [
  {
    name: "devtrack",
    nameWithOwner: "acme/devtrack",
    url: "https://github.com/acme/devtrack",
    description: "A dashboard trusted by 5,000 engineers.",
    highlights: [
      "Merged 12 pull requests adding 1,234 lines",
      "Reduced bundle size by 35%",
      "Built reusable Vue 3 components",
      "   ",
    ],
    technologies: ["Next.js"],
  },
  {
    nameWithOwner: "acme/pixel-bot",
    description: "A bot used by 300+ developers.",
    highlights: [
      "Merged 12 pull requests.",
      "Added 1,234 lines.",
      "Contributed 1,024 net lines.",
      "Merged 15 pull requests.",
      "Made 230 commits.",
      "Reviewed 6 pull requests.",
      "Contributed across 2 repositories.",
      "Merged 3 pull requests and added 450 lines.",
      "Changed 490 lines, a net increase of 410 lines.",
      "Contributed 490 net lines.",
    ],
  },
];

const SUMMARY =
  "Frontend developer with 5+ years of experience, 230 commits and 15 merged pull requests across 2 repositories.";

function reply(content: string) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("generateResumeContent: numbers must come from the user's data", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.groqChatCompletion.mockImplementation(
      async ({ messages }: { messages: Array<{ content: string }> }) => {
        const prompt = messages[0].content;
        if (prompt.includes("resume bullet points"))
          return reply(JSON.stringify(BULLETS));
        if (prompt.includes("project descriptions"))
          return reply(JSON.stringify(PROJECTS));
        if (prompt.includes("professional summary")) return reply(SUMMARY);
        return reply(
          JSON.stringify({
            summary: "Strong TypeScript and Python skills.",
            skills: [{ category: "Languages", skills: ["TypeScript"] }],
          })
        );
      }
    );
  });

  it("drops bullets whose numbers aren't in the data and keeps the rest", async () => {
    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );
    const texts = content.bulletPoints.map((b) => b.text);

    expect(texts).toEqual([
      BULLETS[0].text,
      BULLETS[4].text,
      BULLETS[5].text,
      BULLETS[7].text,
    ]);
  });

  it("doesn't credit a bullet about an unknown repo to the top repo", async () => {
    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );
    const general = content.bulletPoints.find((b) =>
      b.text.startsWith("Reviewed")
    );

    expect(general?.repository).toBe("");
  });

  it("drops invented project highlights and descriptions", async () => {
    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );
    const [project] = content.projectDescriptions;

    expect(project.highlights).toEqual([
      "Merged 12 pull requests adding 1,234 lines",
      "Built reusable Vue 3 components",
    ]);
    expect(project.description).toBe(
      "GitHub stats dashboard used by 300+ developers"
    );
  });

  it("keeps only the matched project's metrics and falls back to its own description", async () => {
    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );

    // The dashboard has 12 merged PRs and 300+ developers. The bot has
    // 3 merged PRs, with 450 additions and 40 deletions. 15 is the total.
    expect(content.projectDescriptions[1]).toMatchObject({
      nameWithOwner: "acme/pixel-bot",
      description: "Discord bot",
      highlights: [
        "Merged 3 pull requests and added 450 lines.",
        "Changed 490 lines, a net increase of 410 lines.",
      ],
    });
  });

  it("falls back to the rule-based summary when it invents experience", async () => {
    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );

    expect(content.professionalSummary).not.toContain("5+ years");
    expect(content.professionalSummary).toContain(
      "230 commits and 15 merged pull requests"
    );
  });

  it("replaces skillSummary when the model invents ungrounded numbers", async () => {
    mocks.groqChatCompletion.mockImplementationOnce(async () =>
      reply(JSON.stringify(BULLETS))
    );
    mocks.groqChatCompletion.mockReset();
    mocks.groqChatCompletion.mockImplementation(
      async ({ messages }: { messages: Array<{ content: string }> }) => {
        const prompt = messages[0].content;
        if (prompt.includes("resume bullet points"))
          return reply(JSON.stringify([BULLETS[0]]));
        if (prompt.includes("project descriptions"))
          return reply(
            JSON.stringify([
              {
                name: "devtrack",
                nameWithOwner: "acme/devtrack",
                url: "https://github.com/acme/devtrack",
                description: "GitHub stats dashboard used by 300+ developers",
                highlights: ["Built reusable Vue 3 components"],
                technologies: ["Next.js"],
              },
            ])
          );
        if (prompt.includes("professional summary")) {
          return reply(
            "Full Stack engineer with 230 commits and 15 merged pull requests across 2 repositories using TypeScript and Next.js."
          );
        }
        return reply(
          JSON.stringify({
            summary:
              "Engineer with Python 8+ years of experience scaling Node.js 50,000 users.",
            skills: [
              { category: "Languages", skills: ["TypeScript", "Python"] },
            ],
          })
        );
      }
    );

    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );

    expect(content.skillSummary).not.toContain("8+ years");
    expect(content.skillSummary).not.toContain("50,000");
    expect(content.skillSummary).toContain("Technical skills spanning");
    expect(content.skills).toEqual([
      { category: "Languages", skills: ["TypeScript", "Python"] },
    ]);
  });

  it("strips whitespace-only project highlights and tech-prefixed bypasses", async () => {
    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );
    const [project] = content.projectDescriptions;

    expect(project.highlights).not.toContain("   ");
    expect(content.bulletPoints.some((b) => b.text.includes("React 40%"))).toBe(
      false
    );
  });

  it("does not prompt single-repo multi-signal tech as multiple repos so AI skillSummary stays grounded", async () => {
    const singleRepoClassification: ContributionClassification = {
      ...classification,
      techStack: {
        languages: [
          {
            name: "TypeScript",
            confidence: "high",
            source: "language",
            occurrences: 12,
          },
        ],
        frameworks: [
          {
            name: "React",
            confidence: "high",
            source: "pr_content",
            occurrences: 20,
          },
        ],
        tools: [],
      },
      repositoryAnalyses: [classification.repositoryAnalyses[0]],
      contributionScores: {
        ...classification.contributionScores,
        totalPRsMerged: 8,
        totalAdditions: 1000,
        totalDeletions: 0,
        totalReposContributed: 1,
        avgPRSize: 125,
      },
    };

    mocks.groqChatCompletion.mockImplementation(
      async ({ messages }: { messages: Array<{ content: string }> }) => {
        const prompt = messages[0].content;
        if (prompt.includes("resume bullet points")) {
          return reply(
            JSON.stringify([
              {
                text: "Merged 8 pull requests in TypeScript with an average size of 125 changed lines.",
                repository: "devtrack",
                technologies: ["TypeScript"],
                confidence: 95,
              },
            ])
          );
        }
        if (prompt.includes("project descriptions")) {
          return reply(
            JSON.stringify([
              {
                name: "devtrack",
                nameWithOwner: "acme/devtrack",
                url: "https://github.com/acme/devtrack",
                description: "GitHub stats dashboard used by 300+ developers",
                highlights: ["Merged 8 pull requests"],
                technologies: ["TypeScript"],
              },
            ])
          );
        }
        if (prompt.includes("professional summary")) {
          return reply(
            "Frontend Developer with 230 commits and 8 merged pull requests across 1 repository using TypeScript and React."
          );
        }

        // Verify the skill prompt reports true repo count and signal count, never "20 repos".
        expect(prompt).toContain("- Repositories Contributed: 1");
        expect(prompt).toContain("React (20 signals)");
        expect(prompt).not.toContain("20 repos");

        return reply(
          JSON.stringify({
            summary:
              "Frontend specialist with TypeScript and React experience demonstrated across 1 repository.",
            skills: [
              { category: "Languages", skills: ["TypeScript"] },
              { category: "Frameworks", skills: ["React"] },
            ],
          })
        );
      }
    );

    const content = await generateResumeContent(
      singleRepoClassification,
      "Frontend Developer"
    );

    expect(content.source).toBe("ai");
    expect(content.skillSummary).toBe(
      "Frontend specialist with TypeScript and React experience demonstrated across 1 repository."
    );
    expect(content.bulletPoints).toHaveLength(1);
    expect(content.bulletPoints[0].text).toContain("125 changed lines");
  });

  it("drops repo-attributed bullets that borrow another repository's metrics or profile totals", async () => {
    mocks.groqChatCompletion.mockImplementation(
      async ({ messages }: { messages: Array<{ content: string }> }) => {
        const prompt = messages[0].content;
        if (prompt.includes("resume bullet points")) {
          return reply(
            JSON.stringify([
              {
                text: "Built a Discord bot in Python, merging 3 pull requests and adding 450 lines.",
                repository: "acme/pixel-bot",
                technologies: ["Python"],
                confidence: 92,
              },
              {
                text: "Shipped Discord bot updates, merging 12 pull requests and adding 1,234 lines.",
                repository: "acme/pixel-bot",
                technologies: ["Python"],
                confidence: 90,
              },
              {
                text: "Built bot automation used by 300+ developers with 15 pull requests and 230 commits.",
                repository: "acme/pixel-bot",
                technologies: ["Python"],
                confidence: 88,
              },
              {
                text: "Merged 15 pull requests across 2 repositories using TypeScript and Python.",
                repository: "acme/pixel-bot",
                technologies: ["Python"],
                confidence: 90,
              },
            ])
          );
        }
        if (prompt.includes("project descriptions"))
          return reply(JSON.stringify(PROJECTS));
        if (prompt.includes("professional summary"))
          return reply(
            "Frontend Developer with 230 commits and 15 merged pull requests across 2 repositories."
          );
        return reply(
          JSON.stringify({
            summary: "Strong TypeScript and Python skills.",
            skills: [
              { category: "Languages", skills: ["TypeScript", "Python"] },
            ],
          })
        );
      }
    );

    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );

    expect(content.bulletPoints.map((b) => b.text)).toEqual([
      "Built a Discord bot in Python, merging 3 pull requests and adding 450 lines.",
      "Merged 15 pull requests across 2 repositories using TypeScript and Python.",
    ]);
  });

  it("drops bullets that name a repo in the text but hide behind a generic repository field", async () => {
    mocks.groqChatCompletion.mockImplementation(
      async ({ messages }: { messages: Array<{ content: string }> }) => {
        const prompt = messages[0].content;
        if (prompt.includes("resume bullet points")) {
          return reply(
            JSON.stringify([
              {
                text: "Merged 15 pull requests in pixel-bot.",
                repository: "various",
                technologies: ["Python"],
                confidence: 90,
              },
              {
                text: "Merged 15 pull requests in acme/pixel-bot.",
                repository: "various",
                technologies: ["Python"],
                confidence: 90,
              },
              {
                text: "Merged 3 pull requests in pixel-bot.",
                repository: "various",
                technologies: ["Python"],
                confidence: 90,
              },
              {
                text: "Merged 15 pull requests across 2 repositories.",
                repository: "various",
                technologies: [],
                confidence: 90,
              },
            ])
          );
        }
        if (prompt.includes("project descriptions"))
          return reply(JSON.stringify(PROJECTS));
        if (prompt.includes("professional summary")) return reply(SUMMARY);
        return reply(
          JSON.stringify({
            summary: "Strong TypeScript and Python skills.",
            skills: [{ category: "Languages", skills: ["TypeScript"] }],
          })
        );
      }
    );

    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );

    expect(content.bulletPoints.map((b) => b.text)).toEqual([
      "Merged 3 pull requests in pixel-bot.",
      "Merged 15 pull requests across 2 repositories.",
    ]);
  });
});
