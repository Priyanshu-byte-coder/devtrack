import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
    metrics: vi.fn(),
    fetch: vi.fn(),
    InsightMetricsUnavailableError,
  };
});

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: mocks.InsightMetricsUnavailableError,
}));
vi.mock("@/lib/supabase", () => {
  const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  const chain: Record<string, unknown> = {};
  for (const m of ["eq", "gte", "order", "limit"]) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain.maybeSingle = maybeSingle;
  return {
    supabaseAdmin: {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue(chain),
        upsert: mocks.upsert,
      }),
    },
  };
});

vi.stubGlobal("fetch", mocks.fetch);

let counter = 0;
const request = () =>
  new Request("http://localhost/api/personality", {
    headers: { cookie: "next-auth.session-token=tok" },
  });

describe("GET /api/personality — metric loading", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GROQ_API_KEY;
    counter += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "alice",
    });
    // Unique user per test so the in-memory rate limiter never interferes.
    mocks.resolveAppUser.mockResolvedValue({ id: `user-${counter}` });
    mocks.upsert.mockResolvedValue({ error: null });
  });

  it("loads metrics in-process and never fetches its own API routes", async () => {
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-01-01": 3, "2026-01-02": 2 },
        total: 5,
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

  it("returns the template report when the Groq call throws a non-abort error", async () => {
    process.env.GROQ_API_KEY = "test-key";
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-01-01": 3 },
        timeBlocks: { morning: 1, afternoon: 1, evening: 1, night: 0 },
      },
      { open: 0, merged: 2, avgReviewHours: 24 },
      { current: 1, longest: 3, totalActiveDays: 1 },
      { repos: [{ name: "devtrack", commits: 3 }] },
    ]);
    // groqChatCompletion's fetch rejects, so groqChatCompletion rejects with it.
    mocks.fetch.mockRejectedValueOnce(new Error("socket hang up"));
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
      { data: { "2026-01-01": 3 }, timeBlocks: { night: 3 } },
      { open: 0, merged: 2, avgReviewHours: 24 },
      { current: 1, longest: 4, totalActiveDays: 1 },
      { repos: [{ name: "devtrack", commits: 3 }] },
    ]);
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
        data: { "2026-01-01": 3 },
        total: 3,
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

describe("GET /api/personality — grounding and contradiction fallback", () => {
  const groqReply = (content: string) =>
    Response.json({
      choices: [{ message: { content }, finish_reason: "stop" }],
    });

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
    // Morning-dominant commits => Early Bird (morningCommitPct = 80, nightCommitPct = 0)
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-01-01": 4, "2026-01-02": 1 },
        total: 5,
        timeBlocks: { morning: 4, afternoon: 1, evening: 0, night: 0 },
      },
      { open: 0, merged: 2, avgReviewHours: 24 },
      { current: 2, longest: 4, totalActiveDays: 2 },
      { repos: [{ name: "devtrack", commits: 5 }], totalRepos: 1 },
    ]);
  });

  afterEach(() => {
    delete process.env.GROQ_API_KEY;
  });

  it("falls back and caches with short TTL when AI prose contradicts Early Bird dimensions", async () => {
    mocks.fetch.mockResolvedValue(
      groqReply(
        JSON.stringify({
          archetype: "The Night Owl",
          tagline: "Late-night coder.",
          description: "You write most of your code after midnight.",
          strengths: ["Deep focus"],
          funFact: "You love 2am commits.",
        })
      )
    );
    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.workingStyle).toBe("Early Bird");
    expect(body.data.source).toBe("fallback");

    const upsertedRow = mocks.upsert.mock.calls[0][0] as {
      generated_at: string;
      expires_at: string;
    };
    const ttlMs =
      new Date(upsertedRow.expires_at).getTime() -
      new Date(upsertedRow.generated_at).getTime();
    expect(ttlMs).toBeLessThanOrEqual(10 * 60 * 1000);
  });

  it("falls back and caches with short TTL when AI prose fabricates metric numbers", async () => {
    mocks.fetch.mockResolvedValue(
      groqReply(
        JSON.stringify({
          archetype: "The Dawn Builder",
          tagline: "Morning momentum.",
          description: "You hit 99% morning commits with a 42-day streak.",
          strengths: ["Consistency"],
          funFact: "You merged 25 PRs this month.",
        })
      )
    );
    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");

    const upsertedRow = mocks.upsert.mock.calls[0][0] as {
      generated_at: string;
      expires_at: string;
    };
    const ttlMs =
      new Date(upsertedRow.expires_at).getTime() -
      new Date(upsertedRow.generated_at).getTime();
    expect(ttlMs).toBeLessThanOrEqual(10 * 60 * 1000);
  });
});
