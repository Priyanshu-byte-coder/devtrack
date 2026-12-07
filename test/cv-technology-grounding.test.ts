import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyContributions } from "@/lib/cv/cv-classifier";
import { generateResumeContent } from "@/lib/cv/cv-ai-generator";
import type {
  ContributionClassification,
  RepositoryData,
} from "@/types/cv-types";

const mocks = vi.hoisted(() => ({ groqChatCompletion: vi.fn() }));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groqChatCompletion }));

type Replies = { bullets?: unknown; projects?: unknown; skills?: unknown };
let replies: Replies = {};
const originalGroqKey = process.env.GROQ_API_KEY;

const repo = (
  owner: string,
  name: string,
  languages: string[],
  topics: string[] = [],
  prTitles: string[] = []
): RepositoryData => ({
  name,
  nameWithOwner: `${owner}/${name}`,
  description: null,
  url: `https://github.com/${owner}/${name}`,
  stargazerCount: 0,
  forkCount: 0,
  isForked: false,
  languages,
  topics,
  pullRequests: prTitles.map((title) => ({
    title,
    body: null,
    additions: 10,
    deletions: 0,
    changedFiles: 1,
    labels: [],
    state: "MERGED" as const,
    mergedAt: "2026-01-01",
    createdAt: "2026-01-01",
  })),
  commits: [],
});

const classify = (repositories: RepositoryData[]): ContributionClassification =>
  classifyContributions({
    user: { login: "me", avatarUrl: "", bio: null },
    repositories,
    fetchedAt: "2026-01-01",
    contributionStats: {
      totalCommitContributions: 0,
      totalPullRequestContributions: 0,
      totalIssueContributions: 0,
      totalPullRequestReviewContributions: 0,
      totalContributions: 0,
    },
  });

const python = repo("me", "python-scraper", ["Python"]);
const web = repo(
  "me",
  "react-site",
  ["TypeScript"],
  ["react"],
  ["Add Next.js routing"]
);

const bullet = (repository: string, technologies: string[]) => ({
  text: "Built a feature.",
  repository,
  technologies,
  confidence: 90,
});
const project = (
  name: string,
  nameWithOwner: string,
  technologies: string[]
) => ({
  name,
  nameWithOwner,
  description: "A project.",
  highlights: [],
  technologies,
});

type Content = Awaited<ReturnType<typeof generateResumeContent>>;

async function generate(
  classification: ContributionClassification,
  r: Replies = {}
): Promise<Content> {
  replies = r;
  return generateResumeContent(classification, "Frontend Developer");
}

const techOf = (content: Content, repository: string) =>
  content.bulletPoints.find((b) => b.repository === repository)?.technologies;

beforeEach(() => {
  process.env.GROQ_API_KEY = "test-key";
  replies = {};
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.groqChatCompletion.mockReset();
  mocks.groqChatCompletion.mockImplementation(
    async (req: { messages: { content: string }[] }) => {
      const prompt = req.messages[0].content;
      const body = prompt.includes("resume bullet points")
        ? replies.bullets
        : prompt.includes("array of project descriptions")
          ? replies.projects
          : prompt.includes("DETECTED TECHNICAL PROFILE")
            ? replies.skills
            : undefined;
      const content = body === undefined ? "" : JSON.stringify(body);
      return new Response(
        JSON.stringify({ choices: [{ message: { content } }] })
      );
    }
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  if (originalGroqKey === undefined) delete process.env.GROQ_API_KEY;
  else process.env.GROQ_API_KEY = originalGroqKey;
});

describe("cross-repository technology leakage", () => {
  const all = ["Python", "TypeScript", "React", "Next.js"];

  it("keeps only the bullet's own repository technologies", async () => {
    const out = await generate(classify([python, web]), {
      bullets: [bullet("python-scraper", all)],
    });
    expect(techOf(out, "python-scraper")).toEqual(["Python"]);
  });

  it("keeps only the project's own repository technologies", async () => {
    const out = await generate(classify([python, web]), {
      projects: [project("python-scraper", "me/python-scraper", all)],
    });
    expect(out.projectDescriptions[0].technologies).toEqual(["Python"]);
  });

  it("drops a borrowed technology even when the model lowercases it", async () => {
    const out = await generate(classify([python, web]), {
      bullets: [bullet("python-scraper", ["python", "react"])],
    });
    expect(techOf(out, "python-scraper")).toEqual(["python"]);
  });
});

describe("valid repository-specific technologies", () => {
  it("keeps language, topic and PR-title evidence on a bullet", async () => {
    const out = await generate(classify([python, web]), {
      bullets: [bullet("react-site", ["TypeScript", "React", "Next.js"])],
    });
    expect(techOf(out, "react-site")).toEqual([
      "TypeScript",
      "React",
      "Next.js",
    ]);
  });

  it("keeps the same evidence on a project", async () => {
    const out = await generate(classify([python, web]), {
      projects: [
        project("react-site", "me/react-site", [
          "TypeScript",
          "React",
          "Next.js",
        ]),
      ],
    });
    expect(out.projectDescriptions[0].technologies).toEqual([
      "TypeScript",
      "React",
      "Next.js",
    ]);
  });

  it("matches technologies case-insensitively", async () => {
    const out = await generate(classify([python, web]), {
      bullets: [bullet("react-site", ["typescript", "REACT", "next.js"])],
    });
    expect(techOf(out, "react-site")).toEqual([
      "typescript",
      "REACT",
      "next.js",
    ]);
  });

  it("falls back to languages and topics for an analysis cached without technologies", async () => {
    const cached = JSON.parse(
      JSON.stringify(classify([python, web]))
    ) as ContributionClassification;
    for (const r of cached.repositoryAnalyses) {
      delete (r as { technologies?: string[] }).technologies;
    }
    const out = await generate(cached, {
      bullets: [
        bullet("python-scraper", ["Python", "React"]),
        bullet("react-site", ["TypeScript", "React"]),
      ],
    });
    expect(techOf(out, "python-scraper")).toEqual(["Python"]);
    expect(techOf(out, "react-site")).toEqual(["TypeScript", "React"]);
  });
});

describe("duplicate, unknown and ambiguous repository names", () => {
  const mine = repo("me", "app", ["Python"]);
  const theirs = repo("org", "app", ["Ruby"]);

  it("resolves a project by owner/name when two repos share a short name", async () => {
    const out = await generate(classify([mine, theirs]), {
      projects: [
        project("app", "me/app", ["Python", "Ruby"]),
        project("app", "org/app", ["Ruby", "Python"]),
      ],
    });
    const byOwner = Object.fromEntries(
      out.projectDescriptions.map((p) => [p.nameWithOwner, p.technologies])
    );
    expect(byOwner).toEqual({ "me/app": ["Python"], "org/app": ["Ruby"] });
  });

  it("filters a bullet that names owner/name by that repository", async () => {
    const out = await generate(classify([mine, theirs]), {
      bullets: [bullet("me/app", ["Python", "Ruby"])],
    });
    expect(techOf(out, "me/app")).toEqual(["Python"]);
  });

  it("gives an ambiguous short name no technologies", async () => {
    const out = await generate(classify([mine, theirs]), {
      bullets: [bullet("app", ["Python", "Ruby"])],
    });
    expect(out.bulletPoints[0].technologies).toEqual([]);
  });

  it("gives a bullet for an unknown repository no technologies", async () => {
    const out = await generate(classify([python, web]), {
      bullets: [bullet("does-not-exist", ["React", "Python"])],
    });
    expect(out.bulletPoints[0].technologies).toEqual([]);
  });

  it("does not fall back to the short name when owner/name is invalid (bullet)", async () => {
    const out = await generate(classify([python, web]), {
      bullets: [bullet("someone-else/python-scraper", ["Python"])],
    });
    expect(out.bulletPoints[0].technologies).toEqual([]);
  });

  it("does not fall back to the short name when owner/name is invalid (project)", async () => {
    const out = await generate(classify([python, web]), {
      projects: [
        project("python-scraper", "someone-else/python-scraper", ["Python"]),
      ],
    });
    // The model's entry is dropped, so the rule-based description is used.
    expect(out.projectDescriptions.map((p) => p.description)).not.toContain(
      "A project."
    );
  });

  it("keeps profile-wide technologies on a bullet that names no repository", async () => {
    const out = await generate(classify([python, web]), {
      bullets: [bullet("", ["Python", "React", "Kubernetes"])],
    });
    expect(out.bulletPoints[0].technologies).toEqual(["Python", "React"]);
  });

  it("never emits a project for an unknown repository", async () => {
    const out = await generate(classify([python, web]), {
      projects: [project("does-not-exist", "me/does-not-exist", ["React"])],
    });
    expect(out.projectDescriptions.map((p) => p.name)).not.toContain(
      "does-not-exist"
    );
  });
});

describe("profile-wide skills", () => {
  it("still accepts any detected technology and rejects undetected ones", async () => {
    const out = await generate(classify([python, web]), {
      skills: {
        summary: "Full-stack skills across Python and React projects.",
        skills: [
          { category: "Languages", skills: ["Python", "TypeScript"] },
          {
            category: "Frameworks",
            skills: ["React", "Next.js", "Kubernetes"],
          },
        ],
      },
    });
    expect(out.skills).toEqual([
      { category: "Languages", skills: ["Python", "TypeScript"] },
      { category: "Frameworks", skills: ["React", "Next.js"] },
    ]);
  });
});
