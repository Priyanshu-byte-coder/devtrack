import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ContributionClassification,
  ResumeContent,
} from "@/types/cv-types";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  githubRequest: vi.fn(),
  generateResumeContent: vi.fn(),
  checkAiQuota: vi.fn(),
  getUpstashConfig: vi.fn(),
  upstashRateLimitFixedWindow: vi.fn(),
  analysesMaybeSingle: vi.fn(),
  contentMaybeSingle: vi.fn(),
  contentUpsert: vi.fn(),
  fromMock: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/cv/cv-ai-generator", () => ({
  generateResumeContent: mocks.generateResumeContent,
}));

vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.checkAiQuota,
}));

vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mocks.getUpstashConfig,
  upstashRateLimitFixedWindow: mocks.upstashRateLimitFixedWindow,
}));

vi.mock("@/lib/supabase", () => {
  mocks.fromMock.mockImplementation((table: string) => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle:
        table === "cv_analyses"
          ? mocks.analysesMaybeSingle
          : mocks.contentMaybeSingle,
      upsert: mocks.contentUpsert,
    };
    return chain;
  });

  return {
    supabaseAdmin: {
      from: mocks.fromMock,
    },
  };
});

import { POST } from "@/app/api/cv/generate/route";

const sampleAnalysis: ContributionClassification = {
  primaryDomain: "FullStack",
  domains: [{ domain: "FullStack", score: 85, evidence: [] }],
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 2,
      },
    ],
    frameworks: [
      { name: "React", confidence: "high", source: "language", occurrences: 2 },
    ],
    tools: [],
  },
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "owner/devtrack",
      url: "https://github.com/owner/devtrack",
      description: "DevTrack platform",
      detectedDomains: ["FullStack"],
      languages: ["TypeScript"],
      topics: [],
      complexity: "medium",
      prsMerged: 4,
      totalAdditions: 500,
      totalDeletions: 100,
      relevanceByRole: { "Full Stack Developer": 90 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 4,
    totalCommits: 20,
    totalAdditions: 500,
    totalDeletions: 100,
    totalReposContributed: 1,
    totalIssues: 1,
    totalReviews: 2,
    avgPRSize: 150,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-12-01T00:00:00.000Z",
};

const sampleGenerated: ResumeContent = {
  role: "Full Stack Developer",
  professionalSummary: "Experienced Full Stack Developer.",
  bulletPoints: [],
  projectDescriptions: [],
  skillSummary: "TypeScript and React.",
  skills: [{ category: "Languages", skills: ["TypeScript"] }],
  generatedAt: "2026-12-02T00:00:00.000Z",
};

function makeRequest(body: unknown) {
  return new Request("http://localhost/api/cv/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

let userCounter = 0;

describe("POST /api/cv/generate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "");
    userCounter += 1;

    mocks.getServerSession.mockResolvedValue({
      githubId: `gh-user-${userCounter}`,
      githubLogin: "alice",
      accessToken: "gho_test",
      user: { name: "Alice Dev", email: "alice@example.com" },
    });
    mocks.getUpstashConfig.mockReturnValue(null);
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.analysesMaybeSingle.mockResolvedValue({
      data: { analysis_data: sampleAnalysis },
      error: null,
    });
    mocks.contentMaybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.contentUpsert.mockResolvedValue({ error: null });
    mocks.generateResumeContent.mockResolvedValue(sampleGenerated);
    mocks.githubRequest.mockResolvedValue(
      new Response(
        JSON.stringify({
          login: "alice",
          name: "Alice Dev",
          email: "alice@example.com",
          location: "Bengaluru",
          blog: "https://alice.dev",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getServerSession.mockResolvedValueOnce(null);

    const res = await POST(makeRequest({ role: "Full Stack Developer" }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("returns 400 when role is missing, blank, or not a string", async () => {
    for (const payload of [
      {},
      { role: "   " },
      { role: 123 },
      { role: ["Backend"] },
    ]) {
      const res = await POST(makeRequest(payload));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "Missing required field: role",
      });
    }
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });

  it("returns 404 when no cached or client-supplied analysis exists", async () => {
    mocks.analysesMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: null,
    });

    const res = await POST(makeRequest({ role: "Full Stack Developer" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: "Analyze your GitHub activity first, then generate the resume.",
    });
  });

  it("returns cached content without regenerating and backfills missing profile", async () => {
    mocks.contentMaybeSingle.mockResolvedValueOnce({
      data: { content: sampleGenerated },
      error: null,
    });

    const res = await POST(makeRequest({ role: "Full Stack Developer" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(true);
    expect(body.content.profile).toEqual({
      name: "Alice Dev",
      login: "alice",
      email: "alice@example.com",
      location: "Bengaluru",
      website: "https://alice.dev",
    });
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });

  it("generates fresh content, falls back to body.analysis, and caches in Supabase", async () => {
    mocks.analysesMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: null,
    });

    const res = await POST(
      makeRequest({
        role: "  Full Stack Developer  ",
        analysis: sampleAnalysis,
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(mocks.generateResumeContent).toHaveBeenCalledWith(
      sampleAnalysis,
      "Full Stack Developer"
    );
    expect(mocks.contentUpsert).toHaveBeenCalledTimes(1);
    expect(body.content.profile.login).toBe("alice");
  });

  it("bypasses cached content when regenerate is true", async () => {
    mocks.contentMaybeSingle.mockResolvedValueOnce({
      data: { content: sampleGenerated },
      error: null,
    });

    const res = await POST(
      makeRequest({ role: "Full Stack Developer", regenerate: true })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(mocks.generateResumeContent).toHaveBeenCalledTimes(1);
  });

  it("returns 429 with Retry-After when Upstash rate limit is exceeded", async () => {
    mocks.getUpstashConfig.mockReturnValue({
      url: "https://redis",
      token: "tok",
    });
    mocks.upstashRateLimitFixedWindow.mockResolvedValue({
      allowed: false,
      retryAfter: 120,
    });

    const res = await POST(makeRequest({ role: "Full Stack Developer" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("120");
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });

  it("enforces checkAiQuota when GROQ_API_KEY is configured", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-groq-key");
    mocks.checkAiQuota.mockResolvedValueOnce(
      Response.json(
        { error: "AI usage limit reached. Please try again later." },
        { status: 429, headers: { "Retry-After": "60" } }
      )
    );

    const res = await POST(makeRequest({ role: "Full Stack Developer" }));
    expect(res.status).toBe(429);
    expect(mocks.checkAiQuota).toHaveBeenCalledWith(`gh-user-${userCounter}`);
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });

  it("returns 500 when an unexpected error occurs", async () => {
    mocks.generateResumeContent.mockRejectedValueOnce(new Error("boom"));

    const res = await POST(makeRequest({ role: "Full Stack Developer" }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error:
        "Could not generate the resume right now. Please try again in a minute.",
    });
  });
});
