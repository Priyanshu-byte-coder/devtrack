import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionClassification } from "@/types/cv-types";

/**
 * Covers the client-supplied fallback analysis that POST /api/cv/generate
 * accepts when no cv_analyses row is cached (see issue #4351).
 *
 * `@/lib/cv/cv-ai-generator` is deliberately NOT mocked: the real generator
 * and the real prompt builders run, so these tests fail the same way the
 * route does in production. Only the external boundaries are stubbed —
 * Groq (never reached without GROQ_API_KEY), Supabase, the session and the
 * rate limiter's Upstash transport.
 */

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  checkAiQuota: vi.fn(),
  resolveAppUser: vi.fn(),
  analysisResult: vi.fn(),
  cachedContentResult: vi.fn(),
  upsert: vi.fn(),
  upstashConfig: vi.fn(),
  upstashLimit: vi.fn(),
  groqChatCompletion: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/ai-quota", () => ({ checkAiQuota: mocks.checkAiQuota }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groqChatCompletion }));
vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mocks.upstashConfig,
  upstashRateLimitFixedWindow: mocks.upstashLimit,
}));
vi.mock("@/lib/supabase", () => {
  const builder = (table: string) => ({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(async () =>
      table === "cv_analyses"
        ? mocks.analysisResult()
        : mocks.cachedContentResult()
    ),
    upsert: mocks.upsert,
  });
  return { supabaseAdmin: { from: vi.fn(builder) } };
});

import { POST } from "@/app/api/cv/generate/route";

const ROLE = "Full Stack Developer";

/** A complete, classifier-shaped analysis. */
function validAnalysis(
  generatedAt = "2026-12-05T10:00:00.000Z"
): ContributionClassification {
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
    domains: [{ domain: "Frontend", score: 80, evidence: ["Tech: React"] }],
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
        complexity: "medium",
        prsMerged: 3,
        totalAdditions: 350,
        totalDeletions: 40,
        relevanceByRole: { [ROLE]: 90 },
        contributionHighlights: ["Added the contribution heatmap"],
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
    generatedAt,
  };
}

/** The exact payload from issue #4351: top-level shape only, empty inside. */
const SHALLOW_ONLY_PAYLOAD = {
  repositoryAnalyses: [],
  domains: [],
  techStack: {},
  contributionScores: {},
};

const request = (body: unknown) =>
  new Request("http://localhost/api/cv/generate", {
    method: "POST",
    body: JSON.stringify(body),
  });

let counter = 0;
let userId = "";

describe("POST /api/cv/generate — fallback analysis validation", () => {
  const originalGroqKey = process.env.GROQ_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GROQ_API_KEY;
    counter += 1;
    // Unique user per test so the in-memory fallback limiter never interferes.
    userId = `gh-fallback-${counter}`;
    mocks.getServerSession.mockResolvedValue({
      githubId: userId,
      githubLogin: "alice",
    });
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.resolveAppUser.mockResolvedValue({ id: "app-user-1" });
    // No cached analysis row: the client copy is the only source.
    mocks.analysisResult.mockReturnValue({ data: null, error: null });
    mocks.cachedContentResult.mockReturnValue({ data: null, error: null });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.upstashConfig.mockReturnValue({
      url: "https://upstash.test",
      token: "t",
    });
    mocks.upstashLimit.mockResolvedValue({ allowed: true });
  });

  afterEach(() => {
    if (originalGroqKey === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = originalGroqKey;
    }
  });

  it("rejects the issue #4351 payload with 400 before touching the limiter", async () => {
    const res = await POST(
      request({ role: ROLE, analysis: SHALLOW_ONLY_PAYLOAD })
    );

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(
      "Invalid analysis: techStack.languages must be an array"
    );
    // The whole point of the issue: no quota is spent, nothing is generated.
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.groqChatCompletion).not.toHaveBeenCalled();
  });

  it("still returns 404 when no analysis is cached and none is supplied", async () => {
    const res = await POST(request({ role: ROLE }));

    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe(
      "Analyze your GitHub activity first, then generate the resume."
    );
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
  });

  it("still returns 404 when the supplied analysis is explicitly null", async () => {
    const res = await POST(request({ role: ROLE, analysis: null }));

    expect(res.status).toBe(404);
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
  });

  it("generates from a valid client-supplied analysis", async () => {
    const res = await POST(request({ role: ROLE, analysis: validAnalysis() }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(body.content.role).toBe(ROLE);
    // No GROQ_API_KEY, so the rule-based fallback content is used.
    expect(body.content.source).toBe("fallback");
    expect(body.content.professionalSummary).toContain("Full Stack Developer");
    expect(mocks.upstashLimit).toHaveBeenCalledTimes(1);
  });

  it("ignores a malformed client analysis when a cached row exists", async () => {
    mocks.analysisResult.mockReturnValue({
      data: {
        analysis_data: validAnalysis(),
        generated_at: "2026-12-05T10:00:00.000Z",
      },
      error: null,
    });

    const res = await POST(
      request({ role: ROLE, analysis: SHALLOW_ONLY_PAYLOAD })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.content.source).toBe("fallback");
    expect(mocks.upstashLimit).toHaveBeenCalledTimes(1);
  });

  it("reports the offending field path without echoing submitted values", async () => {
    const analysis = validAnalysis() as unknown as Record<string, unknown>;
    analysis.contributionScores = {
      ...(analysis.contributionScores as Record<string, unknown>),
      topLanguages: "TypeScript,Secret-Project-Name",
    };

    const res = await POST(request({ role: ROLE, analysis }));
    const error = (await res.json()).error as string;

    expect(res.status).toBe(400);
    expect(error).toBe(
      "Invalid analysis: contributionScores.topLanguages must be an array"
    );
    expect(error).not.toContain("Secret-Project-Name");
  });

  it("rejects a malformed repository entry with an indexed path", async () => {
    const analysis = validAnalysis() as unknown as {
      repositoryAnalyses: Record<string, unknown>[];
    };
    delete analysis.repositoryAnalyses[0].relevanceByRole;

    const res = await POST(request({ role: ROLE, analysis }));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(
      "Invalid analysis: repositoryAnalyses[0].relevanceByRole must be an object"
    );
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
  });

  it("rejects a non-object analysis with 400 rather than 404", async () => {
    const res = await POST(request({ role: ROLE, analysis: "nope" }));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(
      "Invalid analysis: analysis must be an object"
    );
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
  });
});
