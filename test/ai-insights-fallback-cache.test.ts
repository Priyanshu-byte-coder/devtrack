import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  metrics: vi.fn(),
  groq: vi.fn(),
  quota: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/ai-prompts", () => ({
  weeklyProductivityPrompt: () => ({ system: "system", data: "data" }),
}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.quota,
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));

const DAY = 24 * 60 * 60 * 1000;
const FALLBACK_TTL = 10 * 60 * 1000;
let n = 0;

declare global {
  // eslint-disable-next-line no-var
  var metricsMemoryCache:
    Map<string, { value: unknown; expiresAt: number }> | undefined;
}

function cacheMiss() {
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  const chain = {
    eq: () => chain,
    gte: () => chain,
    order: () => chain,
    limit: () => ({ maybeSingle }),
  };
  // The route also reads the saved time zone from `users`; none is saved here.
  mocks.supabaseFrom.mockImplementation((table: string) =>
    table === "users"
      ? supabaseQueryStub({ data: null, error: null })
      : { select: () => chain, upsert }
  );
  return upsert;
}

function ttlOf(upsert: ReturnType<typeof vi.fn>): number {
  const row = upsert.mock.calls[0][0] as {
    generated_at: string;
    expires_at: string;
  };
  return Date.parse(row.expires_at) - Date.parse(row.generated_at);
}

async function run(type = "weekly_summary", accountId?: string) {
  const { GET } = await import("@/app/api/ai-insights/route");
  const params = new URLSearchParams({ type });
  if (accountId !== undefined) params.set("accountId", accountId);
  return GET(
    new Request(`http://localhost/api/ai-insights?${params.toString()}`)
  );
}

describe("GET /api/ai-insights — caching when the AI summary fails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.metricsMemoryCache?.clear();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "a",
    });
    n += 1;
    mocks.resolveAppUser.mockResolvedValue({ id: `fallback-cache-user-${n}` });
    mocks.metrics.mockResolvedValue([
      { data: {} },
      { open: 0, merged: 0 },
      { current: 0, longest: 0, totalActiveDays: 0 },
      { repos: [] },
    ]);
    vi.stubEnv("GROQ_API_KEY", "test-key");
    mocks.quota.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("caches a successful AI summary for 24 hours", async () => {
    const upsert = cacheMiss();
    mocks.groq.mockResolvedValue(
      Response.json({ choices: [{ message: { content: "Nice week." } }] })
    );
    const body = await (await run()).json();
    expect(body.data.aiSummary).toBe("Nice week.");
    expect(ttlOf(upsert)).toBe(DAY);
  });

  it("caches only briefly when Groq returns an error", async () => {
    const upsert = cacheMiss();
    mocks.groq.mockResolvedValue(new Response("rate limited", { status: 429 }));
    const body = await (await run()).json();
    expect(body.data.aiSummary).toBeNull();
    expect(ttlOf(upsert)).toBeLessThanOrEqual(15 * 60 * 1000);
  });

  it("caches only briefly when the Groq call throws (e.g. timeout)", async () => {
    const upsert = cacheMiss();
    mocks.groq.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    await run();
    expect(ttlOf(upsert)).toBeLessThanOrEqual(15 * 60 * 1000);
  });

  it("treats a blank AI response as a failure", async () => {
    const upsert = cacheMiss();
    mocks.groq.mockResolvedValue(
      Response.json({ choices: [{ message: { content: "   " } }] })
    );
    const body = await (await run()).json();
    expect(body.data.aiSummary).toBeNull();
    expect(ttlOf(upsert)).toBeLessThanOrEqual(15 * 60 * 1000);
  });

  it("keeps the 24 hour cache when AI is not configured", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    const upsert = cacheMiss();
    await run();
    expect(mocks.groq).not.toHaveBeenCalled();
    expect(ttlOf(upsert)).toBe(DAY);
  });

  it("keeps the 24 hour cache for non-summary insight types", async () => {
    const upsert = cacheMiss();
    await run("pattern");
    expect(mocks.groq).not.toHaveBeenCalled();
    expect(ttlOf(upsert)).toBe(DAY);
  });

  it("degrades gracefully to rule-based insights and brief cache when AI quota blocks", async () => {
    const upsert = cacheMiss();
    mocks.quota.mockResolvedValue(
      Response.json({ error: "AI usage limit reached" }, { status: 429 })
    );
    const res = await run();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.aiSummary).toBeNull();
    expect(Array.isArray(body.data.insights)).toBe(true);
    expect(mocks.groq).not.toHaveBeenCalled();
    expect(ttlOf(upsert)).toBeLessThanOrEqual(15 * 60 * 1000);
  });

  it("caches a truncated AI summary for 10 minutes in Supabase ai_insights", async () => {
    const upsert = cacheMiss();
    mocks.groq.mockResolvedValue(
      Response.json({
        choices: [
          {
            message: { content: "Good progress this week. Keep pushing" },
            finish_reason: "length",
          },
        ],
      })
    );
    const body = await (await run()).json();
    expect(body.data.aiSummary).toBe("Good progress this week.");
    expect(ttlOf(upsert)).toBe(FALLBACK_TTL);
  });

  it("applies 24 hours for complete summaries and 10 minutes for truncated summaries in scoped metrics-cache", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T00:00:00.000Z"));
    cacheMiss();

    mocks.groq.mockResolvedValueOnce(
      Response.json({
        choices: [
          {
            message: { content: "Nice complete week." },
            finish_reason: "stop",
          },
        ],
      })
    );
    const completeBody = await (await run("weekly_summary", "combined")).json();
    expect(completeBody.data.aiSummary).toBe("Nice complete week.");
    const completeEntries = Array.from(
      globalThis.metricsMemoryCache?.entries() ?? []
    ).filter(([key]) => key.includes(":insights:"));
    expect(completeEntries).toHaveLength(1);
    expect(completeEntries[0][1].expiresAt - Date.now()).toBe(DAY);

    globalThis.metricsMemoryCache?.clear();
    n += 1;
    mocks.resolveAppUser.mockResolvedValue({ id: `fallback-cache-user-${n}` });
    mocks.groq.mockResolvedValueOnce(
      Response.json({
        choices: [
          {
            message: { content: "Good progress this week. Keep pushing" },
            finish_reason: "length",
          },
        ],
      })
    );
    const truncatedBody = await (
      await run("weekly_summary", "combined")
    ).json();
    expect(truncatedBody.data.aiSummary).toBe("Good progress this week.");
    const truncatedEntries = Array.from(
      globalThis.metricsMemoryCache?.entries() ?? []
    ).filter(([key]) => key.includes(":insights:"));
    expect(truncatedEntries).toHaveLength(1);
    expect(truncatedEntries[0][1].expiresAt - Date.now()).toBe(FALLBACK_TTL);
  });
});
