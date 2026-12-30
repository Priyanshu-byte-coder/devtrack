import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// GET /api/personality writes the AI report in the UI language and does not
// serve a cached report that was written in another language.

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
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));

let userCounter = 0;

function request(headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/personality", {
    headers: { cookie: "next-auth.session-token=tok", ...headers },
  });
}

function localeRequest(locale: string) {
  return request({
    cookie: `next-auth.session-token=tok; devtrack-locale=${locale}`,
  });
}

function hindiRequest() {
  return localeRequest("hi");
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
  // The route also reads the saved time zone from `users`; no saved zone here.
  const users = {
    select: () => ({
      eq: () => ({
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      }),
    }),
  };
  mocks.supabaseFrom.mockImplementation((table: string) =>
    table === "users" ? users : { select: () => chain, upsert }
  );
  return { upsert };
}

function groqReplies(report: object) {
  mocks.groq.mockResolvedValue(
    Response.json({
      choices: [{ message: { content: JSON.stringify(report) } }],
    })
  );
}

function sentPrompt(): string {
  return mocks.groq.mock.calls[0][0].messages[0].content;
}

const ENGLISH_REPORT = {
  archetype: "The Night Architect",
  tagline: "You build while others sleep.",
  description: "You ship consistently after dark.",
  strengths: ["Deep focus", "Steady output"],
  funFact: "Most of your commits land at night.",
};

const HINDI_REPORT = {
  archetype: "रात के शिल्पकार",
  tagline: "जब दुनिया सोती है, आप कोड लिखते हैं।",
  description: "आप रात में लगातार शानदार काम करते हैं।",
  strengths: ["गहरा फोकस", "निरंतर प्रगति"],
  funFact: "आपके ज़्यादातर कमिट रात में होते हैं।",
};

const SPANISH_REPORT = {
  archetype: "El Arquitecto Nocturno",
  tagline: "Construyes mientras otros duermen.",
  description: "Envías código de forma constante por la noche.",
  strengths: ["Concentración profunda", "Ritmo constante"],
  funFact: "La mayoría de tus commits ocurren de noche.",
};

const PORTUGUESE_REPORT = {
  archetype: "O Arquiteto Noturno",
  tagline: "Você constrói enquanto outros dormem.",
  description: "Você entrega código com consistência à noite.",
  strengths: ["Foco profundo", "Ritmo constante"],
  funFact: "A maioria dos seus commits acontece à noite.",
};

describe("GET /api/personality — reply language", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "gsk-test");
    userCounter += 1;
    // A fresh user per test keeps the in-memory rate limiter from spilling over.
    mocks.resolveAppUser.mockResolvedValue({
      id: `personality-lang-${userCounter}`,
    });
    mocks.getServerSession.mockResolvedValue({
      githubId: "42",
      githubLogin: "alice",
    });
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-12-01": 3, "2026-12-02": 4, "2026-12-03": 3 },
        total: 10,
        timeBlocks: { morning: 0, afternoon: 0, evening: 1, night: 2 },
      },
      { open: 1, merged: 2, avgReviewHours: 30 },
      { current: 2, longest: 5, totalActiveDays: 9 },
      { repos: [{ name: "devtrack", commits: 3 }] },
    ]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("asks Groq for a Hindi report with a scaled token budget and stores the locale", async () => {
    const { upsert } = stubCache(null);
    groqReplies(HINDI_REPORT);
    const { GET } = await import("@/app/api/personality/route");

    const res = await GET(hindiRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.archetype).toBe(HINDI_REPORT.archetype);
    expect(body.data.locale).toBe("hi");
    expect(sentPrompt()).toContain("Write your entire reply in Hindi (हिन्दी)");
    expect(sentPrompt()).toContain("Keep the JSON keys in English.");
    expect(mocks.groq.mock.calls[0][0].max_tokens).toBeGreaterThan(400);
    expect(upsert.mock.calls[0][0].content.locale).toBe("hi");
  });

  it("asks Groq for a Spanish report with a 1.5x token budget and stores the locale", async () => {
    const { upsert } = stubCache(null);
    groqReplies(SPANISH_REPORT);
    const { GET } = await import("@/app/api/personality/route");

    const res = await GET(localeRequest("es"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.archetype).toBe(SPANISH_REPORT.archetype);
    expect(body.data.locale).toBe("es");
    expect(sentPrompt()).toContain(
      "Write your entire reply in Spanish (Español)"
    );
    expect(sentPrompt()).toContain("Keep the JSON keys in English.");
    expect(mocks.groq.mock.calls[0][0].max_tokens).toBe(600);
    expect(upsert.mock.calls[0][0].content.locale).toBe("es");
  });

  it("asks Groq for a Portuguese (Brazil) report with a 1.5x token budget and stores the locale", async () => {
    const { upsert } = stubCache(null);
    groqReplies(PORTUGUESE_REPORT);
    const { GET } = await import("@/app/api/personality/route");

    const res = await GET(localeRequest("pt-BR"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.archetype).toBe(PORTUGUESE_REPORT.archetype);
    expect(body.data.locale).toBe("pt-BR");
    expect(sentPrompt()).toContain(
      "Write your entire reply in Portuguese (Brazil) (Português (Brasil))"
    );
    expect(sentPrompt()).toContain("Keep the JSON keys in English.");
    expect(mocks.groq.mock.calls[0][0].max_tokens).toBe(600);
    expect(upsert.mock.calls[0][0].content.locale).toBe("pt-BR");
  });

  it("resolves Spanish from Accept-Language when no locale cookie is set", async () => {
    stubCache(null);
    groqReplies(SPANISH_REPORT);
    const { GET } = await import("@/app/api/personality/route");

    const res = await GET(
      request({ "accept-language": "es-ES,es;q=0.9,en;q=0.8" })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.locale).toBe("es");
    expect(sentPrompt()).toContain(
      "Write your entire reply in Spanish (Español)"
    );
    expect(mocks.groq.mock.calls[0][0].max_tokens).toBe(600);
  });

  it("keeps the English prompt and budget for English users", async () => {
    stubCache(null);
    groqReplies(ENGLISH_REPORT);
    const { GET } = await import("@/app/api/personality/route");

    const res = await GET(request());
    const body = await res.json();

    expect(body.data.locale).toBe("en");
    expect(sentPrompt()).not.toContain("Write your entire reply in");
    expect(mocks.groq.mock.calls[0][0].max_tokens).toBe(400);
  });

  it("regenerates instead of serving a report cached in another language", async () => {
    stubCache({ ...ENGLISH_REPORT, locale: "en", source: "ai" });
    groqReplies(HINDI_REPORT);
    const { GET } = await import("@/app/api/personality/route");

    const body = await (await GET(hindiRequest())).json();

    expect(body.cached).toBe(false);
    expect(body.data.archetype).toBe(HINDI_REPORT.archetype);
    expect(mocks.groq).toHaveBeenCalledTimes(1);
  });

  it("treats legacy cached rows without a locale field as English", async () => {
    const legacy = { ...ENGLISH_REPORT, source: "ai" };

    stubCache(legacy);
    const { GET } = await import("@/app/api/personality/route");
    const english = await (await GET(request())).json();
    expect(english).toEqual({ data: legacy, cached: true });

    stubCache(legacy);
    groqReplies(HINDI_REPORT);
    const hindi = await (await GET(hindiRequest())).json();
    expect(hindi.cached).toBe(false);
  });

  it("serves a cached report in the same language without calling Groq", async () => {
    const cached = { ...HINDI_REPORT, locale: "hi", source: "ai" };
    stubCache(cached);
    const { GET } = await import("@/app/api/personality/route");

    const body = await (await GET(hindiRequest())).json();

    expect(body).toEqual({ data: cached, cached: true });
    expect(mocks.groq).not.toHaveBeenCalled();
  });

  it("writes the fallback report in Hindi when Groq is not configured", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    stubCache(null);
    const { GET } = await import("@/app/api/personality/route");

    const body = await (await GET(hindiRequest())).json();

    expect(body.data.source).toBe("fallback");
    expect(body.data.locale).toBe("hi");
    expect(body.data.description).toMatch(/[\u0900-\u097F]/);
    expect(body.data.description).not.toContain("follow-through");
    expect(mocks.groq).not.toHaveBeenCalled();
  });

  it("writes the fallback report in Spanish and Portuguese when Groq is not configured", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    stubCache(null);
    const { GET } = await import("@/app/api/personality/route");

    const esBody = await (await GET(localeRequest("es"))).json();
    expect(esBody.data.source).toBe("fallback");
    expect(esBody.data.locale).toBe("es");
    expect(esBody.data.description).not.toContain("commit rhythm");

    stubCache(null);
    const ptBody = await (await GET(localeRequest("pt-BR"))).json();
    expect(ptBody.data.source).toBe("fallback");
    expect(ptBody.data.locale).toBe("pt-BR");
    expect(ptBody.data.description).not.toContain("commit rhythm");
    expect(mocks.groq).not.toHaveBeenCalled();
  });

  it("keeps the fallback report in English for English users", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    stubCache(null);
    const { GET } = await import("@/app/api/personality/route");

    const body = await (await GET(request())).json();

    expect(body.data.source).toBe("fallback");
    expect(body.data.locale).toBe("en");
    expect(body.data.description).toContain("commit rhythm");
  });
});
