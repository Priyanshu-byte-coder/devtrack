import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/cv/generate/route";
import type {
  ContributionClassification,
  ResumeContent,
} from "@/types/cv-types";

// cv_analyses and cv_generated_content reference users(id), so the AI Resume
// cache must be read and written with users.id, not the GitHub id (#4089).

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  generateResumeContent: vi.fn(),
  analysisRow: vi.fn(),
  contentRow: vi.fn(),
  upsertResult: vi.fn(),
  builders: {} as Record<string, Record<string, ReturnType<typeof vi.fn>>>,
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
// No access token in the session, so the profile lookup never calls GitHub.
vi.mock("@/lib/github-request", () => ({ githubRequest: vi.fn() }));
vi.mock("@/lib/cv/cv-ai-generator", () => ({
  generateResumeContent: mocks.generateResumeContent,
}));

vi.mock("@/lib/supabase", () => {
  const builder = (table: string) => {
    const b: Record<string, ReturnType<typeof vi.fn>> = {};
    for (const m of ["select", "eq", "gte", "order", "limit"]) {
      b[m] = vi.fn(() => b);
    }
    b.maybeSingle = vi.fn(async () =>
      table === "cv_analyses" ? mocks.analysisRow() : mocks.contentRow()
    );
    b.upsert = vi.fn(async () => mocks.upsertResult());
    mocks.builders[table] = b;
    return b;
  };
  const tables: Record<string, ReturnType<typeof builder>> = {};
  return {
    supabaseAdmin: {
      from: vi.fn((table: string) => (tables[table] ??= builder(table))),
    },
  };
});

const analysis = {
  primaryDomain: "Backend",
  domains: [],
  techStack: { languages: [], frameworks: [], tools: [] },
  repositoryAnalyses: [],
  contributionScores: {},
  generatedAt: "2026-12-01T00:00:00.000Z",
} as unknown as ContributionClassification;

const resume = {
  role: "Backend Engineer",
  professionalSummary: "summary",
  bulletPoints: [],
  projectDescriptions: [],
  skillSummary: "",
  skills: [],
  generatedAt: "2026-12-01T00:00:00.000Z",
} as unknown as ResumeContent;

function request(body: unknown) {
  return new Request("http://localhost/api/cv/generate", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

let sessionCounter = 0;

describe("POST /api/cv/generate cache key", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // A fresh GitHub id per test keeps the in-memory rate limiter out of the way.
    sessionCounter += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: `58323${sessionCounter}`,
      githubLogin: "octocat",
      user: { name: "Octo Cat", email: null },
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "app-user-uuid" });
    mocks.analysisRow.mockReturnValue({
      data: { analysis_data: analysis },
      error: null,
    });
    mocks.contentRow.mockReturnValue({ data: null, error: null });
    mocks.upsertResult.mockReturnValue({ data: null, error: null });
    mocks.generateResumeContent.mockResolvedValue(resume);
  });

  it("reads the analysis and the resume cache by users.id", async () => {
    const res = await POST(request({ role: "Backend Engineer" }));

    expect(res.status).toBe(200);
    expect(mocks.resolveAppUser).toHaveBeenCalledWith(
      `58323${sessionCounter}`,
      "octocat"
    );
    for (const table of ["cv_analyses", "cv_generated_content"]) {
      expect(mocks.builders[table].eq).toHaveBeenCalledWith(
        "user_id",
        "app-user-uuid"
      );
      expect(mocks.builders[table].eq).not.toHaveBeenCalledWith(
        "user_id",
        `58323${sessionCounter}`
      );
    }
  });

  it("writes the generated resume with users.id", async () => {
    const res = await POST(request({ role: "Backend Engineer" }));

    expect(res.status).toBe(200);
    expect(mocks.builders.cv_generated_content.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "app-user-uuid",
        role: "Backend Engineer",
      }),
      { onConflict: "user_id,role" }
    );
  });

  it.each([
    [undefined, "hi", false],
    ["es", "hi", false],
    ["hi", "hi", true],
  ] as const)(
    "checks cached locale %s against the request locale %s",
    async (cachedLocale, locale, hit) => {
      mocks.contentRow.mockReturnValue({
        data: { content: { ...resume, locale: cachedLocale } },
      });
      const req = request({ role: resume.role });
      req.headers.set("cookie", `devtrack-locale=${locale}`);
      const result = await POST(req);
      expect((await result.json()).cached).toBe(hit);
      if (!hit) {
        expect(mocks.generateResumeContent).toHaveBeenCalledWith(
          analysis,
          resume.role,
          expect.anything(),
          expect.objectContaining({ locale })
        );
        expect(mocks.builders.cv_generated_content.upsert).toHaveBeenCalledWith(
          expect.objectContaining({
            content: expect.objectContaining({ locale }),
          }),
          expect.anything()
        );
      }
    }
  );

  it("serves a cached resume without calling the AI again", async () => {
    mocks.contentRow.mockReturnValue({
      data: { content: { ...resume, profile: { login: "octocat" } } },
      error: null,
    });

    const res = await POST(request({ role: "Backend Engineer" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(true);
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });

  it("still returns the resume but logs an error when the cache write fails", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    mocks.upsertResult.mockReturnValue({
      data: null,
      error: {
        code: "23503",
        message:
          'insert or update on table "cv_generated_content" violates foreign key constraint "cv_generated_content_user_id_fkey"',
      },
    });

    const res = await POST(request({ role: "Backend Engineer" }));

    expect(res.status).toBe(200);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "CV generate: Supabase cache upsert failed:",
      "23503",
      expect.stringContaining("cv_generated_content_user_id_fkey")
    );
    consoleErrorSpy.mockRestore();
  });

  it("returns 500 without calling the AI when the app user can't be resolved", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);

    const res = await POST(request({ role: "Backend Engineer" }));

    expect(res.status).toBe(500);
    expect(mocks.generateResumeContent).not.toHaveBeenCalled();
  });
});
