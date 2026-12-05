// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  getAccountToken: vi.fn(),
  supabaseFrom: vi.fn(),
  metrics: vi.fn(),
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
  weeklyProductivityPrompt: vi.fn().mockReturnValue("prompt"),
}));
vi.mock("@/lib/ai-mentor", () => ({
  analyzePatterns: vi.fn().mockReturnValue([]),
  computeTrends: vi.fn().mockReturnValue({ direction: "up", percentage: 10 }),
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
  type = "weekly_summary"
): Request {
  const params = new URLSearchParams({ type });
  if (accountId !== undefined) params.set("accountId", accountId);
  return new Request(`http://localhost/api/ai-insights?${params.toString()}`, {
    headers: { cookie: "next-auth.session-token=tok" },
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

  mocks.supabaseFrom.mockReturnValue({ select, upsert });
  return { select, upsert };
}

describe("GET /api/ai-insights — account and org scoping", () => {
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

  it("returns 400 on malformed org: accountId before touching cache or metrics", async () => {
    const { select } = setupSupabaseMock();
    const { GET } = await import("@/app/api/ai-insights/route");

    for (const bad of ["org:", "org:123:", "org::acme", "org:combined:acme"]) {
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

  it("returns 404 when linked accountId is not owned by the authenticated user", async () => {
    const { select } = setupSupabaseMock();
    mocks.getAccountToken.mockResolvedValueOnce(null);
    const { GET } = await import("@/app/api/ai-insights/route");

    const res = await GET(makeScopedRequest("999999"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Account not found" });
    expect(mocks.cacheGet).not.toHaveBeenCalled();
    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });

  it("isolates linked, combined, and org: insight caches from the primary Supabase row", async () => {
    const userId = nextUserId();
    mocks.resolveAppUser.mockResolvedValue({ id: userId });
    const { select, upsert } = setupSupabaseMock();
    const { GET } = await import("@/app/api/ai-insights/route");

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
      expect(mocks.cacheGet).toHaveBeenCalledWith(
        expect.stringContaining(`metrics:${userId}:insights:`),
        86_400
      );
      expect(mocks.cacheSet).toHaveBeenCalledWith(
        expect.stringContaining(`accountId=${encodeURIComponent(scope)}`),
        body.data,
        86_400
      );
      expect(
        new URL(mocks.metrics.mock.calls[0]?.[0].url).searchParams.get(
          "accountId"
        )
      ).toBe(scope);
    }
  });

  it("returns cached scoped insight on hit without calling metrics or touching Supabase", async () => {
    const userId = nextUserId();
    mocks.resolveAppUser.mockResolvedValue({ id: userId });
    const { select, upsert } = setupSupabaseMock();
    const cachedPayload = {
      insights: [],
      trend: { direction: "up", percentage: 22 },
      aiSummary: "Org cached summary",
      generatedAt: "2026-10-01T00:00:00.000Z",
    };
    mocks.cacheGet.mockResolvedValueOnce(cachedPayload);

    const { GET } = await import("@/app/api/ai-insights/route");
    const res = await GET(
      makeScopedRequest(`org:${PRIMARY_GITHUB_ID}:acme-corp`)
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: cachedPayload, cached: true });
    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("treats explicit primary githubId as sharing the primary Supabase row", async () => {
    const cachedPrimary = {
      insights: [],
      trend: { direction: "up", percentage: 7 },
      aiSummary: "Primary row summary",
      generatedAt: "2026-10-01T00:00:00.000Z",
    };
    setupSupabaseMock(cachedPrimary);

    const { GET } = await import("@/app/api/ai-insights/route");
    const res = await GET(makeScopedRequest(PRIMARY_GITHUB_ID));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: cachedPrimary, cached: true });
    expect(mocks.cacheGet).not.toHaveBeenCalled();
    expect(mocks.getAccountToken).not.toHaveBeenCalled();
  });

  it("propagates 429 and Retry-After headers when upstream insight metrics are rate-limited", async () => {
    setupSupabaseMock();
    const { InsightMetricsUnavailableError } =
      await import("@/lib/insight-metrics");
    mocks.metrics.mockRejectedValueOnce(
      new InsightMetricsUnavailableError(
        Response.json(
          { error: "Rate limited" },
          { status: 429, headers: { "Retry-After": "120" } }
        )
      )
    );

    const { GET } = await import("@/app/api/ai-insights/route");
    const res = await GET(makeScopedRequest("combined"));

    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("120");
  });
});
