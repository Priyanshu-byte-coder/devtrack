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

vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.checkAiQuota,
}));

vi.mock("@/lib/cv/cv-ai-generator", () => ({
  generateResumeContent: mocks.generateResumeContent,
}));

vi.mock("@/lib/supabase", () => {
  mocks.fromMock.mockImplementation((table: string) => {
    const queryBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(async () =>
        table === "cv_analyses"
          ? mocks.analysesMaybeSingle()
          : mocks.contentMaybeSingle()
      ),
      upsert: vi.fn(async (...args: unknown[]) => mocks.contentUpsert(...args)),
    };
    return queryBuilder;
  });

  return {
    supabaseAdmin: {
      from: mocks.fromMock,
    },
  };
});

const mockClassification: ContributionClassification = {
  primaryDomain: "FullStack",
  domains: [
    { domain: "FullStack", score: 90, evidence: ["TypeScript", "Next.js"] },
  ],
  techStack: {
    languages: [
      {
        name: "TypeScript",
        occurrences: 10,
        confidence: "high",
        source: "language",
      },
    ],
    frameworks: [],
    tools: [],
  },
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "Priyanshu-byte-coder/devtrack",
      url: "https://github.com/Priyanshu-byte-coder/devtrack",
      description: "Developer portfolio platform",
      detectedDomains: ["FullStack"],
      languages: ["TypeScript"],
      topics: ["nextjs"],
      complexity: "high",
      prsMerged: 5,
      totalAdditions: 1500,
      totalDeletions: 300,
      relevanceByRole: { "Full Stack Developer": 90 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 5,
    totalCommits: 30,
    totalAdditions: 1500,
    totalDeletions: 300,
    totalReposContributed: 1,
    totalIssues: 2,
    totalReviews: 4,
    avgPRSize: 360,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-12-01T00:00:00.000Z",
};

const mockGeneratedContent: ResumeContent = {
  role: "Full Stack Developer",
  professionalSummary: "Full Stack Developer building TypeScript apps.",
  bulletPoints: [
    {
      text: "Engineered DevTrack features in TypeScript.",
      repository: "devtrack",
      confidence: 95,
      technologies: ["TypeScript"],
    },
  ],
  projectDescriptions: [],
  skillSummary: "TypeScript",
  skills: [{ category: "Languages", skills: ["TypeScript"] }],
  generatedAt: "2026-12-02T00:00:00.000Z",
};

function postRequest(body: unknown) {
  return new Request("http://localhost/api/cv/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/cv/generate", () => {
  const originalGroqKey = process.env.GROQ_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GROQ_API_KEY;

    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-user-1",
      githubLogin: "devuser",
      accessToken: "gho_token",
      user: { name: "Dev User", email: "dev@example.com" },
    });
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.analysesMaybeSingle.mockResolvedValue({
      data: { analysis_data: mockClassification },
      error: null,
    });
    mocks.contentMaybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.contentUpsert.mockResolvedValue({ error: null });
    mocks.generateResumeContent.mockResolvedValue(mockGeneratedContent);
    mocks.githubRequest.mockResolvedValue(
      new Response(
        JSON.stringify({
          login: "devuser",
          name: "Dev User",
          email: "dev@example.com",
          location: "Remote",
          blog: "https://dev.example.com",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
  });

  afterEach(() => {
    if (originalGroqKey === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = originalGroqKey;
    }
  });

  it("returns 401 when unauthenticated", async () => {
    const { POST } = await import("@/app/api/cv/generate/route");
    mocks.getServerSession.mockResolvedValueOnce(null);

    const res = await POST(postRequest({ role: "Full Stack Developer" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 when role is missing or blank", async () => {
    const { POST } = await import("@/app/api/cv/generate/route");

    const res = await POST(postRequest({ role: "   " }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Missing required field: role" });
  });

  it("returns 404 when neither cached analysis nor valid body.analysis exists", async () => {
    const { POST } = await import("@/app/api/cv/generate/route");
    mocks.analysesMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: null,
    });

    const res = await POST(postRequest({ role: "Full Stack Developer" }));
    expect(res.status).toBe(404);
  });

  it("returns cached generated content without calling generateResumeContent", async () => {
    const { POST } = await import("@/app/api/cv/generate/route");
    mocks.contentMaybeSingle.mockResolvedValueOnce({
      data: { content: mockGeneratedContent },
      error: null,
    });

    const res = await POST(postRequest({ role: "Full Stack Developer" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.cached).toBe(true);
    expect(json.content.profile).toEqual({
      name: "Dev User",
      login: "devuser",
      email: "dev@example.com",
      location: "Remote",
      website: "https://dev.example.com",
    });
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });

  it("bypasses cache on regenerate=true, generates content, and caches it", async () => {
    const { POST } = await import("@/app/api/cv/generate/route");
    mocks.contentMaybeSingle.mockResolvedValueOnce({
      data: { content: mockGeneratedContent },
      error: null,
    });

    const res = await POST(
      postRequest({ role: "Full Stack Developer", regenerate: true })
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.cached).toBe(false);
    expect(mocks.generateResumeContent).toHaveBeenCalledWith(
      mockClassification,
      "Full Stack Developer"
    );
    expect(mocks.contentUpsert).toHaveBeenCalledTimes(1);
    expect(json.content.profile?.login).toBe("devuser");
  });

  it("falls back to body.analysis when cv_analyses has no row", async () => {
    const { POST } = await import("@/app/api/cv/generate/route");
    mocks.analysesMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: null,
    });

    const res = await POST(
      postRequest({
        role: "Full Stack Developer",
        analysis: mockClassification,
      })
    );

    expect(res.status).toBe(200);
    expect(mocks.generateResumeContent).toHaveBeenCalledWith(
      mockClassification,
      "Full Stack Developer"
    );
  });

  it("enforces checkAiQuota when GROQ_API_KEY is configured", async () => {
    process.env.GROQ_API_KEY = "test-groq-key";
    const { POST } = await import("@/app/api/cv/generate/route");
    mocks.checkAiQuota.mockResolvedValueOnce(
      NextResponse.json(
        { error: "AI usage limit reached. Please try again later." },
        { status: 429, headers: { "Retry-After": "120" } }
      )
    );

    const res = await POST(postRequest({ role: "Full Stack Developer" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("120");
    expect(mocks.checkAiQuota).toHaveBeenCalledWith("gh-user-1");
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });

  it("enforces per-user hourly rate limit after MAX_REQUESTS", async () => {
    vi.resetModules();
    const { POST } = await import("@/app/api/cv/generate/route");
    mocks.getServerSession.mockResolvedValue({
      githubId: "rate-limit-user",
      githubLogin: "ratelimited",
      accessToken: "gho_token",
      user: { name: "Rate Limited", email: null },
    });

    // MAX_REQUESTS is 5 in test/production (NODE_ENV === "test")
    for (let i = 0; i < 5; i++) {
      const okRes = await POST(
        postRequest({ role: "Full Stack Developer", regenerate: true })
      );
      expect(okRes.status).toBe(200);
    }

    const blockedRes = await POST(
      postRequest({ role: "Full Stack Developer", regenerate: true })
    );
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get("Retry-After")).toBeTruthy();
  });
});
