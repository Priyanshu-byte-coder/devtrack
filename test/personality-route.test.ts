import { beforeEach, describe, expect, it, vi } from "vitest";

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
    metrics: vi.fn(),
    groqChatCompletion: vi.fn(),
    fetch: vi.fn(),
    InsightMetricsUnavailableError,
  };
});

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: mocks.InsightMetricsUnavailableError,
}));
vi.mock("@/lib/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["eq", "gte", "order", "limit"]) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain.maybeSingle = mocks.maybeSingle;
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
const request = (query = "") =>
  new Request(`http://localhost/api/personality${query}`, {
    headers: { cookie: "next-auth.session-token=tok" },
  });

const sampleMetrics = () => [
  {
    data: { "2026-01-01": 3, "2026-01-02": 2 },
    total: 5,
    timeBlocks: { morning: 1, afternoon: 1, evening: 1, night: 2 },
  },
  { open: 1, merged: 4, avgReviewHours: 48 },
  { current: 2, longest: 5, totalActiveDays: 2 },
  { repos: [{ name: "devtrack", commits: 5 }] },
];

const validAiReport = {
  archetype: "The Midnight Architect",
  tagline: "Shipping clean PRs after dark.",
  description: "You write thoughtful commits across devtrack.",
  strengths: ["Consistent shipping", "Clean PR reviews", "Focused execution"],
  funFact: "4 merged PRs and counting.",
};

function cacheTtlMsFromUpsert(): number {
  const [row] = mocks.upsert.mock.calls[0] as [
    { generated_at: string; expires_at: string },
  ];
  return (
    new Date(row.expires_at).getTime() - new Date(row.generated_at).getTime()
  );
}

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
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.upsert.mockResolvedValue({ error: null });
  });

  it("loads metrics in-process and never fetches its own API routes", async () => {
    mocks.metrics.mockResolvedValue(sampleMetrics());
    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(body.data.source).toBe("fallback");
    expect(cacheTtlMsFromUpsert()).toBe(24 * 60 * 60 * 1000);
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
});

describe("GET /api/personality — AI generation & caching resilience", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GROQ_API_KEY = "test-groq-key";
    counter += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: `user-ai-${counter}` });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.metrics.mockResolvedValue(sampleMetrics());
  });

  it("generates an AI report with a timeout signal and caches it for 24h", async () => {
    mocks.groqChatCompletion.mockResolvedValue(
      Response.json({
        choices: [{ message: { content: JSON.stringify(validAiReport) } }],
      })
    );

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(body.data).toMatchObject({
      ...validAiReport,
      source: "ai",
    });
    expect(mocks.groqChatCompletion).toHaveBeenCalledWith(
      expect.objectContaining({ max_tokens: 400 }),
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(cacheTtlMsFromUpsert()).toBe(24 * 60 * 60 * 1000);
  });

  it("parses JSON wrapped in prose and markdown fences", async () => {
    const wrapped = `Here is your developer personality report:\n\`\`\`json\n${JSON.stringify(validAiReport)}\n\`\`\`\nHope you enjoy it!`;
    mocks.groqChatCompletion.mockResolvedValue(
      Response.json({
        choices: [{ message: { content: wrapped } }],
      })
    );

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("ai");
    expect(body.data.archetype).toBe(validAiReport.archetype);
  });

  it("rejects empty strings or corrupt strengths and uses a 10m fallback TTL", async () => {
    mocks.groqChatCompletion.mockResolvedValue(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                ...validAiReport,
                archetype: "   ",
                strengths: [{ label: "not-a-string" }],
              }),
            },
          },
        ],
      })
    );

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");
    expect(body.data.archetype.length).toBeGreaterThan(0);
    expect(cacheTtlMsFromUpsert()).toBe(10 * 60 * 1000);
  });

  it("uses a 10m cooldown TTL instead of 24h when Groq fails or times out", async () => {
    mocks.groqChatCompletion.mockRejectedValue(
      new DOMException("Aborted", "TimeoutError")
    );

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");
    expect(cacheTtlMsFromUpsert()).toBe(10 * 60 * 1000);
  });

  it("uses a 10m cooldown TTL when Groq returns an HTTP error status", async () => {
    mocks.groqChatCompletion.mockResolvedValue(
      new Response("rate limited", { status: 429 })
    );

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");
    expect(cacheTtlMsFromUpsert()).toBe(10 * 60 * 1000);
  });

  it("bypasses cached reports when refresh=true", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { content: { ...validAiReport, archetype: "Old Cached" } },
      error: null,
    });
    mocks.groqChatCompletion.mockResolvedValue(
      Response.json({
        choices: [{ message: { content: JSON.stringify(validAiReport) } }],
      })
    );

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request("?refresh=true"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(body.data.archetype).toBe(validAiReport.archetype);
    expect(mocks.maybeSingle).not.toHaveBeenCalled();
  });
});
