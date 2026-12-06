import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  upsert: vi.fn(),
  metrics: vi.fn(),
  groq: vi.fn(),
  checkAiQuota: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
vi.mock("@/lib/ai-quota", () => ({ checkAiQuota: mocks.checkAiQuota }));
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

const TEN_MINUTES_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const GITHUB_ID = "42";
let n = 0;

const AI_REPORT = JSON.stringify({
  archetype: "The Test Pilot",
  tagline: "Ships on Fridays.",
  description: "A description.",
  strengths: ["a", "b", "c"],
  funFact: "A fact.",
});

function cachedTtlMs(): number {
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

describe("GET /api/personality — shared AI quota", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-key");
    n += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: GITHUB_ID,
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({
      id: `personality-quota-user-${n}`,
    });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.groq.mockResolvedValue(
      Response.json({ choices: [{ message: { content: AI_REPORT } }] })
    );
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-11-01": 3 },
        timeBlocks: { morning: 1, afternoon: 1, evening: 1, night: 0 },
      },
      { open: 0, merged: 2, avgReviewHours: 10 },
      { current: 1, longest: 4, totalActiveDays: 10 },
      { repos: [{ name: "me/repo", commits: 3 }] },
    ]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("charges the session's GitHub id once, before the Groq call", async () => {
    const res = await run();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("ai");
    expect(mocks.checkAiQuota).toHaveBeenCalledTimes(1);
    expect(mocks.checkAiQuota).toHaveBeenCalledWith(GITHUB_ID);
    expect(mocks.groq).toHaveBeenCalledTimes(1);
    expect(mocks.checkAiQuota.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.groq.mock.invocationCallOrder[0]
    );
  });

  it("skips Groq and serves the fallback report when the quota is used up", async () => {
    mocks.checkAiQuota.mockResolvedValueOnce(
      Response.json(
        { error: "AI usage limit reached. Please try again later." },
        { status: 429, headers: { "Retry-After": "120" } }
      )
    );

    const res = await run();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");
    expect(mocks.groq).not.toHaveBeenCalled();
  });

  it("caches that fallback for 10 minutes only", async () => {
    mocks.checkAiQuota.mockResolvedValueOnce(
      Response.json(
        { error: "AI usage limit reached. Please try again later." },
        { status: 429 }
      )
    );

    await run();

    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    expect(cachedTtlMs()).toBe(TEN_MINUTES_MS);
  });

  it("serves and briefly caches the fallback when quota storage is unavailable (503)", async () => {
    mocks.checkAiQuota.mockResolvedValueOnce(
      Response.json(
        { error: "AI quota storage is unavailable" },
        { status: 503 }
      )
    );

    const res = await run();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");
    expect(mocks.groq).not.toHaveBeenCalled();
    expect(cachedTtlMs()).toBe(TEN_MINUTES_MS);
  });

  it("does not charge the quota when no Groq key is configured", async () => {
    vi.stubEnv("GROQ_API_KEY", "");

    const res = await run();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");
    expect(mocks.checkAiQuota).not.toHaveBeenCalled();
    expect(mocks.groq).not.toHaveBeenCalled();
    expect(cachedTtlMs()).toBe(DAY_MS);
  });
});
