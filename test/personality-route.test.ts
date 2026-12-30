import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

const mocks = vi.hoisted(() => {
  class InsightMetricsUnavailableError extends Error {
    constructor(public readonly response: Response) {
      super("Insight metrics unavailable");
    }
  }
  return {
    getServerSession: vi.fn(),
    resolveAppUser: vi.fn(),
    upsert: vi.fn(),
    maybeSingle: vi.fn(),
    supabaseFrom: vi.fn(),
    metrics: vi.fn(),
    checkAiQuota: vi.fn(),
    getUpstashConfig: vi.fn(),
    upstashRateLimitFixedWindow: vi.fn(),
    upstashRateLimitRefund: vi.fn(),
    fetch: vi.fn(),
    InsightMetricsUnavailableError,
  };
});

// The AI routes record usage through Sentry. Loading the real SDK is slow enough
// to time out the first test that imports one on a busy machine.
vi.mock("@sentry/nextjs", () => ({ logger: { info: vi.fn() } }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.checkAiQuota,
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: mocks.InsightMetricsUnavailableError,
}));
vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mocks.getUpstashConfig,
  upstashRateLimitFixedWindow: mocks.upstashRateLimitFixedWindow,
  upstashRateLimitRefund: mocks.upstashRateLimitRefund,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: (...args: unknown[]) => mocks.supabaseFrom(...args),
  },
}));

vi.stubGlobal("fetch", mocks.fetch);

let counter = 0;
const request = (query = "") =>
  new Request(`http://localhost/api/personality${query}`, {
    headers: { cookie: "next-auth.session-token=tok" },
  });

const completeMetrics = [
  {
    data: { "2026-01-01": 3, "2026-01-02": 2 },
    total: 5,
    timeBlocks: { morning: 1, afternoon: 1, evening: 1, night: 2 },
  },
  { open: 1, merged: 4, avgReviewHours: 48 },
  { current: 2, longest: 5, totalActiveDays: 2 },
  { repos: [{ name: "devtrack", commits: 5 }] },
];

describe("GET /api/personality — metric loading", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetch.mockReset();
    delete process.env.GROQ_API_KEY;
    counter += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "alice",
    });
    // Unique user per test so the in-memory rate limiter never interferes.
    mocks.resolveAppUser.mockResolvedValue({ id: `user-${counter}` });
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.getUpstashConfig.mockReturnValue(null);
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    const chain: Record<string, unknown> = {};
    for (const m of ["eq", "gte", "order", "limit"]) {
      chain[m] = vi.fn().mockReturnValue(chain);
    }
    chain.maybeSingle = mocks.maybeSingle;
    mocks.supabaseFrom.mockImplementation(() => ({
      select: vi.fn().mockReturnValue(chain),
      upsert: mocks.upsert,
    }));
  });

  it("loads metrics in-process and never fetches its own API routes", async () => {
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-01-01": 3, "2026-01-02": 2, "2026-01-03": 5 },
        total: 10,
        timeBlocks: { morning: 1, afternoon: 1, evening: 1, night: 2 },
      },
      { open: 1, merged: 4, avgReviewHours: 48 },
      { current: 2, longest: 5, totalActiveDays: 2 },
      { repos: [{ name: "devtrack", commits: 5 }] },
    ]);
    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(mocks.metrics).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  it("does not call someone a thorough reviewer because their own PRs merge slowly", async () => {
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-01-01": 3, "2026-01-02": 4, "2026-01-03": 3 },
        timeBlocks: { morning: 1, afternoon: 1, evening: 1, night: 0 },
      },
      // PRs take 3 days to merge, and the user reviewed nothing.
      {
        open: 0,
        merged: 4,
        avgReviewHours: 72,
        summary: { reviews: { prsReviewed: 0, changesRequested: 0 } },
      },
      { current: 1, longest: 3, totalActiveDays: 30 },
      { repos: [{ name: "devtrack", commits: 3 }] },
    ]);
    const { GET } = await import("@/app/api/personality/route");
    const body = await (await GET(request())).json();

    expect(body.data.perfectionismScore).toBe(3);
    expect(body.data.strengths).not.toContain("Careful, thorough reviewer");
  });

  it("scores the reviews the user gave from the PR metrics", async () => {
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-01-01": 3, "2026-01-02": 4, "2026-01-03": 3 },
        timeBlocks: { morning: 1, afternoon: 1, evening: 1, night: 0 },
      },
      {
        open: 0,
        merged: 1,
        avgReviewHours: 2,
        summary: { reviews: { prsReviewed: 12, changesRequested: 6 } },
      },
      { current: 1, longest: 3, totalActiveDays: 146 },
      { repos: [{ name: "devtrack", commits: 3 }] },
    ]);
    const { GET } = await import("@/app/api/personality/route");
    const body = await (await GET(request())).json();

    expect(body.data.perfectionismScore).toBe(66);
    expect(body.data.strengths).toContain("Careful, thorough reviewer");
  });

  it("returns 503 and caches nothing when metrics are unavailable", async () => {
    mocks.metrics.mockRejectedValue(
      new mocks.InsightMetricsUnavailableError(
        Response.json({ error: "down" }, { status: 502 })
      )
    );
    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());

    expect(res.status).toBe(503);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("passes through 429 with Retry-After from the metric handlers", async () => {
    mocks.metrics.mockRejectedValue(
      new mocks.InsightMetricsUnavailableError(
        Response.json(
          { error: "quota" },
          { status: 429, headers: { "Retry-After": "90" } }
        )
      )
    );
    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("90");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("buckets commit hours in the browser's time zone", async () => {
    mocks.metrics.mockResolvedValue(completeMetrics);
    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request("?timezone=Asia%2FKolkata"));

    expect(res.status).toBe(200);
    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "Asia/Kolkata",
    });
  });

  it("prefers the time zone saved in settings over the browser's", async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({
        data: { timezone: "America/New_York" },
        error: null,
      }) // users.timezone lookup
      .mockResolvedValueOnce({ data: null, error: null }); // report cache miss
    mocks.metrics.mockResolvedValue(completeMetrics);
    const { GET } = await import("@/app/api/personality/route");
    await GET(request("?timezone=Asia%2FKolkata"));

    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "America/New_York",
    });
  });

  it("falls back to UTC when no time zone is known", async () => {
    mocks.metrics.mockResolvedValue(completeMetrics);
    const { GET } = await import("@/app/api/personality/route");
    await GET(request());

    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "UTC",
    });
  });

  it("rejects an invalid time zone before loading metrics", async () => {
    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request("?timezone=Mars%2FOlympus"));

    expect(res.status).toBe(400);
    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("returns the template report when the Groq call throws a non-abort error", async () => {
    process.env.GROQ_API_KEY = "test-key";
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-01-01": 3, "2026-01-02": 4, "2026-01-03": 3 },
        timeBlocks: { morning: 1, afternoon: 1, evening: 1, night: 0 },
      },
      { open: 0, merged: 2, avgReviewHours: 24 },
      { current: 1, longest: 3, totalActiveDays: 1 },
      { repos: [{ name: "devtrack", commits: 3 }] },
    ]);
    // Every candidate model rejects at fetch, so groqChatCompletion rejects with it.
    mocks.fetch.mockRejectedValue(new Error("socket hang up"));
    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());
    const body = await res.json();

    expect(mocks.fetch).toHaveBeenCalled();
    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");
    consoleError.mockRestore();
  });
});

describe("GET /api/personality — AI report", () => {
  const aiReport = {
    archetype: "The Midnight Architect",
    tagline: "Ships while the world sleeps.",
    description: "You do your best work after dark.",
    strengths: ["Deep focus", "Fast reviews"],
    funFact: "Your busiest hour is 1am.",
  };
  const groqReply = (content: string) =>
    Response.json({ choices: [{ message: { content } }] });

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GROQ_API_KEY = "test-key";
    counter += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: `user-${counter}` });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-01-01": 3, "2026-01-02": 4, "2026-01-03": 3 },
        timeBlocks: { night: 3 },
      },
      { open: 0, merged: 2, avgReviewHours: 24 },
      { current: 1, longest: 4, totalActiveDays: 1 },
      { repos: [{ name: "devtrack", commits: 3 }] },
    ]);
  });

  it("uses the complete AI report after a JSON stats summary", async () => {
    mocks.fetch.mockResolvedValue(
      groqReply('Stats: {"commits":42}\nReport: ' + JSON.stringify(aiReport))
    );
    const { GET } = await import("@/app/api/personality/route");
    const body = await (await GET(request())).json();

    expect(body.data.source).toBe("ai");
    expect(body.data.archetype).toBe(aiReport.archetype);
  });

  it("keeps the AI report when the model adds text around the JSON", async () => {
    mocks.fetch.mockResolvedValue(
      groqReply(
        "Sure! Here's the report:\n" +
          JSON.stringify(aiReport) +
          "\nHope you like it {:"
      )
    );
    const { GET } = await import("@/app/api/personality/route");
    const body = await (await GET(request())).json();

    expect(body.data.source).toBe("ai");
    expect(body.data.archetype).toBe(aiReport.archetype);
    expect(body.data.workingStyle).toBe("Night Owl");
  });

  it("falls back to the basic report when the reply has no usable report", async () => {
    mocks.fetch.mockResolvedValue(groqReply("I'm not able to help with that."));
    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");
  });
});

describe("GET /api/personality — Groq output cut off at max_tokens", () => {
  const report = {
    archetype: "The Midnight Soloist",
    tagline: "You code when the world sleeps.",
    description: "You thrive after dark.",
    strengths: ["Focus", "Speed", "Grit"],
    funFact: "Your best commit landed at 2am.",
  };
  const groqReply = (content: string, finish_reason: string) =>
    Response.json({ choices: [{ message: { content }, finish_reason }] });

  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.GROQ_API_KEY = "test-key";
    counter += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: `user-${counter}` });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-01-01": 3, "2026-01-02": 4, "2026-01-03": 3 },
        total: 10,
        timeBlocks: { morning: 0, afternoon: 0, evening: 1, night: 2 },
      },
      { open: 0, merged: 2, avgReviewHours: 24 },
      { current: 1, longest: 3, totalActiveDays: 1 },
      { repos: [{ name: "devtrack", commits: 3 }] },
    ]);
  });

  afterEach(() => {
    warn.mockRestore();
    delete process.env.GROQ_API_KEY;
  });

  it("uses the AI report when the model finishes normally", async () => {
    mocks.fetch.mockResolvedValue(groqReply(JSON.stringify(report), "stop"));
    const { GET } = await import("@/app/api/personality/route");
    const body = await (await GET(request())).json();

    expect(body.data.source).toBe("ai");
    expect(body.data.archetype).toBe(report.archetype);
  });

  it("falls back and logs truncation when the JSON was cut off", async () => {
    mocks.fetch.mockResolvedValue(
      groqReply(
        '{"archetype": "The Midnight Soloist", "description": "You thrive',
        "length"
      )
    );
    const { GET } = await import("@/app/api/personality/route");
    const body = await (await GET(request())).json();

    expect(body.data.source).toBe("fallback");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("max_tokens"));
  });

  it("falls back when reasoning used the whole budget and content is empty", async () => {
    mocks.fetch.mockResolvedValue(groqReply("", "length"));
    const { GET } = await import("@/app/api/personality/route");
    const body = await (await GET(request())).json();

    expect(body.data.source).toBe("fallback");
  });
});

describe("GET /api/personality — time zone caching & validation", () => {
  function stubTables({
    savedTimeZone = null,
    cachedContent = null,
  }: {
    savedTimeZone?: string | null;
    cachedContent?: object | null;
  }) {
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

  const cachedBase = {
    workingStyle: "Night Owl",
    commitPattern: "Steady",
    collaborationStyle: "Solo",
    perfectionismScore: 50,
    nightCommitPct: 70,
    morningCommitPct: 10,
    archetype: "The Cached Coder",
    tagline: "Cached tagline",
    description: "Cached description",
    strengths: ["Focus"],
    funFact: "Cached fact",
    source: "ai" as const,
    locale: "en" as const,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GROQ_API_KEY = "test-key";
    counter += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: `user-tz-cache-${counter}` });
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.getUpstashConfig.mockReturnValue(null);
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-01-01": 3, "2026-01-02": 4, "2026-01-03": 3 },
        total: 10,
        timeBlocks: { morning: 1, afternoon: 1, evening: 1, night: 7 },
      },
      { open: 1, merged: 4, avgReviewHours: 48 },
      { current: 2, longest: 5, totalActiveDays: 3 },
      { repos: [{ name: "devtrack", commits: 10 }] },
    ]);
    mocks.fetch.mockResolvedValue(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                archetype: "The Fresh Coder",
                tagline: "Fresh tagline",
                description: "Fresh description",
                strengths: ["Fresh strength"],
                funFact: "Fresh fact",
              }),
            },
          },
        ],
      })
    );
  });

  afterEach(() => {
    delete process.env.GROQ_API_KEY;
  });

  it("returns 400 Invalid timezone even when a warm cache entry exists and skips quota/rate limits", async () => {
    const { upsert } = stubTables({
      cachedContent: { ...cachedBase, timeZone: "UTC" },
    });
    const { GET } = await import("@/app/api/personality/route");

    // Repeating past the 5/hr limit verifies invalid timezone never consumes quota.
    for (let i = 0; i < 6; i++) {
      const res = await GET(request("?timezone=Mars%2FOlympus"));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid timezone" });
    }

    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(mocks.checkAiQuota).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();

    const validRes = await GET(request("?timezone=UTC"));
    expect(validRes.status).toBe(200);
    expect(await validRes.json()).toMatchObject({ cached: true });
  });

  it("returns a cache hit when timeZone matches without consuming AI quota or rate limit", async () => {
    const { upsert } = stubTables({
      cachedContent: { ...cachedBase, timeZone: "Asia/Kolkata" },
    });
    const { GET } = await import("@/app/api/personality/route");

    for (let i = 0; i < 6; i++) {
      const res = await GET(request("?timezone=Asia%2FKolkata"));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.cached).toBe(true);
      expect(body.data.timeZone).toBe("Asia/Kolkata");
    }

    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(mocks.checkAiQuota).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("regenerates and persists timeZone when the cached timezone differs", async () => {
    const { upsert } = stubTables({
      cachedContent: { ...cachedBase, timeZone: "UTC" },
    });
    const { GET } = await import("@/app/api/personality/route");

    const res = await GET(request("?timezone=Asia%2FKolkata"));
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

  it("uses saved non-UTC timezone precedence over request timezone on warm caches", async () => {
    const { upsert } = stubTables({
      savedTimeZone: "America/New_York",
      cachedContent: { ...cachedBase, timeZone: "Asia/Kolkata" },
    });
    const { GET } = await import("@/app/api/personality/route");

    const missRes = await GET(request("?timezone=Asia%2FKolkata"));
    const missBody = await missRes.json();
    expect(missBody.cached).toBe(false);
    expect(missBody.data.timeZone).toBe("America/New_York");
    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "America/New_York",
    });
    expect(upsert).toHaveBeenCalledTimes(1);

    // Warm cache matching the saved timezone hits even when query passes another zone.
    mocks.metrics.mockClear();
    stubTables({
      savedTimeZone: "America/New_York",
      cachedContent: { ...cachedBase, timeZone: "America/New_York" },
    });
    const hitRes = await GET(request("?timezone=Asia%2FKolkata"));
    expect(hitRes.status).toBe(200);
    expect((await hitRes.json()).cached).toBe(true);
    expect(mocks.metrics).not.toHaveBeenCalled();
  });

  it("accepts legacy cache entries without timeZone metadata without interpreting them as UTC", async () => {
    const { upsert } = stubTables({ cachedContent: cachedBase });
    const { GET } = await import("@/app/api/personality/route");

    const utcHit = await GET(request());
    expect(utcHit.status).toBe(200);
    expect(await utcHit.json()).toEqual({ data: cachedBase, cached: true });

    const kolkataHit = await GET(request("?timezone=Asia%2FKolkata"));
    expect(kolkataHit.status).toBe(200);
    expect(await kolkataHit.json()).toEqual({
      data: cachedBase,
      cached: true,
    });

    const { upsert: savedTzUpsert } = stubTables({
      savedTimeZone: "America/New_York",
      cachedContent: cachedBase,
    });
    const savedTzHit = await GET(request("?timezone=Asia%2FKolkata"));
    expect(savedTzHit.status).toBe(200);
    expect(await savedTzHit.json()).toEqual({
      data: cachedBase,
      cached: true,
    });

    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
    expect(savedTzUpsert).not.toHaveBeenCalled();
  });
});

describe("GET /api/personality — rate-limit refunds on metric failures", () => {
  let userId: string;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GROQ_API_KEY;
    counter += 1;
    userId = `user-rl-refund-${counter}`;
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: userId });
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.getUpstashConfig.mockReturnValue(null);
    mocks.upstashRateLimitFixedWindow.mockResolvedValue({ allowed: true });
    mocks.upstashRateLimitRefund.mockResolvedValue(undefined);
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    const chain: Record<string, unknown> = {};
    for (const m of ["eq", "gte", "order", "limit"]) {
      chain[m] = vi.fn().mockReturnValue(chain);
    }
    chain.maybeSingle = mocks.maybeSingle;
    mocks.supabaseFrom.mockImplementation(() => ({
      select: vi.fn().mockReturnValue(chain),
      upsert: mocks.upsert,
    }));
  });

  it("refunds the in-memory rate-limit slot on 503 so repeated failures do not lock the user out", async () => {
    mocks.metrics.mockRejectedValue(
      new mocks.InsightMetricsUnavailableError(
        Response.json({ error: "down" }, { status: 502 })
      )
    );
    const { GET } = await import("@/app/api/personality/route");

    for (let i = 0; i < 5; i++) {
      const res = await GET(request());
      expect(res.status).toBe(503);
    }

    mocks.metrics.mockResolvedValue(completeMetrics);
    const recovered = await GET(request());
    expect(recovered.status).toBe(200);
    expect(mocks.upstashRateLimitRefund).not.toHaveBeenCalled();
  });

  it("refunds the Upstash rate-limit slot on 503 with the personality key and 3600s window", async () => {
    mocks.getUpstashConfig.mockReturnValue({
      url: "https://redis.example",
      token: "tok",
    });
    mocks.metrics.mockRejectedValue(
      new mocks.InsightMetricsUnavailableError(
        Response.json({ error: "down" }, { status: 502 })
      )
    );
    const { GET } = await import("@/app/api/personality/route");

    const res = await GET(request());
    expect(res.status).toBe(503);
    expect(mocks.upstashRateLimitRefund).toHaveBeenCalledTimes(1);
    expect(mocks.upstashRateLimitRefund).toHaveBeenCalledWith({
      key: `personality:${userId}`,
      windowSeconds: 3600,
    });
  });

  it("does not refund the Upstash rate-limit slot when loadInsightMetrics returns 429", async () => {
    mocks.getUpstashConfig.mockReturnValue({
      url: "https://redis.example",
      token: "tok",
    });
    mocks.metrics.mockRejectedValue(
      new mocks.InsightMetricsUnavailableError(
        Response.json(
          { error: "quota" },
          { status: 429, headers: { "Retry-After": "90" } }
        )
      )
    );
    const { GET } = await import("@/app/api/personality/route");

    const res = await GET(request());
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("90");
    expect(mocks.upstashRateLimitRefund).not.toHaveBeenCalled();
  });

  it("does not refund the in-memory rate-limit slot when loadInsightMetrics returns 429", async () => {
    mocks.metrics.mockRejectedValue(
      new mocks.InsightMetricsUnavailableError(
        Response.json(
          { error: "quota" },
          { status: 429, headers: { "Retry-After": "90" } }
        )
      )
    );
    const { GET } = await import("@/app/api/personality/route");

    for (let i = 0; i < 5; i++) {
      const res = await GET(request());
      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).toBe("90");
    }

    mocks.metrics.mockClear();
    const limited = await GET(request());
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({
      error: "Rate limit exceeded. Try again later.",
    });
    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(mocks.upstashRateLimitRefund).not.toHaveBeenCalled();
  });

  it.each([
    [400, "Invalid organization account ID"],
    [401, "Unauthorized"],
    [404, "Account not found"],
  ])(
    "passes through %i without refunding the Upstash rate-limit slot",
    async (status, expectedError) => {
      mocks.getUpstashConfig.mockReturnValue({
        url: "https://redis.example",
        token: "tok",
      });
      mocks.metrics.mockRejectedValue(
        new mocks.InsightMetricsUnavailableError(
          Response.json({ error: "client error" }, { status })
        )
      );
      const { GET } = await import("@/app/api/personality/route");

      const res = await GET(request());
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: expectedError });
      expect(mocks.upstashRateLimitRefund).not.toHaveBeenCalled();
      expect(mocks.upsert).not.toHaveBeenCalled();
    }
  );

  it.each([
    [400, "Invalid organization account ID"],
    [401, "Unauthorized"],
    [404, "Account not found"],
  ])(
    "passes through %i and still hits 429 after five tries with the in-memory limiter",
    async (status, expectedError) => {
      mocks.metrics.mockRejectedValue(
        new mocks.InsightMetricsUnavailableError(
          Response.json({ error: "client error" }, { status })
        )
      );
      const { GET } = await import("@/app/api/personality/route");

      for (let i = 0; i < 5; i++) {
        const res = await GET(request());
        expect(res.status).toBe(status);
        expect(await res.json()).toEqual({ error: expectedError });
      }

      mocks.metrics.mockClear();
      const limited = await GET(request());
      expect(limited.status).toBe(429);
      expect(await limited.json()).toEqual({
        error: "Rate limit exceeded. Try again later.",
      });
      expect(mocks.metrics).not.toHaveBeenCalled();
      expect(mocks.upstashRateLimitRefund).not.toHaveBeenCalled();
      expect(mocks.upsert).not.toHaveBeenCalled();
    }
  );
});
