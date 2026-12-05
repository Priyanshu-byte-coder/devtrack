/**
 * POST /api/cv/generate — the client-supplied fallback analysis (#4351).
 *
 * `generateResumeContent` is spied on but NOT stubbed: the real generator runs
 * the rule-based path (no GROQ_API_KEY, so no network call), which is what made
 * a malformed fallback analysis throw a 500 after the rate limiter had already
 * charged the user a generation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionClassification } from "@/types/cv-types";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  analysisRow: vi.fn(),
  contentRow: vi.fn(),
  upsert: vi.fn(),
  upstashConfig: vi.fn(),
  upstashLimit: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
// The session carries no accessToken, so the profile lookup never calls GitHub.
vi.mock("@/lib/github-request", () => ({ githubRequest: vi.fn() }));
vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mocks.upstashConfig,
  upstashRateLimitFixedWindow: mocks.upstashLimit,
}));
vi.mock("@/lib/cv/cv-ai-generator", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/cv/cv-ai-generator")>();
  return {
    ...actual,
    generateResumeContent: vi.fn(actual.generateResumeContent),
  };
});
vi.mock("@/lib/supabase", () => {
  const builder = (table: string) => {
    const b: Record<string, ReturnType<typeof vi.fn>> = {};
    for (const m of ["select", "eq", "gte", "order", "limit"]) {
      b[m] = vi.fn(() => b);
    }
    b.maybeSingle = vi.fn(async () =>
      table === "cv_analyses" ? mocks.analysisRow() : mocks.contentRow()
    );
    b.upsert = mocks.upsert;
    return b;
  };
  const tables: Record<string, ReturnType<typeof builder>> = {};
  return {
    supabaseAdmin: {
      from: vi.fn((table: string) => (tables[table] ??= builder(table))),
    },
  };
});

import { POST } from "@/app/api/cv/generate/route";
import { generateResumeContent } from "@/lib/cv/cv-ai-generator";

const generateSpy = vi.mocked(generateResumeContent);

const ROLE = "Full Stack Developer";

/** Well-formed classifier output, valid at every depth. */
const VALID_ANALYSIS: ContributionClassification = {
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 3,
      },
    ],
    frameworks: [
      { name: "React", confidence: "high", source: "topic", occurrences: 2 },
    ],
    tools: [],
  },
  domains: [{ domain: "FullStack", score: 64, evidence: ["Tech: React"] }],
  primaryDomain: "FullStack",
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "owner/devtrack",
      url: "https://github.com/owner/devtrack",
      description: "Track developer activity.",
      detectedDomains: ["FullStack"],
      languages: ["TypeScript"],
      topics: ["react"],
      complexity: "medium",
      prsMerged: 4,
      totalAdditions: 2000,
      totalDeletions: 100,
      relevanceByRole: { [ROLE]: 64 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 4,
    totalCommits: 20,
    totalAdditions: 2000,
    totalDeletions: 100,
    totalReposContributed: 1,
    totalIssues: 0,
    totalReviews: 2,
    avgPRSize: 525,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-12-06T00:00:00.000Z",
};

/** The payload from #4351: passes a top-level-only shape check. */
const SHALLOW_MALFORMED = {
  repositoryAnalyses: [],
  domains: [],
  techStack: {},
  contributionScores: {},
};

const request = (body: unknown) =>
  new Request("http://localhost/api/cv/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

/** Any real network call is a test bug; assert on this instead of mocking it away. */
const fetchSpy = vi.fn(async () => {
  throw new Error("no network calls expected in this test");
});

let counter = 0;
let userId = "";

/** No cached analysis row, so the client copy is the source. */
const noCachedAnalysis = () =>
  mocks.analysisRow.mockReturnValue({ data: null, error: null });

describe("POST /api/cv/generate fallback analysis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchSpy);
    delete process.env.GROQ_API_KEY;
    counter += 1;
    // Unique user per test so the in-memory fallback limiter never interferes.
    userId = `gh-fallback-${counter}`;
    mocks.getServerSession.mockResolvedValue({
      githubId: userId,
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "app-user-1" });
    mocks.analysisRow.mockReturnValue({
      data: { analysis_data: VALID_ANALYSIS },
      error: null,
    });
    mocks.contentRow.mockReturnValue({ data: null, error: null });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.upstashConfig.mockReturnValue({
      url: "https://upstash.test",
      token: "t",
    });
    mocks.upstashLimit.mockResolvedValue({ allowed: true });
  });

  /* ── unchanged behavior ─────────────────────────────────────── */

  it("returns 401 without a session", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const res = await POST(
      request({ role: ROLE, analysis: SHALLOW_MALFORMED })
    );

    expect(res.status).toBe(401);
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it("returns 400 for a missing role before looking at the analysis", async () => {
    const res = await POST(request({ analysis: SHALLOW_MALFORMED }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Missing required field: role" });
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
  });

  it("returns 400 for a whitespace-only role", async () => {
    const res = await POST(request({ role: "   ", analysis: VALID_ANALYSIS }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Missing required field: role" });
  });

  it("serves cached generated content without the limiter or the generator", async () => {
    mocks.contentRow.mockReturnValue({
      data: { content: { role: ROLE, profile: { login: "alice" } } },
      error: null,
    });

    const res = await POST(request({ role: ROLE, analysis: VALID_ANALYSIS }));

    expect(res.status).toBe(200);
    expect((await res.json()).cached).toBe(true);
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it("regenerates past cached content when regenerate is true", async () => {
    mocks.contentRow.mockReturnValue({
      data: { content: { role: ROLE, profile: { login: "alice" } } },
      error: null,
    });

    const res = await POST(
      request({ role: ROLE, regenerate: true, analysis: VALID_ANALYSIS })
    );

    expect(res.status).toBe(200);
    expect((await res.json()).cached).toBe(false);
    expect(generateSpy).toHaveBeenCalledTimes(1);
  });

  it("returns 429 with Retry-After when the limiter denies", async () => {
    mocks.upstashLimit.mockResolvedValue({ allowed: false, retryAfter: 1800 });

    const res = await POST(request({ role: ROLE, analysis: VALID_ANALYSIS }));

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("1800");
    expect(generateSpy).not.toHaveBeenCalled();
  });

  /* ── the cached analysis wins and is never validated ────────── */

  it("ignores a malformed body when a cached analysis row exists", async () => {
    const res = await POST(
      request({ role: ROLE, analysis: SHALLOW_MALFORMED })
    );

    expect(res.status).toBe(200);
    expect((await res.json()).cached).toBe(false);
    // The DB copy was used; the malformed body never reached the generator.
    expect(generateSpy).toHaveBeenCalledWith(VALID_ANALYSIS, ROLE);
  });

  it("does not validate the DB-sourced analysis (deliberately out of scope)", async () => {
    // Older cached rows may not match the current shape. Validating them is a
    // separate concern, so a malformed row still behaves exactly as before.
    mocks.analysisRow.mockReturnValue({
      data: { analysis_data: SHALLOW_MALFORMED },
      error: null,
    });

    const res = await POST(request({ role: ROLE }));

    expect(res.status).toBe(500);
    expect(generateSpy).toHaveBeenCalledTimes(1);
  });

  /* ── no cached row: the client copy is the source ───────────── */

  it("returns 404 when no cached row exists and no analysis is sent", async () => {
    noCachedAnalysis();

    const res = await POST(request({ role: ROLE }));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: "Analyze your GitHub activity first, then generate the resume.",
    });
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it("returns 404 when no cached row exists and analysis is null", async () => {
    noCachedAnalysis();

    const res = await POST(request({ role: ROLE, analysis: null }));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: "Analyze your GitHub activity first, then generate the resume.",
    });
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it("rejects the #4351 payload with 400 and charges no quota", async () => {
    noCachedAnalysis();

    const res = await POST(
      request({ role: ROLE, analysis: SHALLOW_MALFORMED })
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Invalid analysis: techStack.languages must be an array",
    });
    // The whole point of the fix: no quota, no generator, no cache write.
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
    expect(generateSpy).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "an empty contributionScores object",
      analysis: { ...VALID_ANALYSIS, contributionScores: {} },
      error:
        "Invalid analysis: contributionScores.totalPRsMerged must be a finite number of at least 0",
    },
    {
      name: "a malformed tech stack entry",
      analysis: {
        ...VALID_ANALYSIS,
        techStack: {
          ...VALID_ANALYSIS.techStack,
          tools: [
            {
              name: "Docker",
              confidence: "certain",
              source: "topic",
              occurrences: 1,
            },
          ],
        },
      },
      error:
        "Invalid analysis: techStack.tools[0].confidence must be one of: high, medium, low",
    },
    {
      name: "an unknown primary domain",
      analysis: { ...VALID_ANALYSIS, primaryDomain: "Blockchain" },
      error:
        "Invalid analysis: primaryDomain must be one of: Frontend, Backend, AI_ML, DevOps, DataScience, Security, Mobile, Systems, FullStack",
    },
    {
      name: "a non-object analysis",
      analysis: "not an object",
      error: "Invalid analysis: analysis must be an object",
    },
    {
      name: "a negative commit total",
      analysis: {
        ...VALID_ANALYSIS,
        contributionScores: {
          ...VALID_ANALYSIS.contributionScores,
          totalCommits: -5,
        },
      },
      error:
        "Invalid analysis: contributionScores.totalCommits must be a finite number of at least 0",
    },
  ])("rejects $name with 400 and no quota", async ({ analysis, error }) => {
    noCachedAnalysis();

    const res = await POST(request({ role: ROLE, analysis }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
    expect(generateSpy).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("generates a resume from a valid fallback analysis", async () => {
    noCachedAnalysis();

    const res = await POST(request({ role: ROLE, analysis: VALID_ANALYSIS }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(generateSpy).toHaveBeenCalledWith(VALID_ANALYSIS, ROLE);
    // Real rule-based output, not a stub.
    expect(body.content.professionalSummary).toContain(ROLE);
    expect(body.content.skills.length).toBeGreaterThan(0);
    expect(body.content.bulletPoints.length).toBeGreaterThan(0);
    expect(mocks.upstashLimit).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  it("accepts a valid fallback analysis for a custom role", async () => {
    noCachedAnalysis();
    const customRole = "Developer Experience Engineer";

    const res = await POST(
      request({ role: customRole, analysis: VALID_ANALYSIS })
    );

    expect(res.status).toBe(200);
    expect(generateSpy).toHaveBeenCalledWith(VALID_ANALYSIS, customRole);
    expect((await res.json()).content.professionalSummary).toContain(
      customRole
    );
  });

  it("makes no network call on any of these paths", async () => {
    noCachedAnalysis();

    await POST(request({ role: ROLE, analysis: SHALLOW_MALFORMED }));
    await POST(request({ role: ROLE, analysis: VALID_ANALYSIS }));

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
