import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ContributionClassification,
  ResumeContent,
} from "@/types/cv-types";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  checkAiQuota: vi.fn(),
  generateResumeContent: vi.fn(),
  githubRequest: vi.fn(),
  upstashConfig: vi.fn(),
  upstashLimit: vi.fn(),
  analysisResult: vi.fn(),
  cachedContentResult: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.checkAiQuota,
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/upstash", () => ({
  getUpstashRestConfig: mocks.upstashConfig,
  limitFixedWindow: mocks.upstashLimit,
}));

vi.mock("@/lib/cv/cv-ai-generator", () => ({
  generateResumeContent: mocks.generateResumeContent,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table === "cv_analyses") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: () => Promise.resolve(mocks.analysisResult()),
        };
        return chain;
      }

      if (table === "cv_generated_content") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          gt: () => chain,
          gte: () => chain,
          lt: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: () => Promise.resolve(mocks.cachedContentResult()),
          upsert: (...args: unknown[]) => mocks.upsert(...args),
        };
        return chain;
      }

      throw new Error(`Unexpected table: ${table}`);
    },
  },
}));

import { POST } from "@/app/api/cv/generate/route";

const ROLE = "Full Stack Developer";

const sampleAnalysis: ContributionClassification = {
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 10,
      },
    ],
    frameworks: [
      {
        name: "Next.js",
        confidence: "high",
        source: "topic",
        occurrences: 6,
      },
    ],
    tools: [],
  },
  domains: [{ domain: "FullStack", score: 95, evidence: ["PRs"] }],
  primaryDomain: "FullStack",
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "owner/devtrack",
      url: "https://github.com/owner/devtrack",
      description: "Developer analytics platform",
      detectedDomains: ["FullStack"],
      languages: ["TypeScript"],
      topics: ["nextjs"],
      complexity: "high",
      prsMerged: 10,
      totalAdditions: 900,
      totalDeletions: 150,
      relevanceByRole: { [ROLE]: 95 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 10,
    totalCommits: 35,
    totalAdditions: 900,
    totalDeletions: 150,
    totalReposContributed: 2,
    totalIssues: 3,
    totalReviews: 6,
    avgPRSize: 105,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-12-01T00:00:00.000Z",
};

function makeGeneratedContent(
  overrides: Partial<ResumeContent> = {}
): ResumeContent {
  return {
    role: ROLE,
    professionalSummary:
      "Full stack engineer building TypeScript web applications.",
    bulletPoints: [],
    projectDescriptions: [],
    skillSummary: "Core strengths in TypeScript and Next.js.",
    skills: [{ category: "Languages", skills: ["TypeScript"] }],
    source: "ai",
    generatedAt: "2026-12-02T00:00:00.000Z",
    ...overrides,
  };
}

function makeRequest(headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/cv/generate", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify({ role: ROLE }),
  });
}

let testCounter = 0;

describe("POST /api/cv/generate UI language (locale) support", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-groq-key");
    testCounter += 1;

    mocks.getServerSession.mockResolvedValue({
      githubId: `gh-locale-${testCounter}`,
      githubLogin: "octocat",
      user: { name: "Octocat", email: "octocat@example.com" },
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "app-user-1" });
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.upstashConfig.mockReturnValue({
      url: "https://upstash.test",
      token: "test-token",
    });
    mocks.upstashLimit.mockResolvedValue({ allowed: true });
    mocks.githubRequest.mockResolvedValue(
      new Response(JSON.stringify({ login: "octocat", name: "Octocat" }), {
        status: 200,
      })
    );
    mocks.analysisResult.mockReturnValue({
      data: {
        analysis_data: sampleAnalysis,
        generated_at: "2026-12-01T00:00:00.000Z",
      },
      error: null,
    });
    mocks.cachedContentResult.mockReturnValue({ data: null, error: null });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.generateResumeContent.mockResolvedValue(
      makeGeneratedContent({ locale: "hi" })
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("resolves locale from cookie, builds Hindi prompts with JSON key preservation, passes { locale: 'hi' }, and persists locale in cache", async () => {
    const res = await POST(makeRequest({ cookie: "devtrack-locale=hi" }));
    expect(res.status).toBe(200);

    const payload = await res.json();
    expect(payload.cached).toBe(false);
    expect(payload.content.locale).toBe("hi");

    expect(mocks.generateResumeContent).toHaveBeenCalledTimes(1);
    const [, , promptsArg, optionsArg] =
      mocks.generateResumeContent.mock.calls[0]!;
    expect(promptsArg.bulletPoints).toContain("Hindi (हिन्दी)");
    expect(promptsArg.bulletPoints).toContain("Keep the JSON keys");
    expect(promptsArg.projectDescriptions).toContain("Hindi (हिन्दी)");
    expect(promptsArg.professionalSummary).toContain("Hindi (हिन्दी)");
    expect(promptsArg.skillSummary).toContain("Hindi (हिन्दी)");
    expect(optionsArg).toEqual({ locale: "hi" });

    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    const upsertedRow = mocks.upsert.mock.calls[0]![0] as {
      content: ResumeContent;
    };
    expect(upsertedRow.content.locale).toBe("hi");
  });

  it("resolves locale from accept-language header when cookie is absent", async () => {
    mocks.generateResumeContent.mockResolvedValue(
      makeGeneratedContent({ locale: "es" })
    );

    const res = await POST(
      makeRequest({ "accept-language": "es-ES,es;q=0.9,en;q=0.8" })
    );
    expect(res.status).toBe(200);

    const payload = await res.json();
    expect(payload.cached).toBe(false);
    expect(payload.content.locale).toBe("es");

    const [, , promptsArg, optionsArg] =
      mocks.generateResumeContent.mock.calls[0]!;
    expect(promptsArg.bulletPoints).toContain("Spanish (Español)");
    expect(optionsArg).toEqual({ locale: "es" });
  });

  it("treats legacy cached rows without locale as English: hits for 'en' and misses for 'hi'", async () => {
    const legacyEnglishContent = makeGeneratedContent();
    delete legacyEnglishContent.locale;
    mocks.cachedContentResult.mockReturnValue({
      data: {
        content: legacyEnglishContent,
        updated_at: "2026-12-02T00:00:00.000Z",
      },
      error: null,
    });

    const enRes = await POST(makeRequest({ cookie: "devtrack-locale=en" }));
    expect(enRes.status).toBe(200);
    const enPayload = await enRes.json();
    expect(enPayload.cached).toBe(true);
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();

    const hiRes = await POST(makeRequest({ cookie: "devtrack-locale=hi" }));
    expect(hiRes.status).toBe(200);
    const hiPayload = await hiRes.json();
    expect(hiPayload.cached).toBe(false);
    expect(hiPayload.content.locale).toBe("hi");
    expect(mocks.generateResumeContent).toHaveBeenCalledTimes(1);
  });

  it("serves a cached Hindi CV when the cached row locale matches the request locale", async () => {
    const cachedHindiContent = makeGeneratedContent({ locale: "hi" });
    mocks.cachedContentResult.mockReturnValue({
      data: {
        content: cachedHindiContent,
        updated_at: "2026-12-02T00:00:00.000Z",
      },
      error: null,
    });

    const res = await POST(makeRequest({ cookie: "devtrack-locale=hi" }));
    expect(res.status).toBe(200);

    const payload = await res.json();
    expect(payload.cached).toBe(true);
    expect(payload.content.locale).toBe("hi");
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });
});
