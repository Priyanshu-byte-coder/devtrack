import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionClassification } from "@/types/cv-types";
import type { JobMatchResult } from "@/types/cv-job-match";

const getServerSessionMock = vi.fn();
const checkAiQuotaMock = vi.fn();
const cacheGetMock = vi.fn();
const cacheSetMock = vi.fn();
const matchJobDescriptionMock = vi.fn();
const supabaseMaybeSingleMock = vi.fn();
const resolveAppUserMock = vi.fn();

vi.mock("@/lib/server-session", () => ({
  getServerSession: (...args: unknown[]) => getServerSessionMock(...args),
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: (...args: unknown[]) => checkAiQuotaMock(...args),
}));

vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: (...args: unknown[]) => cacheGetMock(...args),
  cacheSet: (...args: unknown[]) => cacheSetMock(...args),
}));

vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: () => null,
  upstashRateLimitFixedWindow: vi.fn(),
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: (...args: unknown[]) => resolveAppUserMock(...args),
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: () => ({
              maybeSingle: () => supabaseMaybeSingleMock(),
            }),
          }),
        }),
      }),
    }),
  },
}));

vi.mock("@/lib/cv/jd-synthesizer", () => ({
  matchJobDescription: (...args: unknown[]) => matchJobDescriptionMock(...args),
}));

import { POST } from "@/app/api/cv/match-job/route";

const SAMPLE_ANALYSIS: ContributionClassification = {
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
      { name: "React", confidence: "high", source: "topic", occurrences: 2 },
    ],
    tools: [],
  },
  domains: [{ domain: "Frontend", score: 80, evidence: ["React"] }],
  primaryDomain: "Frontend",
  repositoryAnalyses: [
    {
      name: "app",
      nameWithOwner: "u/app",
      url: "https://github.com/u/app",
      description: "React TypeScript web app",
      detectedDomains: ["Frontend"],
      languages: ["TypeScript"],
      topics: ["react"],
      complexity: "medium",
      prsMerged: 5,
      totalAdditions: 1200,
      totalDeletions: 200,
      relevanceByRole: {},
    },
  ],
  contributionScores: {
    totalPRsMerged: 5,
    totalCommits: 30,
    totalAdditions: 1200,
    totalDeletions: 200,
    totalReposContributed: 2,
    totalIssues: 1,
    totalReviews: 3,
    avgPRSize: 280,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-12-05T10:00:00.000Z",
};

const VALID_JD =
  "AI Engineering Intern: Writes TypeScript and React, has built features with LLM APIs, and collaborates via code reviews.";

function makeMatchResult(source: "ai" | "fallback" = "ai"): JobMatchResult {
  return {
    jobSpec: {
      roleTitle: "AI Engineering Intern",
      seniority: "intern",
      requirements: [],
      extractionSource: source === "ai" ? "ai" : "deterministic",
    },
    summary: {
      fitScore: 80,
      fitBand: "strong",
      provenCount: 2,
      partialCount: 0,
      gapCount: 1,
      mustHaveProven: 2,
      mustHaveTotal: 3,
    },
    requirementMatches: [],
    rankedRepos: [],
    tailoredBullets: [],
    gapQuests: [],
    applicationPitch: "Grounded pitch.",
    verification: {
      source,
      verified: true,
      checkedBullets: 1,
      keptBullets: source === "ai" ? 1 : 0,
      rejectedBullets: 0,
      ungroundedNumbersBlocked: 0,
      inventedTechStripped: 0,
    },
    generatedAt: "2026-12-05T10:05:00.000Z",
  };
}

function makeRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost:3000/api/cv/match-job", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/cv/match-job", () => {
  const originalKey = process.env.GROQ_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GROQ_API_KEY = "test-key";
    getServerSessionMock.mockResolvedValue({
      githubId: "gh-user-1",
      githubLogin: "ada",
    });
    checkAiQuotaMock.mockResolvedValue(null);
    cacheGetMock.mockResolvedValue(null);
    cacheSetMock.mockResolvedValue(undefined);
    supabaseMaybeSingleMock.mockResolvedValue({
      data: { analysis_data: SAMPLE_ANALYSIS },
    });
    resolveAppUserMock.mockResolvedValue(null);
    matchJobDescriptionMock.mockResolvedValue(makeMatchResult("ai"));
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalKey;
  });

  it("returns 401 when unauthenticated", async () => {
    getServerSessionMock.mockResolvedValueOnce(null);
    const res = await POST(makeRequest({ jobDescription: VALID_JD }));
    expect(res.status).toBe(401);
  });

  it("returns 400 on malformed JSON or short jobDescription", async () => {
    const badJson = await POST(makeRequest("{not-json"));
    expect(badJson.status).toBe(400);

    const tooShort = await POST(makeRequest({ jobDescription: "React dev" }));
    expect(tooShort.status).toBe(400);
  });

  it("returns 413 when payload exceeds the bounded body limit", async () => {
    const res = await POST(
      makeRequest(
        { jobDescription: VALID_JD },
        { "content-length": String(300 * 1024) }
      )
    );
    expect(res.status).toBe(413);
  });

  it("returns 404 when no cached or client analysis is available", async () => {
    supabaseMaybeSingleMock.mockResolvedValue({ data: null });
    const res = await POST(makeRequest({ jobDescription: VALID_JD }));
    expect(res.status).toBe(404);
  });

  it("returns cached result without consuming AI quota or calling the synthesizer", async () => {
    const cachedResult = makeMatchResult("ai");
    cacheGetMock.mockResolvedValueOnce(cachedResult);

    const res = await POST(makeRequest({ jobDescription: VALID_JD }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({ result: cachedResult, cached: true });
    expect(checkAiQuotaMock).not.toHaveBeenCalled();
    expect(matchJobDescriptionMock).not.toHaveBeenCalled();
  });

  it("enforces shared checkAiQuota on cache miss when GROQ_API_KEY is set", async () => {
    checkAiQuotaMock.mockResolvedValueOnce(
      Response.json({ error: "AI usage limit reached." }, { status: 429 })
    );

    const res = await POST(makeRequest({ jobDescription: VALID_JD }));
    expect(res.status).toBe(429);
    expect(matchJobDescriptionMock).not.toHaveBeenCalled();
  });

  it("caches verified AI results for 24h and fallback results for 10m", async () => {
    const aiRes = await POST(makeRequest({ jobDescription: VALID_JD }));
    expect(aiRes.status).toBe(200);
    expect(cacheSetMock).toHaveBeenCalledWith(
      expect.stringContaining("cv:job-match:v1:gh-user-1:"),
      expect.any(Object),
      24 * 60 * 60
    );

    cacheSetMock.mockClear();
    matchJobDescriptionMock.mockResolvedValueOnce(makeMatchResult("fallback"));

    const fbRes = await POST(
      makeRequest({ jobDescription: VALID_JD, regenerate: true })
    );
    expect(fbRes.status).toBe(200);
    expect(cacheSetMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      10 * 60
    );
  });
});
