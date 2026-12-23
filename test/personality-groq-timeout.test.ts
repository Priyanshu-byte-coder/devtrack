import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  upsert: vi.fn(),
  metrics: vi.fn(),
  groq: vi.fn(),
  quota: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.quota,
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));
vi.mock("@/lib/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["eq", "gte", "order", "limit"]) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: null, error: null });
  return {
    supabaseAdmin: {
      from: () => ({ select: () => chain, upsert: mocks.upsert }),
    },
  };
});

const DAY = 24 * 60 * 60 * 1000;
let n = 0;

const AI_REPORT = JSON.stringify({
  archetype: "The Test Pilot",
  tagline: "Ships on Fridays.",
  description: "A description.",
  strengths: ["a", "b", "c"],
  funFact: "A fact.",
});

function ttl(): number {
  const row = mocks.upsert.mock.calls[0][0] as {
    generated_at: string;
    expires_at: string;
  };
  return Date.parse(row.expires_at) - Date.parse(row.generated_at);
}

async function run() {
  const { GET } = await import("@/app/api/personality/route");
  return GET(new Request("http://localhost/api/personality"));
}

describe("GET /api/personality — Groq failure handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("GROQ_API_KEY", "test-key");
    mocks.quota.mockResolvedValue(null);
    n += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "a",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: `groq-timeout-user-${n}` });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-11-01": 3, "2026-11-02": 4, "2026-11-03": 3 },
        timeBlocks: { morning: 1, afternoon: 1, evening: 1, night: 0 },
      },
      { open: 0, merged: 2, avgReviewHours: 10 },
      { current: 1, longest: 4, totalActiveDays: 10 },
      { repos: [{ name: "me/repo", commits: 3 }] },
    ]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("passes an abort signal to the Groq call", async () => {
    mocks.groq.mockResolvedValue(
      Response.json({ choices: [{ message: { content: AI_REPORT } }] })
    );
    await run();
    const init = mocks.groq.mock.calls[0][1] as
      { signal?: AbortSignal } | undefined;
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("returns the fallback report when Groq hangs past the timeout", async () => {
    // Shrink the timeout so the test doesn't wait 15 s.
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => realTimeout(20));
    mocks.groq.mockImplementation(
      (_req: unknown, init?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason)
          );
        })
    );

    const res = await run();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");
  }, 2_000);

  it("caches an AI report for 24 hours", async () => {
    mocks.groq.mockResolvedValue(
      Response.json({ choices: [{ message: { content: AI_REPORT } }] })
    );
    const body = await (await run()).json();
    expect(body.data.source).toBe("ai");
    expect(ttl()).toBe(DAY);
  });

  it("caches the fallback only briefly when the AI call fails", async () => {
    mocks.groq.mockResolvedValue(new Response("overloaded", { status: 503 }));
    const body = await (await run()).json();
    expect(body.data.source).toBe("fallback");
    expect(ttl()).toBeLessThanOrEqual(15 * 60 * 1000);
  });

  it("keeps the 24 hour cache when AI is not configured", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    await run();
    expect(mocks.groq).not.toHaveBeenCalled();
    expect(ttl()).toBe(DAY);
  });

  it.each([429, 503])(
    "returns quota status %i without calling Groq or caching a fallback",
    async (status) => {
      const quota = Response.json(
        { error: "AI quota denied" },
        {
          status,
          ...(status === 429 ? { headers: { "Retry-After": "120" } } : {}),
        }
      );
      mocks.quota.mockResolvedValue(quota);

      const res = await run();

      expect(res).toBe(quota);
      expect(res.status).toBe(status);
      expect(res.headers.get("Retry-After")).toBe(status === 429 ? "120" : null);
      expect(await res.json()).toEqual({ error: "AI quota denied" });
      expect(mocks.quota).toHaveBeenCalledWith("1");
      expect(mocks.groq).not.toHaveBeenCalled();
      expect(mocks.upsert).not.toHaveBeenCalled();
    }
  );
});
