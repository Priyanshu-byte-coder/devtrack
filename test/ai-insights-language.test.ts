import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

// GET /api/ai-insights writes the AI Mentor summary in the UI language and
// does not serve a cached summary that was written in another language.

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  metrics: vi.fn(),
  groq: vi.fn(),
}));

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
  checkAiQuota: vi.fn().mockResolvedValue(null),
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));

let userCounter = 0;

function request(type: string, headers: Record<string, string> = {}) {
  return new Request(`http://localhost/api/ai-insights?type=${type}`, {
    headers: { cookie: "next-auth.session-token=tok", ...headers },
  });
}

function hindiRequest(type = "weekly_summary") {
  return request(type, {
    cookie: "next-auth.session-token=tok; devtrack-locale=hi",
  });
}

function stubCache(content: object | null) {
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const maybeSingle = vi
    .fn()
    .mockResolvedValue({ data: content ? { content } : null, error: null });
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
  return { upsert };
}

function groqReplies(text: string) {
  mocks.groq.mockResolvedValue(
    Response.json({ choices: [{ message: { content: text } }] })
  );
}

function sentPrompt(): string {
  return mocks.groq.mock.calls[0][0].messages[0].content;
}

function sentDataRaw(): string {
  return mocks.groq.mock.calls[0][0].messages[1].content;
}

function sentData(): Record<string, unknown> {
  const match = sentDataRaw().match(/<user_data>\n([\s\S]*)\n<\/user_data>/);
  return JSON.parse(match![1]);
}

describe("GET /api/ai-insights — reply language", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "gsk-test");
    userCounter += 1;
    // A fresh user per test keeps the in-memory rate limiter from spilling over.
    mocks.resolveAppUser.mockResolvedValue({ id: `user-lang-${userCounter}` });
    mocks.getServerSession.mockResolvedValue({
      githubId: "42",
      githubLogin: "alice",
    });
    mocks.metrics.mockResolvedValue([
      { data: { "2026-12-01": 3 }, total: 3 },
      { open: 1, merged: 2, avgReviewHours: 30 },
      { current: 2, longest: 5, totalActiveDays: 9 },
      { repos: [{ name: "devtrack", commits: 3 }] },
    ]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("asks Groq for a Hindi summary with a larger token budget and stores the locale", async () => {
    const { upsert } = stubCache(null);
    groqReplies("इस हफ़्ते आपने 3 कमिट किए।");
    const { GET } = await import("@/app/api/ai-insights/route");

    const res = await GET(hindiRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.aiSummary).toBe("इस हफ़्ते आपने 3 कमिट किए।");
    expect(body.data.locale).toBe("hi");
    expect(sentPrompt()).toContain("Write your entire reply in Hindi (हिन्दी)");
    expect(mocks.groq.mock.calls[0][0].max_tokens).toBeGreaterThan(300);
    expect(upsert.mock.calls[0][0].content.locale).toBe("hi");
  });

  it("gives the model the 90-day active-day count beside the 90-day commits", async () => {
    stubCache(null);
    groqReplies("Nice week.");
    mocks.metrics.mockResolvedValue([
      { data: { "2026-12-01": 3 }, total: 3 },
      { open: 1, merged: 2, avgReviewHours: 30 },
      { current: 2, longest: 5, totalActiveDays: 150, activeDays90d: 40 },
      { repos: [{ name: "devtrack", commits: 3 }] },
    ]);
    const { GET } = await import("@/app/api/ai-insights/route");

    await GET(request("weekly_summary"));

    expect(sentData().activeCodingDays90d).toBe(40);
    expect(sentDataRaw()).not.toContain("150");
  });

  it("keeps the English prompt and budget for English users", async () => {
    stubCache(null);
    groqReplies("Nice week.");
    const { GET } = await import("@/app/api/ai-insights/route");

    const res = await GET(request("weekly_summary"));

    expect((await res.json()).data.locale).toBe("en");
    expect(sentPrompt()).not.toContain("Write your entire reply in");
    expect(mocks.groq.mock.calls[0][0].max_tokens).toBe(300);
  });

  it("regenerates instead of serving a summary cached in another language", async () => {
    stubCache({ aiSummary: "Nice week.", locale: "en", insights: [] });
    groqReplies("बढ़िया हफ़्ता।");
    const { GET } = await import("@/app/api/ai-insights/route");

    const body = await (await GET(hindiRequest())).json();

    expect(body.cached).toBe(false);
    expect(body.data.aiSummary).toBe("बढ़िया हफ़्ता।");
    expect(mocks.groq).toHaveBeenCalledTimes(1);
  });

  it("treats cached rows from before this change as English", async () => {
    const legacy = { aiSummary: "Nice week.", insights: [] };

    stubCache(legacy);
    const { GET } = await import("@/app/api/ai-insights/route");
    const english = await (await GET(request("weekly_summary"))).json();
    expect(english).toEqual({ data: legacy, cached: true });

    stubCache(legacy);
    groqReplies("बढ़िया हफ़्ता।");
    const hindi = await (await GET(hindiRequest())).json();
    expect(hindi.cached).toBe(false);
  });

  it("serves a cached summary in the same language without calling Groq", async () => {
    const cached = { aiSummary: "बढ़िया हफ़्ता।", locale: "hi", insights: [] };
    stubCache(cached);
    const { GET } = await import("@/app/api/ai-insights/route");

    const body = await (await GET(hindiRequest())).json();

    expect(body).toEqual({ data: cached, cached: true });
    expect(mocks.groq).not.toHaveBeenCalled();
  });

  it("serves cached pattern insights whatever the language, since they have no AI text", async () => {
    const cached = { aiSummary: null, locale: "en", insights: [] };
    stubCache(cached);
    const { GET } = await import("@/app/api/ai-insights/route");

    const body = await (await GET(hindiRequest("pattern"))).json();

    expect(body).toEqual({ data: cached, cached: true });
    expect(mocks.metrics).not.toHaveBeenCalled();
  });
});
