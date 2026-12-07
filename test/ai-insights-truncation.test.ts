import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  upsert: vi.fn(),
  groqChatCompletion: vi.fn(),
  metrics: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groqChatCompletion }));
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

let counter = 0;
const request = () =>
  new Request("http://localhost/api/ai-insights?type=weekly_summary", {
    headers: { cookie: "next-auth.session-token=tok" },
  });
const groqReply = (content: string, finish_reason: string) =>
  Response.json({ choices: [{ message: { content }, finish_reason }] });

async function summaryFor(content: string, finish_reason: string) {
  mocks.groqChatCompletion.mockResolvedValue(groqReply(content, finish_reason));
  const { GET } = await import("@/app/api/ai-insights/route");
  const body = await (await GET(request())).json();
  return body.data.aiSummary;
}

describe("GET /api/ai-insights — Groq summary cut off at max_tokens", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GROQ_API_KEY = "test-key";
    counter += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "alice",
    });
    // Unique user per test so the in-memory rate limiter never interferes.
    mocks.resolveAppUser.mockResolvedValue({ id: `trunc-user-${counter}` });
    mocks.metrics.mockResolvedValue([
      { data: {}, total: 0 },
      { open: 0, merged: 0 },
      { current: 0, longest: 0, totalActiveDays: 0 },
      { repos: [] },
    ]);
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const chain: Record<string, unknown> = { maybeSingle };
    for (const m of ["eq", "gte", "order", "limit"]) {
      chain[m] = vi.fn().mockReturnValue(chain);
    }
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.supabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnValue(chain),
      upsert: mocks.upsert,
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.GROQ_API_KEY;
  });

  it("keeps a complete summary as it is", async () => {
    expect(await summaryFor("You shipped a lot. Keep going!", "stop")).toBe(
      "You shipped a lot. Keep going!"
    );
  });

  it("drops the unfinished sentence instead of showing and caching it", async () => {
    const summary = await summaryFor(
      "Great work keeping a 6-day streak. Your trend is up, and the quick 1.6",
      "length"
    );
    expect(summary).toBe("Great work keeping a 6-day streak.");
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          aiSummary: "Great work keeping a 6-day streak.",
        }),
      }),
      expect.any(Object)
    );
  });

  it("returns no AI summary when nothing complete is left", async () => {
    expect(await summaryFor("", "length")).toBeNull();
    expect(
      await summaryFor("Your trend is up and the quick 1.6", "length")
    ).toBeNull();
  });

  it("drops content_filter replies so filtered partial text is never cached or returned", async () => {
    expect(
      await summaryFor("Filtered partial text.", "content_filter")
    ).toBeNull();
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          aiSummary: null,
        }),
      }),
      expect.any(Object)
    );
  });
});
