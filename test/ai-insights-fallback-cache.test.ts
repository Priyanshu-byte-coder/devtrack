import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  metrics: vi.fn(),
  groq: vi.fn(),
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
  weeklyProductivityPrompt: () => "prompt",
}));
vi.mock("@/lib/ai-quota", () => ({ checkAiQuota: async () => null }));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));

const DAY = 24 * 60 * 60 * 1000;
let n = 0;

function cacheMiss() {
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  const chain = {
    eq: () => chain,
    gte: () => chain,
    order: () => chain,
    limit: () => ({ maybeSingle }),
  };
  mocks.supabaseFrom.mockReturnValue({ select: () => chain, upsert });
  return upsert;
}

function ttlOf(upsert: ReturnType<typeof vi.fn>): number {
  const row = upsert.mock.calls[0][0] as {
    generated_at: string;
    expires_at: string;
  };
  return Date.parse(row.expires_at) - Date.parse(row.generated_at);
}

async function run(type = "weekly_summary") {
  const { GET } = await import("@/app/api/ai-insights/route");
  return GET(new Request(`http://localhost/api/ai-insights?type=${type}`));
}

describe("GET /api/ai-insights — caching when the AI summary fails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("caches a successful AI summary for 24 hours", async () => {
    const upsert = cacheMiss();
    const validSummary =
      "You had 0 commits over the last 90 days. Try making one small commit today to get your streak started.";
    mocks.groq.mockResolvedValue(
      Response.json({ choices: [{ message: { content: validSummary } }] })
    );
    const body = await (await run()).json();
    expect(body.data.aiSummary).toBe(validSummary);
    expect(ttlOf(upsert)).toBe(DAY);
  });

  it("caches only briefly when the validator rejects an ungrounded AI summary", async () => {
    const upsert = cacheMiss();
    mocks.groq.mockResolvedValue(
      Response.json({
        choices: [
          {
            message: {
              content:
                "You made 999 commits over the last 90 days. Keep up the great momentum!",
            },
          },
        ],
      })
    );
    const body = await (await run()).json();
    expect(body.data.aiSummary).toBeNull();
    expect(ttlOf(upsert)).toBeLessThanOrEqual(15 * 60 * 1000);
    expect(console.warn).toHaveBeenCalled();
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
});
