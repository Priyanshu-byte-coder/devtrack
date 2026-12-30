import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseQueryStub } from "./supabase-query-stub";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  metrics: vi.fn(),
  groq: vi.fn(),
  quota: vi.fn(),
  refund: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/ai-prompts", () => ({
  weeklyProductivityPrompt: () => ({ system: "system", data: "data" }),
}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.quota,
  refundAiQuota: mocks.refund,
}));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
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

declare global {
  // eslint-disable-next-line no-var
  var metricsMemoryCache:
    Map<string, { value: unknown; expiresAt: number }> | undefined;
}

const METRICS = [
  { data: {} },
  { open: 0, merged: 0 },
  { current: 0, longest: 0, totalActiveDays: 0 },
  { repos: [] },
];
let n = 0;

function cacheMiss() {
  const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  const chain = {
    eq: () => chain,
    gte: () => chain,
    order: () => chain,
    limit: () => ({ maybeSingle }),
  };
  mocks.supabaseFrom.mockImplementation((table: string) =>
    table === "users"
      ? supabaseQueryStub({ data: null, error: null })
      : {
          select: () => chain,
          upsert: vi.fn().mockResolvedValue({ error: null }),
        }
  );
}

async function run() {
  const { GET } = await import("@/app/api/ai-insights/route");
  return GET(
    new Request("http://localhost/api/ai-insights?type=weekly_summary")
  );
}

async function metricsError(status: number) {
  const { InsightMetricsUnavailableError } =
    await import("@/lib/insight-metrics");
  const Err = InsightMetricsUnavailableError as unknown as new (
    response?: Response
  ) => Error;
  return new Err(new Response(null, { status }));
}

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.metricsMemoryCache?.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  vi.stubEnv("GROQ_API_KEY", "test-key");
  n += 1;
  mocks.getServerSession.mockResolvedValue({
    githubId: `gh-${n}`,
    githubLogin: "a",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: `quota-refund-user-${n}` });
  mocks.metrics.mockResolvedValue(METRICS);
  mocks.quota.mockResolvedValue(null);
  cacheMiss();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/ai-insights — AI quota refund", () => {
  it("keeps the unit when Groq returns a summary", async () => {
    mocks.groq.mockResolvedValue(
      Response.json({ choices: [{ message: { content: "Nice week." } }] })
    );
    const body = await (await run()).json();

    expect(body.data.aiSummary).toBe("Nice week.");
    expect(mocks.refund).not.toHaveBeenCalled();
  });

  it("refunds the unit when Groq answers with an error", async () => {
    mocks.groq.mockResolvedValue(new Response("upstream", { status: 500 }));
    const body = await (await run()).json();

    expect(body.data.aiSummary).toBeNull();
    expect(mocks.refund).toHaveBeenCalledTimes(1);
    expect(mocks.refund).toHaveBeenCalledWith(`gh-${n}`);
  });

  it("refunds the unit when the Groq call times out", async () => {
    mocks.groq.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    await run();

    expect(mocks.refund).toHaveBeenCalledTimes(1);
    expect(mocks.refund).toHaveBeenCalledWith(`gh-${n}`);
  });

  it("refunds the unit when Groq returns an empty reply", async () => {
    mocks.groq.mockResolvedValue(
      Response.json({ choices: [{ message: { content: "   " } }] })
    );
    const body = await (await run()).json();

    expect(body.data.aiSummary).toBeNull();
    expect(mocks.refund).toHaveBeenCalledTimes(1);
  });

  it("keeps the unit when Groq returns a non-empty truncated reply with no complete sentence", async () => {
    mocks.groq.mockResolvedValue(
      Response.json({
        choices: [
          {
            finish_reason: "length",
            message: { content: "Strong week with 14 commits across" },
          },
        ],
      })
    );
    const body = await (await run()).json();

    expect(body.data.aiSummary).toBeNull();
    expect(mocks.refund).not.toHaveBeenCalled();
  });

  it("refunds nothing when the quota check refused, since nothing was charged", async () => {
    mocks.quota.mockResolvedValue(
      Response.json({ error: "AI usage limit reached" }, { status: 429 })
    );
    await run();

    expect(mocks.groq).not.toHaveBeenCalled();
    expect(mocks.refund).not.toHaveBeenCalled();
  });
});

describe("GET /api/ai-insights — hourly limit when metrics fail", () => {
  it("does not spend the hourly limit on a 503 from metrics", async () => {
    const unavailable = await metricsError(503);
    mocks.metrics.mockRejectedValue(unavailable);
    // Twice the hourly limit of 5: each failure must give its unit back.
    for (let i = 0; i < 10; i++) expect((await run()).status).toBe(503);

    mocks.metrics.mockResolvedValue(METRICS);
    mocks.groq.mockResolvedValue(
      Response.json({ choices: [{ message: { content: "Back." } }] })
    );
    expect((await run()).status).toBe(200);
  });

  it("still counts a 404 against the hourly limit", async () => {
    const notFound = await metricsError(404);
    mocks.metrics.mockRejectedValue(notFound);
    for (let i = 0; i < 5; i++) expect((await run()).status).toBe(404);

    expect((await run()).status).toBe(429);
  });
});
