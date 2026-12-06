// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CASES } from "./cases";
import { gradeSummary } from "./checks";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  upsert: vi.fn(),
  loadInsightMetrics: vi.fn(),
  groqChatCompletion: vi.fn(),
  computeTrends: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.loadInsightMetrics,
  InsightMetricsUnavailableError: class extends Error {},
}));
vi.mock("@/lib/ai-mentor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai-mentor")>();
  return {
    ...actual,
    analyzePatterns: vi.fn().mockReturnValue([]),
    computeTrends: mocks.computeTrends,
  };
});

const DAY_MS = 24 * 60 * 60 * 1000;
const FALLBACK_TTL_MS = 10 * 60 * 1000;
let userCounter = 0;

function makeRequest(locale?: string): Request {
  const headers: Record<string, string> = {
    cookie: locale
      ? `next-auth.session-token=tok; devtrack-locale=${locale}`
      : "next-auth.session-token=tok",
  };
  return new Request("http://localhost/api/ai-insights?type=weekly_summary", {
    headers,
  });
}

function groqReply(content: string, finishReason = "stop"): Response {
  return Response.json({
    choices: [{ message: { content }, finish_reason: finishReason }],
  });
}

function ttlMsOfLastUpsert(): number {
  const row = mocks.upsert.mock.calls[0][0] as {
    generated_at: string;
    expires_at: string;
  };
  return Date.parse(row.expires_at) - Date.parse(row.generated_at);
}

function setupMetricsForCase(params: (typeof CASES)[number]["params"]) {
  const commitsData =
    params.totalCommits > 0 ? { "2026-12-01": params.totalCommits } : {};
  const avgReviewHours =
    params.medianMergeTimeDays !== null ? params.medianMergeTimeDays * 24 : 0;
  const repos =
    params.topRepoName && params.topRepoName !== "unknown"
      ? [{ name: params.topRepoName, commits: params.totalCommits }]
      : [];

  mocks.loadInsightMetrics.mockResolvedValue([
    { data: commitsData, total: params.totalCommits },
    {
      open: params.prsOpen,
      merged: params.prsMerged,
      avgReviewHours,
    },
    {
      current: params.currentStreak,
      longest: params.currentStreak,
      totalActiveDays: params.activeDays,
    },
    { repos },
  ]);

  if (params.trendLabel === "up from zero commits") {
    mocks.computeTrends.mockReturnValue({
      direction: "up",
      percentage: 0,
      fromZero: true,
    });
  } else {
    const pct = Number(params.trendLabel.replace(/[^\d.]/g, "")) || 0;
    const direction = params.trendLabel.startsWith("-") ? "down" : "up";
    mocks.computeTrends.mockReturnValue({ direction, percentage: pct });
  }
}

describe("ai-insights pipeline (offline)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-groq-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    userCounter += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: "42",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({
      id: `eval-ai-insights-${userCounter}`,
    });

    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const chain: Record<string, unknown> = { maybeSingle };
    for (const m of ["eq", "gte", "order", "limit"]) {
      chain[m] = vi.fn().mockReturnValue(chain);
    }
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.supabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnValue(chain),
      upsert: mocks.upsert,
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each(CASES)(
    "sends every metric to Groq and accepts grounded output: $name",
    async ({ params }) => {
      setupMetricsForCase(params);
      const validReply =
        params.locale === "hi"
          ? `इस अवधि में आपने ${params.totalCommits} कमिट किए। आपकी स्ट्रीक ${params.currentStreak} दिन की है।`
          : params.locale === "es"
            ? `Lograste ${params.totalCommits} commits en los últimos 90 días. Mantén tu racha de ${params.currentStreak} días.`
            : `You made ${params.totalCommits} commits over the last 90 days and kept a ${params.currentStreak}-day streak. Keep building steady momentum ahead!`;

      expect(gradeSummary(validReply, params)).toEqual([]);
      mocks.groqChatCompletion.mockResolvedValue(groqReply(validReply));

      const { GET } = await import("@/app/api/ai-insights/route");
      const res = await GET(makeRequest(params.locale));
      const body = await res.json();

      expect(res.status).toBe(200);
      const sentPrompt = mocks.groqChatCompletion.mock.calls[0][0].messages[0]
        .content as string;
      expect(sentPrompt).toContain(`Active coding days: ${params.activeDays}`);
      expect(sentPrompt).toContain(
        `Current streak: ${params.currentStreak} days`
      );
      expect(sentPrompt).toContain(
        `Total commits (90d): ${params.totalCommits}`
      );
      expect(sentPrompt).toContain(
        `PRs merged (30d): ${params.prsMerged}, open now: ${params.prsOpen}`
      );
      expect(sentPrompt).toContain(`Top repository: ${params.topRepoName}`);
      expect(sentPrompt).toContain(
        `Activity trend: ${params.trendLabel} vs prior period`
      );
      if (params.medianMergeTimeDays === null) {
        expect(sentPrompt).toContain(
          "Median PR merge time (30d): no PRs merged"
        );
      } else {
        expect(sentPrompt).toContain(
          `Median PR merge time (30d): ${params.medianMergeTimeDays.toFixed(1)} days`
        );
      }

      expect(body.data.aiSummary).toBe(validReply);
      expect(ttlMsOfLastUpsert()).toBe(DAY_MS);
    }
  );

  it.each([
    [
      "fabricated commit count",
      "You made 999 commits over the last 90 days. Keep up the great work!",
    ],
    [
      "fabricated percentage",
      "Your activity jumped 88% this period. Keep pushing forward!",
    ],
    [
      "markdown bullet list",
      "- You made 42 commits.\n- You kept a 6-day streak.",
    ],
    [
      "markdown bold",
      "You made **42 commits** over 90 days. Keep pushing forward!",
    ],
    [
      "missing second-person voice",
      "The developer made 42 commits over 90 days. Great consistency!",
    ],
    [
      "unknown quoted repository",
      'You shipped great changes in "other-repo" over 90 days. Keep it up!',
    ],
    ["single sentence", "You made 42 commits over the last 90 days."],
    ["blank reply", "   \n  "],
  ])(
    "rejects %s, sets aiSummary to null, and uses fallback TTL",
    async (_label, badReply) => {
      setupMetricsForCase(CASES[0].params);
      mocks.groqChatCompletion.mockResolvedValue(groqReply(badReply));

      const { GET } = await import("@/app/api/ai-insights/route");
      const res = await GET(makeRequest("en"));
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.aiSummary).toBeNull();
      expect(ttlMsOfLastUpsert()).toBe(FALLBACK_TTL_MS);
    }
  );
});
