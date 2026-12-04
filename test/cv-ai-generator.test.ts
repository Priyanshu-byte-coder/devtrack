import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateResumeContent } from "@/lib/cv/cv-ai-generator";
import { classifyContributions } from "@/lib/cv/cv-classifier";
import {
  cvBulletPointPrompt,
  cvProjectDescriptionPrompt,
} from "@/lib/cv/cv-prompts";
import { groqChatCompletion } from "@/lib/groq";
import type { RepositoryData } from "@/types/cv-types";

vi.mock("@/lib/groq", () => ({ groqChatCompletion: vi.fn() }));

const cssNames = Array.from(
  { length: 6 },
  (_, index) => `css-tutorial-${index + 1}`
);
const operatorName = "cluster-autoscaler";
const expectedOrder = [operatorName, ...cssNames];
const customRole = "Kubernetes Platform Engineer";
const presetRole = "DevOps Engineer";

function makeRepository(
  name: string,
  languages: string[],
  topics: string[],
  description: string
): RepositoryData {
  return {
    name,
    nameWithOwner: `octocat/${name}`,
    url: `https://github.com/octocat/${name}`,
    description,
    languages,
    topics,
    stargazerCount: 0,
    forkCount: 0,
    isForked: false,
    pullRequests: [],
    commits: [
      {
        message: "Update documentation and examples",
        committedDate: "2026-01-01T00:00:00.000Z",
        additions: 18,
        deletions: 0,
      },
    ],
  };
}

function makeClassification() {
  return classifyContributions({
    user: { login: "octocat", avatarUrl: "", bio: null },
    repositories: [
      ...cssNames.map((name) =>
        makeRepository(name, ["CSS"], ["css"], "CSS tutorial")
      ),
      makeRepository(
        operatorName,
        ["Go"],
        ["kubernetes"],
        "Kubernetes operators and Helm deployment"
      ),
    ],
    contributionStats: {
      totalCommitContributions: 7,
      totalPullRequestContributions: 0,
      totalIssueContributions: 0,
      totalPullRequestReviewContributions: 0,
      totalContributions: 7,
    },
    fetchedAt: "2026-01-01T00:00:00.000Z",
  });
}

function bulletEvidence(prompt: string): string[] {
  return Array.from(
    prompt.matchAll(/^\d+\. REPOSITORY: octocat\/(\S+)$/gm),
    (match) => match[1]
  );
}

function projectEvidence(prompt: string): string[] {
  return Array.from(
    prompt.matchAll(/^\d+\. PROJECT: octocat\/(\S+)$/gm),
    (match) => match[1]
  );
}

describe("CV repository evidence selection", () => {
  beforeEach(() => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.mocked(groqChatCompletion).mockImplementation(async () =>
      Response.json({ choices: [{ message: { content: "" } }] })
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("places the Kubernetes operator first in the custom-role experience-bullet prompt", () => {
    expect(
      bulletEvidence(cvBulletPointPrompt(makeClassification(), customRole))
    ).toEqual(expectedOrder.slice(0, 5));
  });

  it("places the Kubernetes operator first in the custom-role project-description prompt", () => {
    expect(
      projectEvidence(
        cvProjectDescriptionPrompt(makeClassification(), customRole)
      )
    ).toEqual(expectedOrder.slice(0, 4));
  });

  it("places the Kubernetes operator first in custom-role fallback bullets", async () => {
    const content = await generateResumeContent(
      makeClassification(),
      customRole
    );

    expect(groqChatCompletion).toHaveBeenCalledTimes(4);
    expect(content.role).toBe(customRole);
    expect(content.bulletPoints.map((bullet) => bullet.repository)).toEqual(
      expectedOrder.slice(0, 6)
    );
  });

  it("places the Kubernetes operator first in custom-role fallback projects", async () => {
    const content = await generateResumeContent(
      makeClassification(),
      customRole
    );

    expect(groqChatCompletion).toHaveBeenCalledTimes(4);
    expect(content.projectDescriptions.map((project) => project.name)).toEqual(
      expectedOrder.slice(0, 4)
    );
  });

  it("keeps the predefined DevOps ordering across both prompts and fallbacks", async () => {
    const classification = makeClassification();
    const content = await generateResumeContent(classification, presetRole);

    expect(
      bulletEvidence(cvBulletPointPrompt(classification, presetRole))
    ).toEqual(expectedOrder.slice(0, 5));
    expect(
      projectEvidence(cvProjectDescriptionPrompt(classification, presetRole))
    ).toEqual(expectedOrder.slice(0, 4));
    expect(content.bulletPoints.map((bullet) => bullet.repository)).toEqual(
      expectedOrder.slice(0, 6)
    );
    expect(content.projectDescriptions.map((project) => project.name)).toEqual(
      expectedOrder.slice(0, 4)
    );
  });
});
