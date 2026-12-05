import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/cv/generate/route";
import type { ResumeContent } from "@/types/cv-types";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  from: vi.fn(),
  generate: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock("@/lib/cv/cv-ai-generator", () => ({
  generateResumeContent: mocks.generate,
}));

const appUserId = "46dfec4d-fd18-432c-9aa2-cbfffc277e32";
const now = new Date("2026-12-05T00:00:00.000Z");
const aiContent = {
  source: "ai",
  role: "Backend Developer",
  professionalSummary: "Builds reliable APIs with TypeScript.",
  skillSummary: "TypeScript development.",
  bulletPoints: [],
  projectDescriptions: [],
  skills: [],
  generatedAt: now.toISOString(),
} satisfies ResumeContent & { source: string };
const fallbackContent = {
  ...aiContent,
  source: "fallback",
  professionalSummary:
    "Backend Developer with hands-on Backend engineering experience.",
};
const analysis = {
  repositoryAnalyses: [],
  domains: [],
  contributionScores: {},
  techStack: {},
};

function selectOne() {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(),
  };
}

const analysisQuery = selectOne();
const cache = { ...selectOne(), upsert: vi.fn() };
const users = { ...selectOne(), single: vi.fn() };
let githubId = 100;

function generateRequest(regenerate = false, includeAnalysis = false) {
  return new Request("http://localhost/api/cv/generate", {
    method: "POST",
    body: JSON.stringify({
      role: aiContent.role,
      regenerate,
      ...(includeAnalysis && { analysis }),
    }),
  });
}

describe("POST /api/cv/generate cache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    mocks.getServerSession.mockResolvedValue({
      githubId: String(++githubId),
      githubLogin: "developer",
    });
    users.single.mockResolvedValue({ data: { id: appUserId }, error: null });
    analysisQuery.maybeSingle.mockResolvedValue({
      data: { analysis_data: analysis },
    });
    cache.maybeSingle.mockResolvedValue({ data: null });
    cache.upsert.mockResolvedValue({ error: null });
    mocks.generate.mockResolvedValue(aiContent);
    const tables = {
      users,
      cv_analyses: analysisQuery,
      cv_generated_content: cache,
    };
    mocks.from.mockImplementation(
      (table: keyof typeof tables) => tables[table]
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("writes AI content for the authenticated app user with a 24-hour TTL and reuses it", async () => {
    const response = await POST(generateRequest());

    expect(response.status).toBe(200);
    const { content, cached } = await response.json();
    expect(cached).toBe(false);
    expect(users.eq).toHaveBeenCalledWith("github_id", String(githubId));
    expect(analysisQuery.eq).toHaveBeenCalledWith("user_id", appUserId);
    expect(cache.eq).toHaveBeenCalledWith("user_id", appUserId);
    expect(cache.eq).toHaveBeenCalledWith("role", aiContent.role);
    expect(cache.gte).toHaveBeenCalledWith("expires_at", now.toISOString());
    expect(content).toMatchObject(aiContent);
    expect(cache.upsert).toHaveBeenCalledWith(
      {
        user_id: appUserId,
        role: aiContent.role,
        content,
        generated_at: now.toISOString(),
        expires_at: "2026-12-06T00:00:00.000Z",
      },
      { onConflict: "user_id,role" }
    );

    cache.maybeSingle.mockResolvedValue({ data: { content } });
    const cachedResponse = await POST(generateRequest());
    expect(await cachedResponse.json()).toEqual({ content, cached: true });
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    expect(cache.upsert).toHaveBeenCalledTimes(1);
  });

  it("returns fallback content without caching it and can cache a successful retry", async () => {
    mocks.generate.mockResolvedValueOnce(fallbackContent);

    const response = await POST(generateRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      cached: false,
      content: fallbackContent,
    });
    expect(cache.upsert).not.toHaveBeenCalled();

    const retry = await POST(generateRequest());
    expect(await retry.json()).toMatchObject({
      cached: false,
      content: aiContent,
    });
    expect(cache.upsert).toHaveBeenCalledTimes(1);
  });

  it("preserves an existing AI cache entry when forced regeneration uses fallback", async () => {
    cache.maybeSingle.mockResolvedValue({ data: { content: aiContent } });
    mocks.generate.mockResolvedValueOnce(fallbackContent);

    const regenerated = await POST(generateRequest(true));
    expect(await regenerated.json()).toMatchObject({
      cached: false,
      content: fallbackContent,
    });
    expect(cache.upsert).not.toHaveBeenCalled();

    const cached = await POST(generateRequest());
    expect(await cached.json()).toMatchObject({
      cached: true,
      content: { ...aiContent, profile: { login: "developer" } },
    });
    expect(mocks.generate).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, "fallback"])(
    "regenerates cached content whose source is %s",
    async (source) => {
      cache.maybeSingle.mockResolvedValue({
        data: { content: { ...aiContent, source } },
      });

      const response = await POST(generateRequest());

      expect(await response.json()).toMatchObject({
        cached: false,
        content: aiContent,
      });
      expect(mocks.generate).toHaveBeenCalledWith(analysis, aiContent.role);
      expect(cache.upsert).toHaveBeenCalledTimes(1);
    }
  );

  it("uses the client analysis and skips persistence if the app user lookup fails", async () => {
    users.single.mockResolvedValue({
      data: null,
      error: { code: "lookup-failed" },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(generateRequest(false, true));

    expect(await response.json()).toMatchObject({
      cached: false,
      content: aiContent,
    });
    expect(mocks.generate).toHaveBeenCalledWith(analysis, aiContent.role);
    expect(mocks.from).toHaveBeenCalledTimes(1);
    expect(cache.upsert).not.toHaveBeenCalled();
  });

  it("requires an authenticated GitHub user before accessing the cache", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    expect((await POST(generateRequest())).status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("keeps the five-request limit for uncached generation attempts", async () => {
    mocks.generate.mockResolvedValue(fallbackContent);
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await POST(generateRequest())).status).toBe(200);
    }

    const limited = await POST(generateRequest());
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("3600");
    expect(mocks.generate).toHaveBeenCalledTimes(5);
  });
});
