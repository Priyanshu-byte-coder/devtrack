import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  maybeSingle: vi.fn(),
  upsert: vi.fn(),
  metrics: vi.fn(),
  groq: vi.fn(),
  checkAiQuota: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
vi.mock("@/lib/ai-quota", () => ({ checkAiQuota: mocks.checkAiQuota }));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));
vi.mock("@/lib/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["eq", "gte", "order", "limit"]) chain[m] = () => chain;
  chain.maybeSingle = mocks.maybeSingle;
  return {
    supabaseAdmin: {
      from: () => ({ select: () => chain, upsert: mocks.upsert }),
    },
  };
});

let counter = 0;

function ttl(): number {
  const row = mocks.upsert.mock.calls[0][0] as {
    generated_at: string;
    expires_at: string;
  };
  return Date.parse(row.expires_at) - Date.parse(row.generated_at);
}

describe("GET /api/personality — shared AI quota enforcement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("GROQ_API_KEY", "test-key");
    counter += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: `gh-quota-${counter}`,
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({
      id: `pers-quota-user-${counter}`,
    });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-11-01": 4 },
        days: 90,
        timeBlocks: { morning: 1, afternoon: 1, evening: 1, night: 1 },
      },
      { open: 0, merged: 2, avgReviewHours: 12 },
      { current: 1, longest: 4, totalActiveDays: 100, activeDays90d: 20 },
      { repos: [{ name: "me/repo", commits: 4 }], totalRepos: 1 },
    ]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([429, 503])(
    "falls back to template report and short cache when checkAiQuota returns %i",
    async (status) => {
      mocks.checkAiQuota.mockResolvedValueOnce(
        Response.json({ error: "quota" }, { status })
      );

      const { GET } = await import("@/app/api/personality/route");
      const res = await GET(new Request("http://localhost/api/personality"));
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.source).toBe("fallback");
      expect(mocks.checkAiQuota).toHaveBeenCalledWith(`gh-quota-${counter}`);
      expect(mocks.groq).not.toHaveBeenCalled();
      expect(ttl()).toBeLessThanOrEqual(15 * 60 * 1000);
    }
  );

  it("does not overwrite an existing valid AI cache row when ?refresh=true hits quota denial", async () => {
    mocks.maybeSingle.mockResolvedValueOnce({
      data: { content: { source: "ai", archetype: "The Night Owl" } },
      error: null,
    });
    mocks.checkAiQuota.mockResolvedValueOnce(
      Response.json({ error: "quota" }, { status: 429 })
    );

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(
      new Request("http://localhost/api/personality?refresh=true")
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("caches short fallback when ?refresh=true fails and no valid AI cache row exists", async () => {
    mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    mocks.checkAiQuota.mockResolvedValueOnce(
      Response.json({ error: "quota" }, { status: 429 })
    );

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(
      new Request("http://localhost/api/personality?refresh=true")
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    expect(ttl()).toBeLessThanOrEqual(15 * 60 * 1000);
  });

  it("does not check AI quota when GROQ_API_KEY is unset", async () => {
    vi.stubEnv("GROQ_API_KEY", "");

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(new Request("http://localhost/api/personality"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.source).toBe("fallback");
    expect(mocks.checkAiQuota).not.toHaveBeenCalled();
  });
});
