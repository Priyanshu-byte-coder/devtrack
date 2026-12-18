import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import type {
  ContributionClassification,
  ResumeContent,
} from "@/types/cv-types";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  githubRequest: vi.fn(),
  checkAiQuota: vi.fn(),
  generateResumeContent: vi.fn(),
  analysisResult: vi.fn(),
  cachedContentResult: vi.fn(),
  upsert: vi.fn(),
  upstashConfig: vi.fn(),
  upstashLimit: vi.fn(),
  resolveAppUser: vi.fn(),
  analysisGte: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.checkAiQuota,
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/cv/cv-ai-generator", () => ({
  generateResumeContent: mocks.generateResumeContent,
}));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mocks.upstashConfig,
  upstashRateLimitFixedWindow: mocks.upstashLimit,
}));
vi.mock("@/lib/supabase", () => {
  const builder = (table: string) => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gte: vi.fn((col: string, val: string) => {
        if (table === "cv_analyses") mocks.analysisGte(col, val);
        return chain;
      }),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(async () =>
        table === "cv_analyses"
          ? mocks.analysisResult()
          : mocks.cachedContentResult()
      ),
      upsert: mocks.upsert,
    };
    return chain;
  };
  return { supabaseAdmin: { from: vi.fn(builder) } };
});

import { POST } from "@/app/api/cv/generate/route";

const ROLE = "Full Stack Developer";

const analysis = {
  primaryDomain: "FullStack",
  domains: [],
  techStack: { languages: [], frameworks: [], tools: [] },
  repositoryAnalyses: [],
  contributionScores: {},
  generatedAt: "2026-11-29T10:00:00.000Z",
} as unknown as ContributionClassification;

/**
 * The fallback analysis from issue #4351: it satisfies the route's shallow
 * shape guard but is empty inside, so a prompt builder throws on it.
 */
const malformedAnalysis = {
  repositoryAnalyses: [],
  domains: [],
  techStack: {},
  contributionScores: {},
} as unknown as ContributionClassification;

/** Complete client copy of an analysis, as `/api/cv/analyze` hands it over. */
const validFallbackAnalysis: ContributionClassification = {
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
  domains: [{ domain: "FullStack", score: 80, evidence: ["owner/demo"] }],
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
      relevanceByRole: { [ROLE]: 90 },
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
  generatedAt: "2026-11-29T10:00:00.000Z",
};

/**
 * Valid for every prompt builder except the last one: `cvSkillSummaryPrompt`
 * is the only one that reads `techStack.tools`.
 */
const breaksLastPromptAnalysis = {
  ...validFallbackAnalysis,
  techStack: { languages: [], frameworks: [] },
} as unknown as ContributionClassification;

/** The four prompts the route hands to the generator. */
const preparedPrompts = {
  bulletPoints: expect.stringContaining(ROLE),
  projectDescriptions: expect.stringContaining(ROLE),
  professionalSummary: expect.stringContaining(ROLE),
  skillSummary: expect.stringContaining(ROLE),
};

/** The route counts the Groq calls that were answered, to refund the rest. */
const countsAnswers = { locale: "en", onAnswer: expect.any(Function) };

const profile = {
  name: null,
  login: "alice",
  email: null,
  location: null,
  website: null,
};

const content = {
  role: ROLE,
  profile,
  professionalSummary: "Summary",
  bulletPoints: [],
  projectDescriptions: [],
  skillSummary: "Skills",
  skills: [],
  generatedAt: "2026-11-29T10:00:00.000Z",
} as unknown as ResumeContent;

const request = (body: unknown) =>
  new Request("http://localhost/api/cv/generate", {
    method: "POST",
    body: JSON.stringify(body),
  });

let counter = 0;
let userId = "";

describe("POST /api/cv/generate", () => {
  const originalGroqKey = process.env.GROQ_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GROQ_API_KEY;
    counter += 1;
    // Unique user per test so the in-memory fallback limiter never interferes.
    userId = `gh-${counter}`;
    mocks.getServerSession.mockResolvedValue({
      githubId: userId,
      githubLogin: "alice",
    });
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.analysisResult.mockReturnValue({
      data: { analysis_data: analysis },
      error: null,
    });
    mocks.cachedContentResult.mockReturnValue({ data: null, error: null });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.resolveAppUser.mockResolvedValue({ id: "app-user-1" });
    mocks.upstashConfig.mockReturnValue({
      url: "https://upstash.test",
      token: "t",
    });
    mocks.upstashLimit.mockResolvedValue({ allowed: true });
    mocks.generateResumeContent.mockResolvedValue(content);
  });

  afterEach(() => {
    if (originalGroqKey === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = originalGroqKey;
    }
  });

  it("returns 401 without a session", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const res = await POST(request({ role: ROLE }));

    expect(res.status).toBe(401);
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });

  it("returns 400 when the body is JSON null", async () => {
    const res = await POST(request(null));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Missing required field: role",
    });
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
    expect(mocks.checkAiQuota).not.toHaveBeenCalled();
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });

  it.each([
    ["a number", 123],
    ["null", null],
    ["a boolean", true],
    ["an array", [ROLE]],
    ["an object", { name: ROLE }],
  ])("returns 400 when role is %s", async (_label, role) => {
    const res = await POST(request({ role }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Missing required field: role",
    });
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
    expect(mocks.checkAiQuota).not.toHaveBeenCalled();
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });

  it("serves a cache hit without consuming the limiter", async () => {
    mocks.cachedContentResult.mockReturnValue({
      data: { content },
      error: null,
    });

    const res = await POST(request({ role: ROLE }));

    expect(res.status).toBe(200);
    expect((await res.json()).cached).toBe(true);
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After when the shared limiter denies", async () => {
    mocks.upstashLimit.mockResolvedValue({ allowed: false, retryAfter: 1800 });

    const res = await POST(request({ role: ROLE }));

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("1800");
    expect(await res.json()).toEqual({
      error: "You can generate 5 resumes per hour. Try again in 30 min.",
    });
    expect(mocks.upstashLimit).toHaveBeenCalledWith({
      key: `cv-generate:${userId}`,
      limit: 5,
      windowSeconds: 3600,
    });
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });

  it("charges checkAiQuota for 4 Groq calls when GROQ_API_KEY is configured", async () => {
    process.env.GROQ_API_KEY = "test-groq-key";

    const res = await POST(request({ role: ROLE }));

    expect(res.status).toBe(200);
    expect(mocks.checkAiQuota).toHaveBeenCalledTimes(1);
    expect(mocks.checkAiQuota).toHaveBeenCalledWith(userId, 4);
    expect(mocks.generateResumeContent).toHaveBeenCalledWith(
      analysis,
      ROLE,
      preparedPrompts,
      countsAnswers
    );
  });

  it.each([
    [
      "429 quota exhausted",
      () =>
        NextResponse.json(
          { error: "AI usage limit reached. Please try again later." },
          { status: 429, headers: { "Retry-After": "120" } }
        ),
    ],
    [
      "503 quota storage unavailable",
      () =>
        NextResponse.json(
          { error: "AI quota storage is unavailable" },
          { status: 503 }
        ),
    ],
  ])(
    "serves the rule-based fallback without caching when checkAiQuota returns %s",
    async (_label, buildQuotaResponse) => {
      process.env.GROQ_API_KEY = "test-groq-key";
      mocks.checkAiQuota.mockResolvedValueOnce(buildQuotaResponse());
      mocks.generateResumeContent.mockResolvedValueOnce({
        ...content,
        source: "fallback",
      });

      const res = await POST(request({ role: ROLE }));
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.cached).toBe(false);
      expect(body.content.source).toBe("fallback");
      expect(mocks.checkAiQuota).toHaveBeenCalledWith(userId, 4);
      expect(mocks.generateResumeContent).toHaveBeenCalledWith(
        analysis,
        ROLE,
        preparedPrompts,
        {
          useAi: false,
          locale: "en",
        }
      );
      expect(mocks.upsert).not.toHaveBeenCalled();
    }
  );

  it("does not charge checkAiQuota when GROQ_API_KEY is not configured", async () => {
    delete process.env.GROQ_API_KEY;

    const res = await POST(request({ role: ROLE }));

    expect(res.status).toBe(200);
    expect(mocks.checkAiQuota).not.toHaveBeenCalled();
    expect(mocks.generateResumeContent).toHaveBeenCalledWith(
      analysis,
      ROLE,
      preparedPrompts,
      countsAnswers
    );
  });

  it("falls back to the in-memory limiter when Upstash is not configured", async () => {
    mocks.upstashConfig.mockReturnValue(null);

    for (let i = 0; i < 5; i++) {
      expect((await POST(request({ role: ROLE }))).status).toBe(200);
    }
    const blocked = await POST(request({ role: ROLE }));

    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await blocked.json()).error).toMatch(
      /^You can generate 5 resumes per hour\. Try again in \d+ min\.$/
    );
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
    expect(mocks.generateResumeContent).toHaveBeenCalledTimes(5);
  });

  it("generates fresh content on the happy path", async () => {
    const res = await POST(request({ role: ROLE }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(body.content.professionalSummary).toBe("Summary");
    expect(mocks.generateResumeContent).toHaveBeenCalledWith(
      analysis,
      ROLE,
      preparedPrompts,
      countsAnswers
    );
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  // Regression tests for #4351: the client copy of the analysis is untrusted,
  // so every prompt is built before anything is charged for the generation.
  describe("client fallback analysis", () => {
    beforeEach(() => {
      // No cached cv_analyses row, so the route falls back to the client copy.
      mocks.analysisResult.mockReturnValue({ data: null, error: null });
      process.env.GROQ_API_KEY = "test-groq-key";
    });

    it("rejects the malformed fallback analysis from #4351 without charging", async () => {
      const res = await POST(
        request({ role: ROLE, analysis: malformedAnalysis })
      );

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error:
          "That analysis is incomplete. Re-analyze your GitHub activity, then generate the resume.",
      });
      expect(mocks.upstashLimit).not.toHaveBeenCalled();
      expect(mocks.checkAiQuota).not.toHaveBeenCalled();
      expect(mocks.generateResumeContent).not.toHaveBeenCalled();
      expect(mocks.upsert).not.toHaveBeenCalled();
    });

    it("rejects fallback data that only breaks the last prompt builder", async () => {
      const res = await POST(
        request({ role: ROLE, analysis: breaksLastPromptAnalysis })
      );

      expect(res.status).toBe(400);
      expect(mocks.upstashLimit).not.toHaveBeenCalled();
      expect(mocks.checkAiQuota).not.toHaveBeenCalled();
      expect(mocks.generateResumeContent).not.toHaveBeenCalled();
      expect(mocks.upsert).not.toHaveBeenCalled();
    });

    it("generates from a valid fallback analysis", async () => {
      const res = await POST(
        request({ role: ROLE, analysis: validFallbackAnalysis })
      );

      expect(res.status).toBe(200);
      expect((await res.json()).cached).toBe(false);
      expect(mocks.upstashLimit).toHaveBeenCalledTimes(1);
      expect(mocks.checkAiQuota).toHaveBeenCalledWith(userId, 4);
      expect(mocks.generateResumeContent).toHaveBeenCalledWith(
        validFallbackAnalysis,
        ROLE,
        preparedPrompts,
        countsAnswers
      );
      expect(mocks.upsert).toHaveBeenCalledTimes(1);
    });

    it("prefers the cached analysis over malformed fallback data", async () => {
      mocks.analysisResult.mockReturnValue({
        data: { analysis_data: analysis },
        error: null,
      });

      const res = await POST(
        request({ role: ROLE, analysis: malformedAnalysis })
      );

      expect(res.status).toBe(200);
      expect(mocks.generateResumeContent).toHaveBeenCalledWith(
        analysis,
        ROLE,
        preparedPrompts,
        countsAnswers
      );
    });

    it("serves a cached resume without preparing prompts", async () => {
      mocks.cachedContentResult.mockReturnValue({
        data: { content },
        error: null,
      });

      const res = await POST(
        request({ role: ROLE, analysis: malformedAnalysis })
      );

      expect(res.status).toBe(200);
      expect((await res.json()).cached).toBe(true);
      expect(mocks.upstashLimit).not.toHaveBeenCalled();
      expect(mocks.checkAiQuota).not.toHaveBeenCalled();
      expect(mocks.generateResumeContent).not.toHaveBeenCalled();
    });

    it("keeps 500 when the cached analysis is the malformed one", async () => {
      mocks.analysisResult.mockReturnValue({
        data: { analysis_data: malformedAnalysis },
        error: null,
      });

      const res = await POST(request({ role: ROLE }));

      expect(res.status).toBe(500);
      expect(mocks.generateResumeContent).not.toHaveBeenCalled();
    });

    it("returns 400 rather than 500 when a newer client analysis is malformed despite an older DB row", async () => {
      const newerMalformed = {
        ...malformedAnalysis,
        generatedAt: "2026-12-05T12:00:00.000Z",
      };
      mocks.analysisResult.mockReturnValue({
        data: {
          analysis_data: analysis,
          generated_at: "2026-11-29T10:00:00.000Z",
        },
        error: null,
      });

      const res = await POST(request({ role: ROLE, analysis: newerMalformed }));

      expect(res.status).toBe(400);
      expect(mocks.upstashLimit).not.toHaveBeenCalled();
      expect(mocks.checkAiQuota).not.toHaveBeenCalled();
      expect(mocks.generateResumeContent).not.toHaveBeenCalled();
    });
  });

  describe("expired cv_analyses filtering", () => {
    it("filters cv_analyses by expires_at >= now and returns 404 when no valid analysis remains", async () => {
      const expiredAt = "2026-11-28T10:00:00.000Z";
      mocks.analysisGte.mockImplementation((col: string, val: string) => {
        if (col === "expires_at" && expiredAt < val) {
          mocks.analysisResult.mockReturnValueOnce({
            data: null,
            error: null,
          });
        }
      });

      const res = await POST(request({ role: ROLE }));

      expect(res.status).toBe(404);
      expect(mocks.analysisGte).toHaveBeenCalledWith(
        "expires_at",
        expect.any(String)
      );
      expect(mocks.generateResumeContent).not.toHaveBeenCalled();
    });

    it("uses valid client analysis when the stored DB analysis is expired", async () => {
      const expiredAt = "2026-11-28T10:00:00.000Z";
      mocks.analysisGte.mockImplementation((col: string, val: string) => {
        if (col === "expires_at" && expiredAt < val) {
          mocks.analysisResult.mockReturnValueOnce({
            data: null,
            error: null,
          });
        }
      });

      const res = await POST(
        request({ role: ROLE, analysis: validFallbackAnalysis })
      );

      expect(res.status).toBe(200);
      expect(mocks.analysisGte).toHaveBeenCalledWith(
        "expires_at",
        expect.any(String)
      );
      expect(mocks.generateResumeContent).toHaveBeenCalledWith(
        validFallbackAnalysis,
        ROLE,
        preparedPrompts,
        countsAnswers
      );
    });
  });
});
