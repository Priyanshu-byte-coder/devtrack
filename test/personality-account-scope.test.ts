import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class MockInsightMetricsUnavailableError extends Error {
    response: Response;
    constructor(response: Response) {
      super(`Upstream ${response.status}`);
      this.response = response;
    }
  }
  return {
    getServerSession: vi.fn(),
    resolveAppUser: vi.fn(),
    getAccountToken: vi.fn(),
    cacheGet: vi.fn(),
    cacheSet: vi.fn(),
    maybeSingle: vi.fn(),
    usersMaybeSingle: vi
      .fn()
      .mockResolvedValue({ data: { timezone: "UTC" }, error: null }),
    upsert: vi.fn(),
    loadInsightMetrics: vi.fn(),
    quota: vi.fn(),
    InsightMetricsUnavailableError: MockInsightMetricsUnavailableError,
  };
});

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: mocks.getAccountToken,
}));
vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: mocks.cacheGet,
  cacheSet: mocks.cacheSet,
  metricsCacheKey: (
    userId: string,
    scope: string,
    params: Record<string, unknown>
  ) =>
    `${userId}:${scope}:${Object.entries(params)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join("&")}`,
}));
vi.mock("@/lib/ai-quota", () => ({ checkAiQuota: mocks.quota }));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.loadInsightMetrics,
  InsightMetricsUnavailableError: mocks.InsightMetricsUnavailableError,
}));
vi.mock("@/lib/supabase", () => {
  const makeChain = (maybeSingleFn: typeof mocks.maybeSingle) => {
    const chain: Record<string, unknown> = {};
    for (const m of ["eq", "gte", "order", "limit"]) chain[m] = () => chain;
    chain.maybeSingle = maybeSingleFn;
    return chain;
  };
  return {
    supabaseAdmin: {
      from: (table: string) => ({
        select: () =>
          makeChain(
            table === "users" ? mocks.usersMaybeSingle : mocks.maybeSingle
          ),
        upsert: mocks.upsert,
      }),
    },
  };
});

const SAMPLE_METRICS = [
  {
    data: {
      "2026-12-01": 15,
      "2026-12-02": 15,
      "2026-12-03": 15,
      "2026-12-04": 15,
      "2026-12-05": 15,
    },
    timeBlocks: { morning: 25, afternoon: 25, evening: 15, night: 10 },
    days: 90,
  },
  { total: 10, merged: 8, closed: 1, open: 1, mergeRate: 80 },
  { totalActiveDays: 15, current: 3, longest: 14 },
  {
    repos: [
      {
        name: "devtrack",
        language: "TypeScript",
        stars: 42,
        forks: 5,
        size: 1000,
      },
    ],
    totalRepos: 1,
    externalRepos: 0,
  },
];

let userCounter = 0;

function makeRequest(query = "") {
  return new Request(`http://localhost/api/personality${query}`);
}

describe("GET /api/personality — accountId scoping and cache isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "");
    mocks.quota.mockResolvedValue(null);
    mocks.getServerSession.mockResolvedValue({
      user: { name: "Test User" },
      githubId: "100",
    });
    userCounter += 1;
    mocks.resolveAppUser.mockResolvedValue({
      id: `user-${userCounter}`,
    });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.cacheGet.mockResolvedValue(null);
    mocks.cacheSet.mockResolvedValue(undefined);
    mocks.loadInsightMetrics.mockResolvedValue(SAMPLE_METRICS);
  });

  it("rejects malformed org accountId with 400 before touching cache or metrics", async () => {
    const { GET } = await import("@/app/api/personality/route");

    for (const bad of ["org:", "org:100:", "org:100:bad/org"]) {
      const res = await GET(
        makeRequest(`?accountId=${encodeURIComponent(bad)}`)
      );
      expect(res.status).toBe(400);
    }

    expect(mocks.maybeSingle).not.toHaveBeenCalled();
    expect(mocks.loadInsightMetrics).not.toHaveBeenCalled();
    expect(mocks.quota).not.toHaveBeenCalled();
  });

  it("returns 404 for unowned linked accountId even when primary cache exists", async () => {
    const uid = `user-${userCounter}`;
    mocks.getAccountToken.mockResolvedValue(null);
    mocks.maybeSingle.mockResolvedValue({
      data: { content: { archetype: "Primary Cached" } },
      error: null,
    });

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(makeRequest("?accountId=999"));

    expect(res.status).toBe(404);
    expect(mocks.getAccountToken).toHaveBeenCalledWith(uid, "999");
    expect(mocks.maybeSingle).not.toHaveBeenCalled();
    expect(mocks.loadInsightMetrics).not.toHaveBeenCalled();
    expect(mocks.quota).not.toHaveBeenCalled();
  });

  it("isolates combined, org, and linked account caches in metrics-cache without writing to ai_insights", async () => {
    const uid = `user-${userCounter}`;
    mocks.getAccountToken.mockResolvedValue("linked-token");
    const { GET } = await import("@/app/api/personality/route");

    // 1. Combined scope miss -> stores in metrics-cache, not ai_insights
    const combinedRes = await GET(makeRequest("?accountId=combined"));
    expect(combinedRes.status).toBe(200);
    expect(mocks.cacheGet).toHaveBeenCalledWith(
      `${uid}:personality:accountId=combined&locale=en`
    );
    expect(mocks.cacheSet).toHaveBeenCalledWith(
      `${uid}:personality:accountId=combined&locale=en`,
      expect.objectContaining({ source: "fallback" }),
      expect.any(Number)
    );
    expect(mocks.maybeSingle).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();

    // 2. Org scope cache hit -> returns cached scoped report without calling metrics
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      user: { name: "Test User" },
      githubId: "100",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: uid });
    mocks.cacheGet.mockResolvedValue({ archetype: "Org Architect" });

    const orgRes = await GET(makeRequest("?accountId=org:100:acme"));
    expect(orgRes.status).toBe(200);
    const orgBody = await orgRes.json();
    expect(orgBody).toEqual({
      data: { archetype: "Org Architect" },
      cached: true,
    });
    expect(mocks.cacheGet).toHaveBeenCalledWith(
      `${uid}:personality:accountId=org:100:acme&locale=en`
    );
    expect(mocks.loadInsightMetrics).not.toHaveBeenCalled();
    expect(mocks.maybeSingle).not.toHaveBeenCalled();

    // 3. Linked account scope -> validates ownership and uses linked key
    mocks.cacheGet.mockResolvedValue({ archetype: "Linked Builder" });
    mocks.getAccountToken.mockResolvedValue("linked-token");
    const linkedRes = await GET(makeRequest("?accountId=200"));
    expect(linkedRes.status).toBe(200);
    expect(mocks.getAccountToken).toHaveBeenCalledWith(uid, "200");
    expect(mocks.cacheGet).toHaveBeenCalledWith(
      `${uid}:personality:accountId=200&locale=en`
    );
  });

  it("keeps unscoped primary requests on ai_insights", async () => {
    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(makeRequest());

    expect(res.status).toBe(200);
    expect(mocks.cacheGet).not.toHaveBeenCalled();
    expect(mocks.cacheSet).not.toHaveBeenCalled();
    expect(mocks.maybeSingle).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  it("propagates 400, 401, 404, and 429 from InsightMetricsUnavailableError", async () => {
    const { GET } = await import("@/app/api/personality/route");

    for (const status of [400, 401, 404, 429]) {
      userCounter += 1;
      mocks.resolveAppUser.mockResolvedValue({ id: `user-${userCounter}` });
      mocks.loadInsightMetrics.mockRejectedValueOnce(
        new mocks.InsightMetricsUnavailableError(
          new Response(JSON.stringify({ error: "upstream" }), {
            status,
            headers: status === 429 ? { "Retry-After": "12" } : undefined,
          })
        )
      );

      const res = await GET(makeRequest("?refresh=true"));
      expect(res.status).toBe(status);
      if (status === 429) {
        expect(res.headers.get("Retry-After")).toBe("12");
      }
    }
  });
});
