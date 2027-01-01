import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  metrics: vi.fn(),
}));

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
  InsightMetricsUnavailableError: class extends Error {
    response?: Response;
    constructor(response?: Response) {
      super("metrics unavailable");
      this.response = response;
    }
  },
}));

// Fewer than 10 commits and fewer than 3 active days.
const INSUFFICIENT_METRICS = [
  { data: { "2026-12-28": 2 }, days: 90 },
  { open: 0, merged: 0 },
  { current: 1, longest: 1, totalActiveDays: 1 },
  { repos: [], totalRepos: 0, externalRepos: 0 },
];

let n = 0;

async function run() {
  const { GET } = await import("@/app/api/personality/route");
  return GET(new Request("http://localhost/api/personality"));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  // Force the in-memory limiter so the test needs no Upstash.
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  n += 1;
  mocks.getServerSession.mockResolvedValue({
    githubId: `gh-${n}`,
    githubLogin: "a",
  });
  mocks.resolveAppUser.mockResolvedValue({
    id: `personality-refund-user-${n}`,
  });
  mocks.metrics.mockResolvedValue(INSUFFICIENT_METRICS);
  const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  const chain = {
    eq: () => chain,
    gte: () => chain,
    order: () => chain,
    limit: () => ({ maybeSingle }),
    maybeSingle,
  };
  mocks.supabaseFrom.mockImplementation((table: string) =>
    table === "users"
      ? supabaseQueryStub({ data: null, error: null })
      : { select: () => chain }
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/personality — insufficient activity rate limit", () => {
  it("does not consume the hourly quota when activity is insufficient", async () => {
    // Twice the hourly limit of 5: each insufficient-activity response
    // must refund its slot, so none of these may turn into a 429.
    for (let i = 0; i < 10; i++) {
      const res = await run();
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.insufficientActivity).toBe(true);
      expect(body.data).toBeNull();
    }
  });
});
