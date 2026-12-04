import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AI_FAILURE_CACHE_TTL_MS,
  CACHE_TTL_MS,
  getInsightCacheTtlMs,
} from "@/lib/ai-insights-cache";

// ─── hoisted mocks ──────────────────────────────────────────────────────────

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  metrics: vi.fn(),
  checkAiQuota: vi.fn(),
  groqChatCompletion: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/ai-prompts", () => ({
  weeklyProductivityPrompt: vi.fn().mockReturnValue("prompt"),
}));
vi.mock("@/lib/ai-mentor", () => ({
  analyzePatterns: vi.fn().mockReturnValue([]),
  computeTrends: vi.fn().mockReturnValue({ direction: "up", percentage: 5 }),
}));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.checkAiQuota,
}));
vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));

// ─── helpers ────────────────────────────────────────────────────────────────

interface UpsertedInsightRow {
  user_id: string;
  insight_type: string;
  content: {
    insights: unknown[];
    trend: Record<string, unknown>;
    aiSummary: string | null;
    generatedAt: string;
  };
  generated_at: string;
  expires_at: string;
}

const GITHUB_ID = "12345678";

let testCounter = 0;
function freshUUID(): string {
  testCounter += 1;
  return `660e8400-e29b-41d4-a716-${String(testCounter).padStart(12, "0")}`;
}

function makeRequest(type = "weekly_summary"): Request {
  return new Request(`http://localhost/api/ai-insights?type=${type}`, {
    headers: { cookie: "next-auth.session-token=tok" },
  });
}

function setupSupabaseCacheMiss() {
  const upsertChain = vi.fn().mockResolvedValue({ error: null });

  const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  const limit = vi.fn().mockReturnValue({ maybeSingle });
  const order = vi.fn().mockReturnValue({ limit });
  const gte = vi.fn().mockReturnValue({ order });
  const eqType = vi.fn().mockReturnValue({ gte });
  const eqUserId = vi.fn().mockReturnValue({ eq: eqType });
  const selectChain = vi.fn().mockReturnValue({ eq: eqUserId });

  mocks.supabaseFrom.mockReturnValue({
    select: selectChain,
    upsert: upsertChain,
  });

  return { upsertChain };
}

function setupStatefulSupabaseCache() {
  let storedRow: UpsertedInsightRow | null = null;

  const upsertChain = vi
    .fn()
    .mockImplementation(async (row: UpsertedInsightRow) => {
      storedRow = row;
      return { error: null };
    });

  const selectChain = vi.fn().mockImplementation(() => {
    let queryUserId = "";
    let queryType = "";
    let queryExpiresAtCutoff = "";

    const maybeSingle = vi.fn().mockImplementation(async () => {
      if (
        storedRow &&
        storedRow.user_id === queryUserId &&
        storedRow.insight_type === queryType &&
        storedRow.expires_at >= queryExpiresAtCutoff
      ) {
        return { data: storedRow, error: null };
      }
      return { data: null, error: null };
    });

    const limit = vi.fn().mockReturnValue({ maybeSingle });
    const order = vi.fn().mockReturnValue({ limit });
    const gte = vi.fn().mockImplementation((_col: string, cutoff: string) => {
      queryExpiresAtCutoff = cutoff;
      return { order };
    });
    const eqType = vi.fn().mockImplementation((_col: string, val: string) => {
      queryType = val;
      return { gte };
    });
    const eqUserId = vi.fn().mockImplementation((_col: string, val: string) => {
      queryUserId = val;
      return { eq: eqType };
    });

    return { eq: eqUserId };
  });

  mocks.supabaseFrom.mockReturnValue({
    select: selectChain,
    upsert: upsertChain,
  });

  return { upsertChain };
}

function mockGroqOk(content: string | undefined | null) {
  mocks.groqChatCompletion.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content } }],
    }),
    text: async () => "",
  });
}

function mockGroqError(status: number, body = "Upstream error") {
  mocks.groqChatCompletion.mockResolvedValue({
    ok: false,
    status,
    json: async () => ({ error: body }),
    text: async () => body,
  });
}

function getUpsertedTtlMs(
  upsertChain: ReturnType<typeof vi.fn>,
  callIndex = 0
) {
  const row = upsertChain.mock.calls[callIndex][0] as UpsertedInsightRow;
  return (
    new Date(row.expires_at).getTime() - new Date(row.generated_at).getTime()
  );
}

// ─── unit tests: getInsightCacheTtlMs ───────────────────────────────────────

describe("getInsightCacheTtlMs", () => {
  it("returns 10 minutes when AI summary is expected and came back null", () => {
    expect(
      getInsightCacheTtlMs({ expectsAiSummary: true, aiSummary: null })
    ).toBe(AI_FAILURE_CACHE_TTL_MS);
    expect(AI_FAILURE_CACHE_TTL_MS).toBe(10 * 60 * 1000);
  });

  it("returns 24 hours when AI summary is expected and non-empty", () => {
    expect(
      getInsightCacheTtlMs({
        expectsAiSummary: true,
        aiSummary: "Great week!",
      })
    ).toBe(CACHE_TTL_MS);
    expect(CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("returns 24 hours when AI summary is not expected and aiSummary is null", () => {
    expect(
      getInsightCacheTtlMs({ expectsAiSummary: false, aiSummary: null })
    ).toBe(CACHE_TTL_MS);
  });

  it("returns 24 hours when AI summary is not expected even if aiSummary is non-null", () => {
    expect(
      getInsightCacheTtlMs({
        expectsAiSummary: false,
        aiSummary: "Unexpected summary",
      })
    ).toBe(CACHE_TTL_MS);
  });
});

// ─── route tests: cache TTL & completion trimming ───────────────────────────

describe("GET /api/ai-insights — cache TTL and Groq validation", () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    vi.stubEnv("GROQ_API_KEY", "test-key");

    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mocks.getServerSession.mockResolvedValue({
      githubId: GITHUB_ID,
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: freshUUID() });
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.metrics.mockResolvedValue([
      { data: {}, total: 0 },
      { open: 0, merged: 0 },
      { current: 0, longest: 0, totalActiveDays: 0 },
      { repos: [] },
    ]);
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each([503, 429])(
    "caches failed Groq HTTP %i response for 10 minutes with aiSummary null",
    async (status) => {
      const { upsertChain } = setupSupabaseCacheMiss();
      mockGroqError(status);

      const { GET } = await import("@/app/api/ai-insights/route");
      const res = await GET(makeRequest("weekly_summary"));
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.cached).toBe(false);
      expect(body.data.aiSummary).toBeNull();
      expect(upsertChain).toHaveBeenCalledTimes(1);
      expect(getUpsertedTtlMs(upsertChain)).toBe(10 * 60 * 1000);
    }
  );

  it("caches thrown/timed-out groqChatCompletion errors for 10 minutes", async () => {
    const { upsertChain } = setupSupabaseCacheMiss();
    mocks.groqChatCompletion.mockRejectedValue(
      new DOMException(
        "The operation was aborted due to timeout",
        "TimeoutError"
      )
    );

    const { GET } = await import("@/app/api/ai-insights/route");
    const res = await GET(makeRequest("weekly_summary"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.aiSummary).toBeNull();
    expect(upsertChain).toHaveBeenCalledTimes(1);
    expect(getUpsertedTtlMs(upsertChain)).toBe(10 * 60 * 1000);
  });

  it.each(["", "   \n\t "])(
    "treats empty or whitespace-only completion %j as null and caches for 10 minutes",
    async (blankContent) => {
      const { upsertChain } = setupSupabaseCacheMiss();
      mockGroqOk(blankContent);

      const { GET } = await import("@/app/api/ai-insights/route");
      const res = await GET(makeRequest("weekly_summary"));
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.aiSummary).toBeNull();
      expect(upsertChain).toHaveBeenCalledTimes(1);
      expect(getUpsertedTtlMs(upsertChain)).toBe(10 * 60 * 1000);
    }
  );

  it("trims valid completion whitespace and caches for 24 hours", async () => {
    const { upsertChain } = setupSupabaseCacheMiss();
    mockGroqOk("  Great week!  ");

    const { GET } = await import("@/app/api/ai-insights/route");
    const res = await GET(makeRequest("weekly_summary"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.aiSummary).toBe("Great week!");
    expect(upsertChain).toHaveBeenCalledTimes(1);
    expect(getUpsertedTtlMs(upsertChain)).toBe(24 * 60 * 60 * 1000);
    const upsertedRow = upsertChain.mock.calls[0][0] as UpsertedInsightRow;
    expect(upsertedRow.content.aiSummary).toBe("Great week!");
  });

  it.each(["pattern", "recommendation"] as const)(
    "keeps 24-hour TTL and skips Groq for %s insight type",
    async (type) => {
      const { upsertChain } = setupSupabaseCacheMiss();

      const { GET } = await import("@/app/api/ai-insights/route");
      const res = await GET(makeRequest(type));
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.aiSummary).toBeNull();
      expect(mocks.groqChatCompletion).not.toHaveBeenCalled();
      expect(upsertChain).toHaveBeenCalledTimes(1);
      expect(getUpsertedTtlMs(upsertChain)).toBe(24 * 60 * 60 * 1000);
    }
  );

  it("keeps 24-hour TTL and skips Groq for weekly_summary when GROQ_API_KEY is unset", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    const { upsertChain } = setupSupabaseCacheMiss();

    const { GET } = await import("@/app/api/ai-insights/route");
    const res = await GET(makeRequest("weekly_summary"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.aiSummary).toBeNull();
    expect(mocks.groqChatCompletion).not.toHaveBeenCalled();
    expect(upsertChain).toHaveBeenCalledTimes(1);
    expect(getUpsertedTtlMs(upsertChain)).toBe(24 * 60 * 60 * 1000);
  });

  it("serves failed summary from cache for 10 minutes, then retries Groq after expiry", async () => {
    const { upsertChain } = setupStatefulSupabaseCache();
    mockGroqError(503);

    const { GET } = await import("@/app/api/ai-insights/route");

    // 1. Initial request fails -> cached for 10 minutes with aiSummary: null
    const firstRes = await GET(makeRequest("weekly_summary"));
    const firstBody = await firstRes.json();
    expect(firstRes.status).toBe(200);
    expect(firstBody.cached).toBe(false);
    expect(firstBody.data.aiSummary).toBeNull();
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1);
    expect(getUpsertedTtlMs(upsertChain, 0)).toBe(10 * 60 * 1000);

    // 2. Within 10 minutes -> served from cache without calling Groq again
    vi.advanceTimersByTime(5 * 60 * 1000);
    const secondRes = await GET(makeRequest("weekly_summary"));
    const secondBody = await secondRes.json();
    expect(secondRes.status).toBe(200);
    expect(secondBody.cached).toBe(true);
    expect(secondBody.data.aiSummary).toBeNull();
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1);

    // 3. Past 10 minutes -> cache entry expired, Groq retried and cached for 24h
    vi.advanceTimersByTime(5 * 60 * 1000 + 1);
    mockGroqOk("  Recovered summary!  ");
    const thirdRes = await GET(makeRequest("weekly_summary"));
    const thirdBody = await thirdRes.json();
    expect(thirdRes.status).toBe(200);
    expect(thirdBody.cached).toBe(false);
    expect(thirdBody.data.aiSummary).toBe("Recovered summary!");
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(2);
    expect(getUpsertedTtlMs(upsertChain, 1)).toBe(24 * 60 * 60 * 1000);
  });
});
