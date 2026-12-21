import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
const metrics = vi.hoisted(() => ({
  contributions: vi.fn(),
  prs: vi.fn(),
  streak: vi.fn(),
  repos: vi.fn(),
}));
const consumers = vi.hoisted(() => ({
  resolveAppUser: vi.fn(),
  groq: vi.fn(),
  upsert: vi.fn(),
}));
vi.mock("@/app/api/metrics/contributions/route", () => ({
  GET: metrics.contributions,
}));
vi.mock("@/app/api/metrics/prs/route", () => ({ GET: metrics.prs }));
vi.mock("@/app/api/metrics/streak/route", () => ({ GET: metrics.streak }));
vi.mock("@/app/api/metrics/repos/route", () => ({ GET: metrics.repos }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: vi
    .fn()
    .mockResolvedValue({ githubId: "1", githubLogin: "alice" }),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: consumers.resolveAppUser,
}));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: consumers.groq }));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: vi.fn().mockResolvedValue(null),
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: vi.fn().mockReturnValue(null),
  upstashRateLimitFixedWindow: vi.fn(),
  upstashRateLimitRefund: vi.fn(),
}));
vi.mock("@/lib/supabase", () => {
  const cacheLookup = {
    eq: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
  };
  return {
    supabaseAdmin: {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue(cacheLookup),
        upsert: consumers.upsert,
      }),
    },
  };
});
import {
  loadInsightMetrics,
  InsightMetricsUnavailableError,
} from "@/lib/insight-metrics";
const request = (path = "/api/ai-insights") =>
  new Request(`https://devtrack.example${path}`, {
    headers: { cookie: "next-auth.session-token=dummy" },
  });
beforeEach(() => {
  vi.clearAllMocks();
  metrics.contributions.mockResolvedValue(
    Response.json({ data: {}, total: 0 })
  );
  metrics.prs.mockResolvedValue(Response.json({ open: 0, merged: 0 }));
  metrics.streak.mockResolvedValue(Response.json({ current: 0, longest: 0 }));
  metrics.repos.mockResolvedValue(Response.json({ repos: [] }));
});
it("calls authenticated handlers in-process and accepts valid zero activity", async () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  await expect(loadInsightMetrics(request())).resolves.toHaveLength(4);
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(
    metrics.contributions.mock.calls[0][0].headers.get("cookie")
  ).toContain("session-token");
  fetchSpy.mockRestore();
});
it.each([{}, { data: {}, total: 2, complete: false }])(
  "rejects missing or partial metrics %#",
  async (body) => {
    metrics.contributions.mockResolvedValue(Response.json(body));
    await expect(loadInsightMetrics(request())).rejects.toBeInstanceOf(
      InsightMetricsUnavailableError
    );
  }
);
const sampledPullRequests = {
  open: 97,
  merged: 3,
  summary: { sampled: true },
};

it("rejects sampled authored PR metrics even when the counts are present", async () => {
  metrics.prs.mockResolvedValue(Response.json(sampledPullRequests));

  await expect(loadInsightMetrics(request())).rejects.toMatchObject({
    response: { status: 503 },
  });
});

it.each([
  ["complete authored metrics", { summary: { sampled: false } }],
  ["no sampling metadata", {}],
  [
    "only reviews sampled",
    { summary: { sampled: false, reviews: { sampled: true } } },
  ],
])("accepts PR metrics with %s", async (_name, metadata) => {
  const payload = { open: 97, merged: 15, ...metadata };
  metrics.prs.mockResolvedValue(Response.json(payload));

  const [, prs] = await loadInsightMetrics(request());

  expect(prs).toEqual(payload);
});

describe("AI consumers of sampled authored PR metrics", () => {
  beforeEach(() => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    consumers.groq.mockResolvedValue(Response.json({ choices: [] }));
    consumers.upsert.mockResolvedValue({ error: null });
    metrics.prs.mockResolvedValue(Response.json(sampledPullRequests));
  });

  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["/api/ai-insights", () => import("@/app/api/ai-insights/route")],
    ["/api/personality", () => import("@/app/api/personality/route")],
  ])(
    "%s rejects sampled metrics without invoking Groq or caching a report",
    async (path, loadRoute) => {
      consumers.resolveAppUser.mockResolvedValue({ id: path });
      const { GET } = await loadRoute();

      const response = await GET(request(path));

      expect(response.status).toBe(503);
      expect(response.headers.has("Retry-After")).toBe(false);
      expect(consumers.groq).not.toHaveBeenCalled();
      expect(consumers.upsert).not.toHaveBeenCalled();
    }
  );
});

it("preserves upstream cooldown metadata", async () => {
  metrics.prs.mockResolvedValue(
    Response.json(
      { error: "quota" },
      { status: 429, headers: { "Retry-After": "90" } }
    )
  );
  try {
    await loadInsightMetrics(request());
    throw Error("Unexpected success");
  } catch (error) {
    expect(error).toBeInstanceOf(InsightMetricsUnavailableError);
    expect(
      (error as InsightMetricsUnavailableError).response.headers.get(
        "retry-after"
      )
    ).toBe("90");
  }
});
it("asks the day- and hour-bucketed handlers for the caller's time zone", async () => {
  await loadInsightMetrics(request(), { timeZone: "Asia/Kolkata" });
  const contributionsUrl = new URL(metrics.contributions.mock.calls[0][0].url);
  const streakUrl = new URL(metrics.streak.mock.calls[0][0].url);
  expect(contributionsUrl.searchParams.get("timezone")).toBe("Asia/Kolkata");
  expect(contributionsUrl.searchParams.get("days")).toBe("90");
  expect(streakUrl.searchParams.get("timezone")).toBe("Asia/Kolkata");
});
it("leaves the time zone off when none is given", async () => {
  await loadInsightMetrics(request());
  const contributionsUrl = new URL(metrics.contributions.mock.calls[0][0].url);
  const streakUrl = new URL(metrics.streak.mock.calls[0][0].url);
  expect(contributionsUrl.searchParams.has("timezone")).toBe(false);
  expect(streakUrl.searchParams.has("timezone")).toBe(false);
});

it.each(["linked-42", "combined", "org:123:acme-corp"])(
  "forwards accountId=%s to all four metric handlers",
  async (accountId) => {
    const req = new Request(
      `https://devtrack.example/api/ai-insights?type=weekly_summary&accountId=${encodeURIComponent(accountId)}`,
      { headers: { cookie: "next-auth.session-token=dummy" } }
    );
    await loadInsightMetrics(req);

    expect(
      new URL(metrics.contributions.mock.calls[0][0].url).searchParams.get(
        "accountId"
      )
    ).toBe(accountId);
    const params = new URL(metrics.prs.mock.calls[0][0].url).searchParams;

    expect(params.get("accountId")).toBe(accountId);
    expect(params.get("view")).toBe("merges");
    expect(params.get("range")).toBe("30d");
    expect(
      new URL(metrics.streak.mock.calls[0][0].url).searchParams.get("accountId")
    ).toBe(accountId);
    expect(
      new URL(metrics.repos.mock.calls[0][0].url).searchParams.get("accountId")
    ).toBe(accountId);
  }
);

it("omits accountId from metric sub-requests when absent or whitespace", async () => {
  const req = new Request(
    "https://devtrack.example/api/ai-insights?accountId=%20%20",
    { headers: { cookie: "next-auth.session-token=dummy" } }
  );
  await loadInsightMetrics(req);

  for (const spy of [
    metrics.contributions,
    metrics.prs,
    metrics.streak,
    metrics.repos,
  ]) {
    const subUrl = new URL(spy.mock.calls[0][0].url);
    expect(subUrl.searchParams.has("accountId")).toBe(false);
  }
});
