// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  getAccountToken: vi.fn(),
  supabaseFrom: vi.fn(),
  metrics: vi.fn(),
  groq: vi.fn(),
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: mocks.getAccountToken,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/ai-prompts", () => ({
  personalityReportPrompt: vi
    .fn()
    .mockReturnValue({ system: "system", data: "data" }),
}));
vi.mock("@/lib/personality-analysis", async () => {
  const actual = await vi.importActual<typeof import("@/lib/personality-analysis")>(
    "@/lib/personality-analysis"
  );
  return {
    ...actual,
    computePersonalityDimensions: vi.fn().mockReturnValue({
      workingStyle: "Night Owl",
      commitPattern: "Steady",
      collaborationStyle: "Collaborative",
      perfectionismScore: 50,
      nightCommitPct: 50,
      morningCommitPct: 20,
    }),
    buildFallbackReport: vi.fn().mockResolvedValue({
      archetype: "Test",
      tagline: "Test",
      description: "Test",
      strengths: [],
      funFact: "Test",
      source: "fallback",
    }),
    hasEnoughActivityForPersonality: vi.fn().mockReturnValue(true),
  };
});
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: vi.fn().mockResolvedValue(null),
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groq,
}));
vi.mock("@/lib/insight-metrics", async () => {
  const actual = await vi.importActual<typeof import("@/lib/insight-metrics")>(
    "@/lib/insight-metrics"
  );
  return {
    InsightMetricsUnavailableError: actual.InsightMetricsUnavailableError,
    loadInsightMetrics: mocks.metrics,
  };
});
vi.mock("@/lib/metrics-cache", async () => {
  const actual = await vi.importActual<typeof import("@/lib/metrics-cache")>(
    "@/lib/metrics-cache"
  );
  return {
    ...actual,
    cacheGet: mocks.cacheGet,
    cacheSet: mocks.cacheSet,
  };
});

const PRIMARY_GITHUB_ID = "12345678";
let uuidSeq = 100;
function nextUserId(): string {
  uuidSeq += 1;
  return `660e8400-e29b-41d4-a716-${String(uuidSeq).padStart(12, "0")}`;
}

function makeScopedRequest(
  accountId?: string,
  headers: Record<string, string> = {}
): Request {
  const params = new URLSearchParams();
  if (accountId !== undefined) params.set("accountId", accountId);
  return new Request(`http://localhost/api/personality?${params.toString()}`, {
    headers: { cookie: "next-auth.session-token=tok", ...headers },
  });
}

function setupSupabaseMock(cachedContent: object | null = null) {
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const maybeSingle = vi.fn().mockResolvedValue({
    data: cachedContent ? { content: cachedContent } : null,
    error: null,
  });
  const limit = vi.fn().mockReturnValue({ maybeSingle });
  const order = vi.fn().mockReturnValue({ limit });
  const gte = vi.fn().mockReturnValue({ order });
  const eqType = vi.fn().mockReturnValue({ gte });
  const eqUserId = vi.fn().mockReturnValue({ eq: eqType });
  const select = vi.fn().mockReturnValue({ eq: eqUserId });

  // The route also reads the saved time zone from `users`; none is saved here.
  mocks.supabaseFrom.mockImplementation((table: string) =>
    table === "users"
      ? supabaseQueryStub({ data: null, error: null })
      : { select, upsert }
  );
  return { select, upsert };
}

describe("GET /api/personality — account and org scoping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: PRIMARY_GITHUB_ID,
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockImplementation(async () => ({ id: nextUserId() }));
    mocks.cacheGet.mockResolvedValue(null);
    mocks.cacheSet.mockResolvedValue(undefined);
    mocks.getAccountToken.mockResolvedValue("linked-token");
    mocks.metrics.mockResolvedValue([
      { data: { "2026-10-01": 4 }, total: 4 },
      { open: 1, merged: 3, avgReviewHours: 12 },
      { current: 4, longest: 9, totalActiveDays: 20 },
      { repos: [{ name: "acme/app", commits: 4 }] },
    ]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns 400 on malformed org: or unsafe accountId before touching cache or metrics", async () => {
    const { select } = setupSupabaseMock();
    const { GET } = await import("@/app/api/personality/route");

    for (const bad of [
      "org:",
      "org:123:",
      "org::acme",
      "org:combined:acme",
      "bad/id",
      "bad id",
    ]) {
      const res = await GET(makeScopedRequest(bad));
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toMatch(/invalid organization account id/i);
    }

    expect(select).not.toHaveBeenCalled();
    expect(mocks.cacheGet).not.toHaveBeenCalled();
    expect(mocks.getAccountToken).not.toHaveBeenCalled();
    expect(mocks.metrics).not.toHaveBeenCalled();
  });

  it("returns 404 when linked or linked-org accountId is not owned by the authenticated user", async () => {
    const { select } = setupSupabaseMock();
    mocks.getAccountToken.mockResolvedValue(null);
    const { GET } = await import("@/app/api/personality/route");

    for (const unowned of ["999999", "org:999999:acme"]) {
      const res = await GET(makeScopedRequest(unowned));
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "Account not found" });
    }

    expect(mocks.cacheGet).not.toHaveBeenCalled();
    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });

  it("isolates linked, combined, and org: insight caches from the primary Supabase row", async () => {
    const userId = nextUserId();
    const { select, upsert } = setupSupabaseMock();
    const { GET } = await import("@/app/api/personality/route");

    for (const scope of [
      "linked-42",
      "combined",
      `org:${PRIMARY_GITHUB_ID}:acme-corp`,
    ]) {
      vi.clearAllMocks();
      mocks.resolveAppUser.mockResolvedValue({ id: userId });
      mocks.getAccountToken.mockResolvedValue("linked-token");
      mocks.cacheGet.mockResolvedValue(null);
      mocks.metrics.mockResolvedValue([
        { data: { "2026-10-01": 2 }, total: 2 },
        { open: 0, merged: 2, avgReviewHours: 6 },
        { current: 2, longest: 5, totalActiveDays: 10 },
        { repos: [{ name: "acme-corp/web", commits: 2 }] },
      ]);

      const res = await GET(makeScopedRequest(scope));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.cached).toBe(false);

      expect(select).not.toHaveBeenCalled();
      expect(upsert).not.toHaveBeenCalled();
      // Must NOT pass an 86_400s memory TTL override to cacheGet, which would pin 10m fallbacks for 24h.
      expect(mocks.cacheGet).toHaveBeenCalledWith(
        expect.stringContaining(`metrics:${userId}:insights:`)
      );
      expect(mocks.cacheSet).toHaveBeenCalledWith(
        expect.stringContaining(`accountId=${encodeURIComponent(scope)}`),
        body.data,
        expect.any(Number)
      );
      expect(
        new URL(mocks.metrics.mock.calls[0]?.[0].url).searchParams.get("accountId")
      ).toBe(scope);
    }
  });

  it("keys scoped personality caches by locale and preserves fallback reports", async () => {
    const userId = nextUserId();
    mocks.resolveAppUser.mockResolvedValue({ id: userId });
    setupSupabaseMock();

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(
      makeScopedRequest("combined", {
        cookie: "next-auth.session-token=tok; devtrack-locale=hi",
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.locale).toBe("hi");
    expect(mocks.cacheGet).toHaveBeenCalledWith(
      expect.stringContaining("locale=hi")
    );
    expect(mocks.cacheSet).toHaveBeenCalledWith(
      expect.stringContaining("locale=hi"),
      body.data,
      expect.any(Number)
    );
  });

  it("returns cached scoped insight without loading metrics or reading the primary row", async () => {
    const userId = nextUserId();
    mocks.resolveAppUser.mockResolvedValue({ id: userId });
    const { select, upsert } = setupSupabaseMock();
    const cachedPayload = {
      archetype: "The Test Builder",
      tagline: "Scoped report",
      description: "Org scoped cache",
      strengths: [],
      funFact: "Test",
      source: "fallback",
      locale: "en",
      timeZone: "UTC",
    };
    mocks.cacheGet.mockResolvedValueOnce(cachedPayload);

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(
      makeScopedRequest(`org:${PRIMARY_GITHUB_ID}:acme-corp`)
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: cachedPayload, cached: true });
    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("treats explicit primary githubId (even with surrounding whitespace) as sharing the primary Supabase row", async () => {
    const cachedPrimary = {
      archetype: "Primary",
      tagline: "Primary report",
      description: "Cached primary report",
      strengths: [],
      funFact: "Test",
      source: "fallback",
      locale: "en",
      timeZone: "UTC",
    };
    setupSupabaseMock(cachedPrimary);

    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(makeScopedRequest(`  ${PRIMARY_GITHUB_ID}  `));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: cachedPrimary, cached: true });
    expect(mocks.cacheGet).not.toHaveBeenCalled();
    expect(mocks.getAccountToken).not.toHaveBeenCalled();
  });

  it("propagates upstream 400 and 401 statuses from the metric loader", async () => {
    setupSupabaseMock();
    const { InsightMetricsUnavailableError } =
      await import("@/lib/insight-metrics");
    mocks.metrics
      .mockRejectedValueOnce(
        new InsightMetricsUnavailableError(
          Response.json({ error: "Invalid organization" }, { status: 400 })
        )
      )
      .mockRejectedValueOnce(
        new InsightMetricsUnavailableError(
          Response.json({ error: "Unauthorized" }, { status: 401 })
        )
      );

    const { GET } = await import("@/app/api/personality/route");
    expect((await GET(makeScopedRequest("combined"))).status).toBe(400);
    expect((await GET(makeScopedRequest("combined"))).status).toBe(401);
  });

  it("propagates 429 + Retry-After and 404 when upstream insight metrics fail", async () => {
    setupSupabaseMock();
    const { InsightMetricsUnavailableError } =
      await import("@/lib/insight-metrics");
    mocks.metrics
      .mockRejectedValueOnce(
        new InsightMetricsUnavailableError(
          Response.json(
            { error: "Rate limited" },
            { status: 429, headers: { "Retry-After": "120" } }
          )
        )
      )
      .mockRejectedValueOnce(
        new InsightMetricsUnavailableError(
          Response.json({ error: "Account not found" }, { status: 404 })
        )
      );

    const { GET } = await import("@/app/api/personality/route");
    const rateLimitedRes = await GET(makeScopedRequest("combined"));
    expect(rateLimitedRes.status).toBe(429);
    expect(rateLimitedRes.headers.get("retry-after")).toBe("120");

    const notFoundRes = await GET(makeScopedRequest("combined"));
    expect(notFoundRes.status).toBe(404);
    expect(mocks.cacheSet).not.toHaveBeenCalled();
  });
});
