import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  metrics: vi.fn(),
  groq: vi.fn(),
  quota: vi.fn(),
  refund: vi.fn(),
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
  refundAiQuota: mocks.refund,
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

function setupEmptyCache() {
  // Keep the last write so repeated requests exercise the route's expiry filter.
  type Row = { content: unknown; generated_at: string; expires_at: string };
  let row: Row | null = null;
  const upsert = vi.fn(async (value: Row) => {
    row = value;
    return { error: null };
  });
  // The route also reads the saved time zone from `users`; none is saved here.
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "users")
      return supabaseQueryStub({ data: null, error: null });
    const query = supabaseQueryStub({ data: row, error: null });
    query.upsert = upsert;
    query.gte = (column: string, cutoff: string) => {
      expect(column).toBe("expires_at");
      const data = row && row.expires_at >= cutoff ? row : null;
      return supabaseQueryStub({ data, error: null });
    };
    return query;
  });
  return upsert;
}

function ttlOf(upsert: ReturnType<typeof setupEmptyCache>): number {
  const row = upsert.mock.calls[0][0];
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
    mocks.groq.mockReset();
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
    const upsert = setupEmptyCache();
    mocks.groq.mockResolvedValue(
      Response.json({ choices: [{ message: { content: "Nice week." } }] })
    );
    const body = await (await run()).json();
    expect(body.data.aiSummary).toBe("Nice week.");
    expect(ttlOf(upsert)).toBe(DAY);
  });

  for (const accountId of [undefined, "combined"]) {
    const reply = (content: string) =>
      Response.json({ choices: [{ message: { content } }] });
    it.each([
      ["HTTP 503", () => new Response(null, { status: 503 })],
      ["HTTP 429", () => new Response(null, { status: 429 })],
      [
        "a timeout",
        () => Promise.reject(new DOMException("timed out", "TimeoutError")),
      ],
      ["an empty reply", () => reply("")],
      ["whitespace", () => reply(" \t\n ")],
      ["missing choices", () => Response.json({ choices: [] })],
    ] as const)(
      `retries after 10 minutes for ${accountId ?? "primary"} when Groq returns %s`,
      async (_, failure) => {
        vi.useFakeTimers({ toFake: ["Date"] });
        setupEmptyCache();
        mocks.groq
          .mockImplementationOnce(failure)
          .mockResolvedValueOnce(reply("  Nice week.\n"));
        const read = async () =>
          (await run("weekly_summary", accountId)).json();

        expect(await read()).toMatchObject({
          cached: false,
          data: { aiSummary: null },
        });
        expect(mocks.refund).toHaveBeenCalledWith("1");

        const expiresAt = Date.now() + FALLBACK_TTL;
        vi.setSystemTime(expiresAt - 1);
        expect(await read()).toMatchObject({
          cached: true,
          data: { aiSummary: null },
        });
        expect(mocks.groq).toHaveBeenCalledTimes(1);
        expect(mocks.quota).toHaveBeenCalledTimes(1);

        vi.setSystemTime(expiresAt + 1);
        expect(await read()).toMatchObject({
          cached: false,
          data: { aiSummary: "Nice week." },
        });

        vi.advanceTimersByTime(DAY - 1);
        expect(await read()).toMatchObject({
          cached: true,
          data: { aiSummary: "Nice week." },
        });
        expect(mocks.groq).toHaveBeenCalledTimes(2);
        expect(mocks.quota).toHaveBeenCalledTimes(2);
        expect(mocks.refund).toHaveBeenCalledTimes(1);
      }
    );
  }

  it("keeps the 24 hour cache when AI is not configured", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    const upsert = setupEmptyCache();
    await run();
    expect(mocks.groq).not.toHaveBeenCalled();
    expect(ttlOf(upsert)).toBe(DAY);
  });

  it("keeps the 24 hour cache for non-summary insight types", async () => {
    const upsert = setupEmptyCache();
    await run("pattern");
    expect(mocks.groq).not.toHaveBeenCalled();
    expect(ttlOf(upsert)).toBe(DAY);
  });

  it("degrades gracefully to rule-based insights and brief cache when AI quota blocks", async () => {
    const upsert = setupEmptyCache();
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
    const upsert = setupEmptyCache();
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
    setupEmptyCache();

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
