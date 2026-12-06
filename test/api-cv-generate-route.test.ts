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

const analysis = {
  primaryDomain: "FullStack",
  domains: [],
  techStack: { languages: [], frameworks: [], tools: [] },
  repositoryAnalyses: [],
  contributionScores: {},
  generatedAt: "2026-11-29T10:00:00.000Z",
} as unknown as ContributionClassification;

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

  it("returns 400 when role is missing", async () => {
    const res = await POST(request({}));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Missing required field: role",
    });
    expect(mocks.upstashLimit).not.toHaveBeenCalled();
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

  it("enforces checkAiQuota when GROQ_API_KEY is configured", async () => {
    process.env.GROQ_API_KEY = "test-groq-key";
    mocks.checkAiQuota.mockResolvedValueOnce(
      NextResponse.json(
        { error: "AI usage limit reached. Please try again later." },
        { status: 429, headers: { "Retry-After": "120" } }
      )
    );

    const res = await POST(request({ role: ROLE }));

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("120");
    expect(mocks.checkAiQuota).toHaveBeenCalledWith(userId);
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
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
    expect(mocks.generateResumeContent).toHaveBeenCalledWith(analysis, ROLE);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });
});
