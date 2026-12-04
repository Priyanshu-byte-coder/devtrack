import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ContributionClassification,
  RepositoryAnalysis,
} from "@/types/cv-types";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  replies: { projects: "", skills: "" },
}));

// Each resume section has its own prompt. Answer the project and skill
// prompts with a canned model reply and fail the rest, so those sections
// use the rule-based fallback.
vi.mock("@/lib/groq", () => ({
  groqChatCompletion: vi.fn(async ({ messages }) => {
    const prompt: string = messages[0].content;
    const reply = prompt.includes("RELEVANT PROJECTS:")
      ? mocks.replies.projects
      : prompt.includes("DETECTED TECHNICAL PROFILE:")
        ? mocks.replies.skills
        : null;

    if (reply === null) return new Response(null, { status: 503 });
    return Response.json({ choices: [{ message: { content: reply } }] });
  }),
}));

import { generateResumeContent } from "@/lib/cv/cv-ai-generator";

const ROLE = "Full Stack Developer";

function repo(name: string): RepositoryAnalysis {
  return {
    name,
    nameWithOwner: `ada/${name}`,
    url: `https://github.com/ada/${name}`,
    description: `The ${name} project`,
    detectedDomains: ["FullStack"],
    languages: ["TypeScript"],
    topics: [],
    complexity: "medium",
    prsMerged: 3,
    totalAdditions: 500,
    totalDeletions: 100,
    relevanceByRole: { [ROLE]: 80 },
  };
}

function project(name: string, nameWithOwner = `ada/${name}`) {
  return {
    name,
    nameWithOwner,
    url: `https://github.com/${nameWithOwner}`,
    description: `Built ${name}.`,
    highlights: ["Merged 3 pull requests"],
    technologies: ["TypeScript"],
  };
}

const classification: ContributionClassification = {
  primaryDomain: "FullStack",
  domains: [{ domain: "FullStack", score: 80, evidence: ["React"] }],
  techStack: {
    languages: [
      {
        name: "TypeScript",
        occurrences: 10,
        confidence: "high",
        source: "language",
      },
    ],
    frameworks: [
      { name: "React", occurrences: 6, confidence: "high", source: "topic" },
    ],
    tools: [
      {
        name: "Docker",
        occurrences: 2,
        confidence: "medium",
        source: "file_path",
      },
    ],
  },
  repositoryAnalyses: ["api", "web", "cli", "docs", "infra"].map(repo),
  contributionScores: {
    totalPRsMerged: 15,
    totalCommits: 120,
    totalAdditions: 2500,
    totalDeletions: 500,
    totalReposContributed: 5,
    totalIssues: 2,
    totalReviews: 4,
    avgPRSize: 200,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-12-01T00:00:00.000Z",
};

describe("generateResumeContent", () => {
  beforeEach(() => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    mocks.replies.projects = "";
    mocks.replies.skills = "";
  });

  it("lists a repository once when the model describes it more than once", async () => {
    mocks.replies.projects = JSON.stringify([
      project("api"),
      project("web"),
      project("API"),
      project("unknown-name", "ada/web"),
    ]);

    const { projectDescriptions } = await generateResumeContent(
      classification,
      ROLE
    );

    expect(projectDescriptions.map((p) => p.nameWithOwner)).toEqual([
      "ada/api",
      "ada/web",
    ]);
  });

  it("keeps at most four project descriptions", async () => {
    mocks.replies.projects = JSON.stringify(
      ["api", "web", "cli", "docs", "infra"].map((name) => project(name))
    );

    const { projectDescriptions } = await generateResumeContent(
      classification,
      ROLE
    );

    expect(projectDescriptions.map((p) => p.name)).toEqual([
      "api",
      "web",
      "cli",
      "docs",
    ]);
  });

  it("lists each skill once across all categories", async () => {
    mocks.replies.skills = JSON.stringify({
      summary: "TypeScript and React across the stack.",
      skills: [
        { category: "Languages", skills: ["TypeScript", "typescript"] },
        { category: "Frontend", skills: ["React", "TypeScript"] },
        { category: "Tooling", skills: ["Docker", "REACT"] },
        { category: "Repeats only", skills: ["Docker"] },
      ],
    });

    const { skills } = await generateResumeContent(classification, ROLE);

    expect(skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
      { category: "Frontend", skills: ["React"] },
      { category: "Tooling", skills: ["Docker"] },
    ]);
  });
});
