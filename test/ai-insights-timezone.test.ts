import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

// GET /api/ai-insights buckets the streak and the 90-day daily commit counts
// on the developer's clock, not UTC (#4901).

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  metrics: vi.fn(),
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
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));

let userCounter = 0;

function request(query = "") {
  return new Request(
    `http://localhost/api/ai-insights?type=weekly_summary${query}`,
    { headers: { cookie: "next-auth.session-token=tok" } }
  );
}

/** No cached insight; `users.timezone` holds `savedTimeZone`. */
function stubTables(savedTimeZone: string | null = null) {
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const aiInsights = supabaseQueryStub({ data: null, error: null });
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

describe("GET /api/ai-insights — time zone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "");
    userCounter += 1;
    // A fresh user per test keeps the in-memory rate limiter from spilling over.
    mocks.resolveAppUser.mockResolvedValue({ id: `user-tz-${userCounter}` });
    mocks.getServerSession.mockResolvedValue({
      githubId: "42",
      githubLogin: "alice",
    });
    mocks.metrics.mockResolvedValue([
      { data: { "2026-12-01": 3 }, total: 3 },
      { open: 1, merged: 2, avgReviewHours: 30 },
      { current: 2, longest: 6, activeDays90d: 9 },
      { repos: [{ name: "devtrack", commits: 3 }] },
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("loads metrics in the browser's time zone", async () => {
    stubTables();
    const { GET } = await import("@/app/api/ai-insights/route");

    const res = await GET(request("&timezone=Asia%2FKolkata"));

    expect(res.status).toBe(200);
    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "Asia/Kolkata",
    });
  });

  it("prefers the time zone saved in settings over the browser's", async () => {
    stubTables("America/New_York");
    const { GET } = await import("@/app/api/ai-insights/route");

    await GET(request("&timezone=Asia%2FKolkata"));

    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "America/New_York",
    });
  });

  it("includes local-today contributions in the trend near midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T20:00:00Z"));
    stubTables("Asia/Kolkata");
    mocks.metrics.mockResolvedValue([
      { data: { "2026-10-20": 1, "2026-12-16": 1 }, total: 2 },
      { open: 0, merged: 0, avgReviewHours: 0 },
      { current: 1, longest: 1, activeDays90d: 2 },
      { repos: [] },
    ]);
    const { GET } = await import("@/app/api/ai-insights/route");

    const res = await GET(request());

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      data: { trend: { direction: "up", percentage: 0 } },
    });
  });

  it("uses the browser's time zone when the saved one is the UTC default", async () => {
    stubTables("UTC");
    const { GET } = await import("@/app/api/ai-insights/route");

    await GET(request("&timezone=Asia%2FKolkata"));

    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "Asia/Kolkata",
    });
  });

  it("falls back to UTC when no time zone is known", async () => {
    stubTables();
    const { GET } = await import("@/app/api/ai-insights/route");

    await GET(request());

    expect(mocks.metrics).toHaveBeenCalledWith(expect.anything(), {
      timeZone: "UTC",
    });
  });

  it("rejects an invalid time zone before loading metrics", async () => {
    const { upsert } = stubTables();
    const { GET } = await import("@/app/api/ai-insights/route");

    const res = await GET(request("&timezone=Mars%2FOlympus"));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid timezone" });
    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });
});
