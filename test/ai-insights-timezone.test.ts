import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

// GET /api/ai-insights buckets the streak and the 90-day daily commit counts
// on the developer's clock, not UTC (#4901).

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  metrics: vi.fn(),
  checkAiQuota: vi.fn(),
  groq: vi.fn(),
}));

declare global {
  // eslint-disable-next-line no-var
  var metricsMemoryCache:
    Map<string, { value: unknown; expiresAt: number }> | undefined;
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.checkAiQuota,
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));

let userCounter = 0;

function request(query = "") {
  return new Request(
    `http://localhost/api/ai-insights?type=weekly_summary${query}`,
    { headers: { cookie: "next-auth.session-token=tok" } }
  );
}

/** `users.timezone` holds `savedTimeZone`; `ai_insights` holds `cachedContent`. */
function stubTables(
  savedTimeZone: string | null = null,
  cachedContent: object | null = null
) {
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const aiInsights = supabaseQueryStub({
    data: cachedContent ? { content: cachedContent } : null,
    error: null,
  });
  aiInsights.upsert = upsert;
  mocks.supabaseFrom.mockImplementation((table: string) =>
    table === "users"
      ? supabaseQueryStub({
          data: savedTimeZone ? { timezone: savedTimeZone } : null,
          error: null,
        })
      : aiInsights
  );
  return { upsert };
}

describe("GET /api/ai-insights — time zone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.metricsMemoryCache?.clear();
    vi.stubEnv("GROQ_API_KEY", "");
    userCounter += 1;
    // A fresh user per test keeps the in-memory rate limiter from spilling over.
    mocks.resolveAppUser.mockResolvedValue({ id: `user-tz-${userCounter}` });
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.getServerSession.mockResolvedValue({
      githubId: "42",
      githubLogin: "alice",
    });
    mocks.metrics.mockResolvedValue([
      { data: { "2026-12-01": 3 }, total: 3 },
      { open: 1, merged: 2, avgReviewHours: 30 },
      { current: 2, longest: 6, activeDays90d: 9 },
      { repos: [{ name: "devtrack", commits: 3 }] },
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("loads metrics in the browser's time zone", async () => {
    stubTables();
    const { GET } = await import("@/app/api/ai-insights/route");

    const res = await GET(request("&timezone=Asia%2FKolkata"));

    expect(res.status).toBe(200);
    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "Asia/Kolkata",
    });
  });

  it("prefers the time zone saved in settings over the browser's", async () => {
    stubTables("America/New_York");
    const { GET } = await import("@/app/api/ai-insights/route");

    await GET(request("&timezone=Asia%2FKolkata"));

    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "America/New_York",
    });
  });

  it("includes local-today contributions in the trend near midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T20:00:00Z"));
    stubTables("Asia/Kolkata");
    mocks.metrics.mockResolvedValue([
      { data: { "2026-10-20": 1, "2026-12-16": 1 }, total: 2 },
      { open: 0, merged: 0, avgReviewHours: 0 },
      { current: 1, longest: 1, activeDays90d: 2 },
      { repos: [] },
    ]);
    const { GET } = await import("@/app/api/ai-insights/route");

    const res = await GET(request());

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      data: { trend: { direction: "up", percentage: 0 } },
    });
  });

  it("uses the browser's time zone when the saved one is the UTC default", async () => {
    stubTables("UTC");
    const { GET } = await import("@/app/api/ai-insights/route");

    await GET(request("&timezone=Asia%2FKolkata"));

    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "Asia/Kolkata",
    });
  });

  it("falls back to UTC when no time zone is known", async () => {
    stubTables();
    const { GET } = await import("@/app/api/ai-insights/route");

    await GET(request());

    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "UTC",
    });
  });

  it("rejects an invalid time zone before loading metrics", async () => {
    const { upsert } = stubTables();
    const { GET } = await import("@/app/api/ai-insights/route");

    const res = await GET(request("&timezone=Mars%2FOlympus"));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid timezone" });
    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("returns 400 Invalid timezone even when a warm Supabase cache exists and skips quota/rate limits", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const cached = {
      insights: [],
      trend: { direction: "up", percentage: 10 },
      aiSummary: "Cached summary",
      locale: "en",
      timeZone: "UTC",
      generatedAt: "2026-12-01T00:00:00.000Z",
    };
    const { upsert } = stubTables(null, cached);
    const { GET } = await import("@/app/api/ai-insights/route");

    for (let i = 0; i < 6; i++) {
      const res = await GET(request("&timezone=Mars%2FOlympus"));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid timezone" });
    }

    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(mocks.checkAiQuota).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();

    const validRes = await GET(request("&timezone=UTC"));
    expect(validRes.status).toBe(200);
    expect((await validRes.json()).cached).toBe(true);
  });

  it("returns a Supabase cache hit when timeZone matches without consuming AI quota or rate limit", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const cached = {
      insights: [],
      trend: { direction: "up", percentage: 10 },
      aiSummary: "Kolkata summary",
      locale: "en",
      timeZone: "Asia/Kolkata",
      generatedAt: "2026-12-01T00:00:00.000Z",
    };
    const { upsert } = stubTables(null, cached);
    const { GET } = await import("@/app/api/ai-insights/route");

    for (let i = 0; i < 6; i++) {
      const res = await GET(request("&timezone=Asia%2FKolkata"));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ data: cached, cached: true });
    }

    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(mocks.checkAiQuota).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("regenerates and persists timeZone when cached timezone differs", async () => {
    const cachedUtc = {
      insights: [],
      trend: { direction: "up", percentage: 5 },
      aiSummary: "UTC summary",
      locale: "en",
      timeZone: "UTC",
      generatedAt: "2026-12-01T00:00:00.000Z",
    };
    const { upsert } = stubTables(null, cachedUtc);
    const { GET } = await import("@/app/api/ai-insights/route");

    const res = await GET(request("&timezone=Asia%2FKolkata"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.cached).toBe(false);
    expect(body.data.timeZone).toBe("Asia/Kolkata");
    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "Asia/Kolkata",
    });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({ timeZone: "Asia/Kolkata" }),
      }),
      { onConflict: "user_id,insight_type" }
    );
  });

  it("uses separate scoped cache keys per timeZone and does not cross-hit", async () => {
    stubTables();
    const { GET } = await import("@/app/api/ai-insights/route");

    const utcRes = await GET(request("&accountId=combined&timezone=UTC"));
    const utcBody = await utcRes.json();
    expect(utcRes.status).toBe(200);
    expect(utcBody.cached).toBe(false);
    expect(utcBody.data.timeZone).toBe("UTC");

    const kolkataRes = await GET(
      request("&accountId=combined&timezone=Asia%2FKolkata")
    );
    const kolkataBody = await kolkataRes.json();
    expect(kolkataRes.status).toBe(200);
    expect(kolkataBody.cached).toBe(false);
    expect(kolkataBody.data.timeZone).toBe("Asia/Kolkata");
    expect(mocks.metrics).toHaveBeenCalledTimes(2);

    const keys = [...(globalThis.metricsMemoryCache?.keys() ?? [])];
    expect(keys.some((k) => k.includes("timeZone=UTC"))).toBe(true);
    expect(keys.some((k) => k.includes("timeZone=Asia%2FKolkata"))).toBe(true);

    // Repeating Kolkata hits the scoped cache for Asia/Kolkata.
    const kolkataHit = await GET(
      request("&accountId=combined&timezone=Asia%2FKolkata")
    );
    expect((await kolkataHit.json()).cached).toBe(true);
    expect(mocks.metrics).toHaveBeenCalledTimes(2);

    // Invalid timezone still returns 400 when scoped caches are warm.
    const invalidRes = await GET(
      request("&accountId=combined&timezone=Mars%2FOlympus")
    );
    expect(invalidRes.status).toBe(400);
  });

  it("uses saved timezone precedence over request timezone even on warm cache", async () => {
    const cachedKolkata = {
      insights: [],
      trend: { direction: "up", percentage: 5 },
      aiSummary: "Kolkata summary",
      locale: "en",
      timeZone: "Asia/Kolkata",
      generatedAt: "2026-12-01T00:00:00.000Z",
    };
    const { upsert } = stubTables("America/New_York", cachedKolkata);
    const { GET } = await import("@/app/api/ai-insights/route");

    const missRes = await GET(request("&timezone=Asia%2FKolkata"));
    const missBody = await missRes.json();
    expect(missBody.cached).toBe(false);
    expect(missBody.data.timeZone).toBe("America/New_York");
    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "America/New_York",
    });
    expect(upsert).toHaveBeenCalledTimes(1);

    mocks.metrics.mockClear();
    stubTables("America/New_York", {
      ...cachedKolkata,
      timeZone: "America/New_York",
    });
    const hitRes = await GET(request("&timezone=Asia%2FKolkata"));
    expect((await hitRes.json()).cached).toBe(true);
    expect(mocks.metrics).not.toHaveBeenCalled();
  });

  it("accepts legacy cache entries without timeZone metadata without interpreting them as UTC", async () => {
    const legacyCached = {
      insights: [],
      trend: { direction: "up", percentage: 5 },
      aiSummary: "Legacy summary",
      locale: "en",
      generatedAt: "2026-12-01T00:00:00.000Z",
    };
    const { upsert } = stubTables(null, legacyCached);
    const { GET } = await import("@/app/api/ai-insights/route");

    const utcHit = await GET(request());
    expect(utcHit.status).toBe(200);
    expect(await utcHit.json()).toEqual({ data: legacyCached, cached: true });

    const kolkataHit = await GET(request("&timezone=Asia%2FKolkata"));
    expect(kolkataHit.status).toBe(200);
    expect(await kolkataHit.json()).toEqual({
      data: legacyCached,
      cached: true,
    });

    const { upsert: savedTzUpsert } = stubTables(
      "America/New_York",
      legacyCached
    );
    const savedTzHit = await GET(request("&timezone=Asia%2FKolkata"));
    expect(savedTzHit.status).toBe(200);
    expect(await savedTzHit.json()).toEqual({
      data: legacyCached,
      cached: true,
    });

    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
    expect(savedTzUpsert).not.toHaveBeenCalled();
  });
});
