import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ContributionClassification,
  ResumeContent,
} from "@/types/cv-types";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  generateResumeContent: vi.fn(),
  githubRequest: vi.fn(),
  analysisSelectResult: vi.fn(),
  contentSelectResult: vi.fn(),
  contentUpsertResult: vi.fn(),
  fromMock: vi.fn(),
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

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/cv/cv-ai-generator", () => ({
  generateResumeContent: mocks.generateResumeContent,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: mocks.fromMock,
  },
}));

import { POST } from "@/app/api/cv/generate/route";

function makeClassification(generatedAt: string): ContributionClassification {
  return {
    techStack: {
      languages: [
        {
          name: "TypeScript",
          confidence: "high",
          source: "language",
          occurrences: 4,
        },
      ],
      frameworks: [],
      tools: [],
    },
    domains: [
      {
        domain: "Frontend",
        score: 85,
        evidence: ["Built UI components across TypeScript apps"],
      },
    ],
    primaryDomain: "Frontend",
    repositoryAnalyses: [
      {
        name: "devtrack",
        nameWithOwner: "owner/devtrack",
        url: "https://github.com/owner/devtrack",
        description: "Developer analytics",
        detectedDomains: ["Frontend"],
        languages: ["TypeScript"],
        topics: ["nextjs"],
        complexity: "high",
        prsMerged: 6,
        totalAdditions: 420,
        totalDeletions: 80,
        relevanceByRole: { "Frontend Developer": 90 },
      },
    ],
    contributionScores: {
      totalPRsMerged: 6,
      totalCommits: 18,
      totalAdditions: 420,
      totalDeletions: 80,
      totalReposContributed: 1,
      totalIssues: 2,
      totalReviews: 3,
      avgPRSize: 83,
      topLanguages: ["TypeScript"],
    },
    generatedAt,
  };
}

function makeResume(
  role: string,
  summary: string,
  generatedAt: string
): ResumeContent {
  return {
    role,
    profile: {
      name: "Dev Example",
      login: "dev",
      email: "dev@example.com",
      location: "Remote",
      website: null,
    },
    professionalSummary: summary,
    bulletPoints: [],
    projectDescriptions: [],
    skillSummary: "TypeScript, React",
    skills: [],
    generatedAt,
  };
}

function makeGenerateRequest(body: unknown) {
  return new Request("http://localhost/api/cv/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/cv/generate cache freshness against analysis timestamp", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.resolveAppUser.mockResolvedValue({ id: "app-user-uuid" });

    mocks.fromMock.mockImplementation((table: string) => {
      const chain = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        gte: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn(async () =>
          table === "cv_analyses"
            ? mocks.analysisSelectResult()
            : mocks.contentSelectResult()
        ),
        upsert: vi.fn(async (payload: unknown, options: unknown) =>
          mocks.contentUpsertResult(payload, options)
        ),
      };
      return chain;
    });

    mocks.contentUpsertResult.mockReturnValue({ data: null, error: null });
    mocks.githubRequest.mockResolvedValue({
      ok: true,
      json: async () => ({
        name: "Dev Example",
        login: "dev",
        email: "dev@example.com",
        location: "Remote",
        blog: null,
      }),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("regenerates instead of serving cached resume when analysis was re-scanned more recently", async () => {
    const freshAnalysisAt = "2026-12-04T12:00:00.000Z";
    const staleResumeAt = "2026-12-04T10:00:00.000Z";
    const freshResumeAt = "2026-12-04T12:01:00.000Z";
    const freshAnalysis = makeClassification(freshAnalysisAt);
    const staleResume = makeResume(
      "Frontend Developer",
      "Stale summary from older scan.",
      staleResumeAt
    );
    const freshResume = makeResume(
      "Frontend Developer",
      "Fresh summary from re-scanned footprint.",
      freshResumeAt
    );

    mocks.getServerSession.mockResolvedValueOnce({
      githubId: "gh-stale-db",
      githubLogin: "dev",
      accessToken: "gho_token",
    });
    mocks.analysisSelectResult.mockReturnValueOnce({
      data: {
        analysis_data: freshAnalysis,
        generated_at: freshAnalysisAt,
      },
      error: null,
    });
    mocks.contentSelectResult.mockReturnValueOnce({
      data: {
        content: staleResume,
        generated_at: staleResumeAt,
      },
      error: null,
    });
    mocks.generateResumeContent.mockResolvedValueOnce(freshResume);

    const res = await POST(
      makeGenerateRequest({
        role: "Frontend Developer",
        regenerate: false,
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(body.content.professionalSummary).toBe(
      "Fresh summary from re-scanned footprint."
    );
    expect(mocks.generateResumeContent).toHaveBeenCalledWith(
      freshAnalysis,
      "Frontend Developer",
      {
        bulletPoints: expect.stringContaining("Frontend Developer"),
        projectDescriptions: expect.stringContaining("Frontend Developer"),
        professionalSummary: expect.stringContaining("Frontend Developer"),
        skillSummary: expect.stringContaining("Frontend Developer"),
      },
      { onAnswer: expect.any(Function) }
    );
    expect(mocks.contentUpsertResult).toHaveBeenCalledTimes(1);
  });

  it("does not reuse a resume if a new scan finished during generation", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime("2026-12-04T10:00:00Z");
    const role = "Frontend Developer";
    const first = makeClassification("2026-12-04T09:00:00Z");
    const rescan = makeClassification("2026-12-04T10:00:05Z");
    rescan.contributionScores.totalCommits = 42;
    let analysis = first;
    let saved: unknown = null;
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-overlap",
      githubLogin: "dev",
      accessToken: "gho_token",
    });
    mocks.analysisSelectResult.mockImplementation(() => ({
      data: { analysis_data: analysis, generated_at: analysis.generatedAt },
    }));
    mocks.contentSelectResult.mockImplementation(() => ({ data: saved }));
    mocks.contentUpsertResult.mockImplementation((row) => {
      saved = row;
      return { error: null };
    });
    mocks.generateResumeContent.mockImplementation(async (input) => {
      // A second tab finishes scanning while the first tab waits for the AI.
      analysis = rescan;
      vi.setSystemTime("2026-12-04T10:00:10Z");
      return makeResume(
        role,
        `${input.contributionScores.totalCommits} commits`,
        new Date().toISOString()
      );
    });
    const generate = async () =>
      (await POST(makeGenerateRequest({ role }))).json();

    expect((await generate()).content.professionalSummary).toBe("18 commits");
    const fresh = await generate();
    expect(fresh.cached).toBe(false);
    expect(fresh.content.professionalSummary).toBe("42 commits");
    expect(await generate()).toEqual({ content: fresh.content, cached: true });
    expect(mocks.generateResumeContent).toHaveBeenCalledTimes(2);
  });

  it("regenerates when client analysis.generatedAt is newer than cached resume", async () => {
    const olderDbAt = "2026-12-04T09:00:00.000Z";
    const staleResumeAt = "2026-12-04T10:00:00.000Z";
    const newerClientAt = "2026-12-04T14:00:00.000Z";
    const freshResumeAt = "2026-12-04T14:01:00.000Z";

    const dbAnalysis = makeClassification(olderDbAt);
    const clientAnalysis = makeClassification(newerClientAt);
    const staleResume = makeResume(
      "Backend Developer",
      "Stale backend resume.",
      staleResumeAt
    );
    const freshResume = makeResume(
      "Backend Developer",
      "Fresh backend resume matching new client scan.",
      freshResumeAt
    );

    mocks.getServerSession.mockResolvedValueOnce({
      githubId: "gh-stale-client-fallback",
      githubLogin: "dev",
      accessToken: "gho_token",
    });
    mocks.analysisSelectResult.mockReturnValueOnce({
      data: {
        analysis_data: dbAnalysis,
        generated_at: olderDbAt,
      },
      error: null,
    });
    mocks.contentSelectResult.mockReturnValueOnce({
      data: {
        content: staleResume,
        generated_at: staleResumeAt,
      },
      error: null,
    });
    mocks.generateResumeContent.mockResolvedValueOnce(freshResume);

    const res = await POST(
      makeGenerateRequest({
        role: "Backend Developer",
        regenerate: false,
        analysis: clientAnalysis,
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(body.content.professionalSummary).toBe(
      "Fresh backend resume matching new client scan."
    );
    expect(mocks.generateResumeContent).toHaveBeenCalledTimes(1);
    expect(mocks.generateResumeContent).toHaveBeenCalledWith(
      clientAnalysis,
      "Backend Developer",
      {
        bulletPoints: expect.stringContaining("Backend Developer"),
        projectDescriptions: expect.stringContaining("Backend Developer"),
        professionalSummary: expect.stringContaining("Backend Developer"),
        skillSummary: expect.stringContaining("Backend Developer"),
      },
      { onAnswer: expect.any(Function) }
    );
    expect(mocks.generateResumeContent.mock.calls[0]?.[0]).not.toEqual(
      dbAnalysis
    );
  });

  it("prefers newer DB analysis over older client analysis", async () => {
    const olderClientAt = "2026-12-04T09:00:00.000Z";
    const staleResumeAt = "2026-12-04T10:00:00.000Z";
    const newerDbAt = "2026-12-04T14:00:00.000Z";
    const freshResumeAt = "2026-12-04T14:01:00.000Z";

    const clientAnalysis = makeClassification(olderClientAt);
    const dbAnalysis = makeClassification(newerDbAt);
    const staleResume = makeResume(
      "Backend Developer",
      "Stale backend resume.",
      staleResumeAt
    );
    const freshResume = makeResume(
      "Backend Developer",
      "Fresh backend resume from newer DB scan.",
      freshResumeAt
    );

    mocks.getServerSession.mockResolvedValueOnce({
      githubId: "gh-newer-db",
      githubLogin: "dev",
      accessToken: "gho_token",
    });
    mocks.analysisSelectResult.mockReturnValueOnce({
      data: {
        analysis_data: dbAnalysis,
        generated_at: newerDbAt,
      },
      error: null,
    });
    mocks.contentSelectResult.mockReturnValueOnce({
      data: {
        content: staleResume,
        generated_at: staleResumeAt,
      },
      error: null,
    });
    mocks.generateResumeContent.mockResolvedValueOnce(freshResume);

    const res = await POST(
      makeGenerateRequest({
        role: "Backend Developer",
        regenerate: false,
        analysis: clientAnalysis,
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(body.content.professionalSummary).toBe(
      "Fresh backend resume from newer DB scan."
    );
    expect(mocks.generateResumeContent).toHaveBeenCalledTimes(1);
    expect(mocks.generateResumeContent).toHaveBeenCalledWith(
      dbAnalysis,
      "Backend Developer",
      {
        bulletPoints: expect.stringContaining("Backend Developer"),
        projectDescriptions: expect.stringContaining("Backend Developer"),
        professionalSummary: expect.stringContaining("Backend Developer"),
        skillSummary: expect.stringContaining("Backend Developer"),
      },
      { onAnswer: expect.any(Function) }
    );
    expect(mocks.generateResumeContent.mock.calls[0]?.[0]).not.toEqual(
      clientAnalysis
    );
  });

  it("serves cached resume when it is newer than or equal to the latest analysis", async () => {
    const analysisAt = "2026-12-04T10:00:00.000Z";
    const resumeAt = "2026-12-04T11:00:00.000Z";
    const analysis = makeClassification(analysisAt);
    const cachedResume = makeResume(
      "Frontend Developer",
      "Up-to-date cached summary.",
      resumeAt
    );

    mocks.getServerSession.mockResolvedValueOnce({
      githubId: "gh-fresh-cache",
      githubLogin: "dev",
      accessToken: "gho_token",
    });
    mocks.analysisSelectResult.mockReturnValueOnce({
      data: {
        analysis_data: analysis,
        generated_at: analysisAt,
      },
      error: null,
    });
    mocks.contentSelectResult.mockReturnValueOnce({
      data: {
        content: cachedResume,
        generated_at: resumeAt,
      },
      error: null,
    });

    const res = await POST(
      makeGenerateRequest({
        role: "Frontend Developer",
        regenerate: false,
        analysis,
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      content: cachedResume,
      cached: true,
    });
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
    expect(mocks.contentUpsertResult).not.toHaveBeenCalled();
  });

  it("regenerates when regenerate=true even if cached resume is newer than analysis", async () => {
    const analysisAt = "2026-12-04T10:00:00.000Z";
    const cachedAt = "2026-12-04T11:00:00.000Z";
    const analysis = makeClassification(analysisAt);
    const cachedResume = makeResume(
      "Full Stack Developer",
      "Existing cached draft.",
      cachedAt
    );
    const regeneratedResume = makeResume(
      "Full Stack Developer",
      "Explicitly regenerated draft.",
      "2026-12-04T12:00:00.000Z"
    );

    mocks.getServerSession.mockResolvedValueOnce({
      githubId: "gh-explicit-regenerate",
      githubLogin: "dev",
      accessToken: "gho_token",
    });
    mocks.analysisSelectResult.mockReturnValueOnce({
      data: {
        analysis_data: analysis,
        generated_at: analysisAt,
      },
      error: null,
    });
    mocks.contentSelectResult.mockReturnValueOnce({
      data: {
        content: cachedResume,
        generated_at: cachedAt,
      },
      error: null,
    });
    mocks.generateResumeContent.mockResolvedValueOnce(regeneratedResume);

    const res = await POST(
      makeGenerateRequest({
        role: "Full Stack Developer",
        regenerate: true,
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(body.content.professionalSummary).toBe(
      "Explicitly regenerated draft."
    );
    expect(mocks.generateResumeContent).toHaveBeenCalledTimes(1);
  });

  it("ignores future client analysis (> 60s skew) so valid cached resume is not treated as stale", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));

    const dbAnalysisAt = "2026-12-04T10:00:00.000Z";
    const cachedResumeAt = "2026-12-04T11:00:00.000Z";
    const futureClientAt = "2026-12-04T12:01:01.000Z";

    const dbAnalysis = makeClassification(dbAnalysisAt);
    const futureClientAnalysis = makeClassification(futureClientAt);
    const cachedResume = makeResume(
      "Frontend Developer",
      "Valid cached summary.",
      cachedResumeAt
    );

    mocks.getServerSession.mockResolvedValueOnce({
      githubId: "gh-future-client-cache-hit",
      githubLogin: "dev",
      accessToken: "gho_token",
    });
    mocks.analysisSelectResult.mockReturnValueOnce({
      data: {
        analysis_data: dbAnalysis,
        generated_at: dbAnalysisAt,
      },
      error: null,
    });
    mocks.contentSelectResult.mockReturnValueOnce({
      data: {
        content: cachedResume,
        generated_at: cachedResumeAt,
      },
      error: null,
    });

    const res = await POST(
      makeGenerateRequest({
        role: "Frontend Developer",
        regenerate: false,
        analysis: futureClientAnalysis,
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      content: cachedResume,
      cached: true,
    });
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
    expect(mocks.contentUpsertResult).not.toHaveBeenCalled();
  });

  it("ignores future client analysis (> 60s skew) and selects the stored DB analysis for generation", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));

    const dbAnalysisAt = "2026-12-04T10:00:00.000Z";
    const futureClientAt = "2026-12-04T12:05:00.000Z";
    const freshResumeAt = "2026-12-04T12:00:00.000Z";

    const dbAnalysis = makeClassification(dbAnalysisAt);
    const futureClientAnalysis = makeClassification(futureClientAt);
    const generatedResume = makeResume(
      "Backend Developer",
      "Generated from stored DB analysis.",
      freshResumeAt
    );

    mocks.getServerSession.mockResolvedValueOnce({
      githubId: "gh-future-client-db-selected",
      githubLogin: "dev",
      accessToken: "gho_token",
    });
    mocks.analysisSelectResult.mockReturnValueOnce({
      data: {
        analysis_data: dbAnalysis,
        generated_at: dbAnalysisAt,
      },
      error: null,
    });
    mocks.contentSelectResult.mockReturnValueOnce({
      data: null,
      error: null,
    });
    mocks.generateResumeContent.mockResolvedValueOnce(generatedResume);

    const res = await POST(
      makeGenerateRequest({
        role: "Backend Developer",
        regenerate: false,
        analysis: futureClientAnalysis,
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(body.content.professionalSummary).toBe(
      "Generated from stored DB analysis."
    );
    expect(mocks.generateResumeContent).toHaveBeenCalledTimes(1);
    expect(mocks.generateResumeContent).toHaveBeenCalledWith(
      dbAnalysis,
      "Backend Developer",
      {
        bulletPoints: expect.stringContaining("Backend Developer"),
        projectDescriptions: expect.stringContaining("Backend Developer"),
        professionalSummary: expect.stringContaining("Backend Developer"),
        skillSummary: expect.stringContaining("Backend Developer"),
      },
      { onAnswer: expect.any(Function) }
    );
    expect(mocks.generateResumeContent.mock.calls[0]?.[0]).not.toEqual(
      futureClientAnalysis
    );
  });

  it("accepts client analysis at the 60s clock-skew boundary", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));

    const dbAnalysisAt = "2026-12-04T10:00:00.000Z";
    const staleResumeAt = "2026-12-04T11:00:00.000Z";
    const skewedClientAt = "2026-12-04T12:01:00.000Z";
    const freshResumeAt = "2026-12-04T12:00:00.000Z";

    const dbAnalysis = makeClassification(dbAnalysisAt);
    const skewedClientAnalysis = makeClassification(skewedClientAt);
    const staleResume = makeResume(
      "Backend Developer",
      "Stale backend resume.",
      staleResumeAt
    );
    const freshResume = makeResume(
      "Backend Developer",
      "Generated from skewed client analysis.",
      freshResumeAt
    );

    mocks.getServerSession.mockResolvedValueOnce({
      githubId: "gh-skew-boundary-client",
      githubLogin: "dev",
      accessToken: "gho_token",
    });
    mocks.analysisSelectResult.mockReturnValueOnce({
      data: {
        analysis_data: dbAnalysis,
        generated_at: dbAnalysisAt,
      },
      error: null,
    });
    mocks.contentSelectResult.mockReturnValueOnce({
      data: {
        content: staleResume,
        generated_at: staleResumeAt,
      },
      error: null,
    });
    mocks.generateResumeContent.mockResolvedValueOnce(freshResume);

    const res = await POST(
      makeGenerateRequest({
        role: "Backend Developer",
        regenerate: false,
        analysis: skewedClientAnalysis,
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(mocks.generateResumeContent).toHaveBeenCalledTimes(1);
    expect(mocks.generateResumeContent).toHaveBeenCalledWith(
      skewedClientAnalysis,
      "Backend Developer",
      {
        bulletPoints: expect.stringContaining("Backend Developer"),
        projectDescriptions: expect.stringContaining("Backend Developer"),
        professionalSummary: expect.stringContaining("Backend Developer"),
        skillSummary: expect.stringContaining("Backend Developer"),
      },
      { onAnswer: expect.any(Function) }
    );
  });
});
