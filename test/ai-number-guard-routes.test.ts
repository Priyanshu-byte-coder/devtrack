import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Runs the real personality and AI Mentor routes with the model mocked, so
// each test controls what "the AI" wrote and checks what the user is shown
// and what is cached.
const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  metrics: vi.fn(),
  upsert: vi.fn(),
  groq: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));
vi.mock("@/lib/ai-quota", () => ({ checkAiQuota: async () => null }));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
vi.mock("@/lib/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["eq", "gte", "order", "limit"])
    chain[m] = vi.fn().mockReturnValue(chain);
  chain.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  return {
    supabaseAdmin: {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue(chain),
        upsert: mocks.upsert,
      }),
    },
  };
});

// 214 commits over 41 active days, 9 merged and 2 open PRs merging in
// 1.6 days (38 h), current streak 5, longest 12.
const METRICS = [
  {
    data: { "2026-11-01": 120, "2026-11-02": 94 },
    total: 214,
    timeBlocks: { morning: 10, afternoon: 30, evening: 40, night: 134 },
  },
  { open: 2, merged: 9, avgReviewHours: 38 },
  { current: 5, longest: 12, totalActiveDays: 41 },
  { repos: [{ name: "devtrack", commits: 214 }] },
];

function modelWrites(content: string) {
  mocks.groq.mockResolvedValue(
    Response.json({ choices: [{ message: { content } }] })
  );
}

/** How long the last cached row lives, in minutes. */
function minutesCached(): number {
  const row = mocks.upsert.mock.calls.at(-1)![0];
  return (new Date(row.expires_at).getTime() - Date.now()) / 60_000;
}

let user = 0;
const request = (path: string) =>
  new Request(`http://localhost${path}`, {
    headers: { cookie: "next-auth.session-token=tok" },
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("GROQ_API_KEY", "test-key");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.getServerSession.mockResolvedValue({ githubId: "1", githubLogin: "a" });
  // A new user per request keeps the in-memory rate limiters out of the way.
  mocks.resolveAppUser.mockImplementation(async () => ({
    id: `user-${++user}`,
  }));
  mocks.metrics.mockResolvedValue(METRICS);
  mocks.upsert.mockResolvedValue({ error: null });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/personality: numbers must come from the user's data", () => {
  async function personality() {
    const { GET } = await import("@/app/api/personality/route");
    const res = await GET(request("/api/personality?refresh=true"));
    return (await res.json()).data;
  }

  async function ruleBasedReport() {
    vi.stubEnv("GROQ_API_KEY", "");
    const report = await personality();
    vi.stubEnv("GROQ_API_KEY", "test-key");
    return report;
  }

  it("swaps fields that quote invented numbers for the rule-based text", async () => {
    const fallback = await ruleBasedReport();
    modelWrites(
      JSON.stringify({
        archetype: "The Midnight Architect",
        tagline: "You ship when the world sleeps.",
        description:
          "214 commits over 41 active days, with a 12-day streak on devtrack.",
        strengths: ["9 merged PRs", "Top 1% of night owls", "Deep focus"],
        funFact: "1,000 late-night commits and counting.",
      })
    );

    const report = await personality();

    expect(report).toMatchObject({
      source: "ai",
      archetype: "The Midnight Architect",
      tagline: "You ship when the world sleeps.",
      description:
        "214 commits over 41 active days, with a 12-day streak on devtrack.",
      strengths: ["9 merged PRs", "Deep focus"],
      funFact: fallback.funFact,
    });
    // What is cached (and later downloaded as the PNG card) is the same.
    expect(mocks.upsert.mock.calls.at(-1)![0].content).toMatchObject({
      funFact: fallback.funFact,
      strengths: ["9 merged PRs", "Deep focus"],
    });
  });

  it("keeps the rule-based report when every field is invented", async () => {
    const fallback = await ruleBasedReport();
    modelWrites(
      JSON.stringify({
        archetype: "The 10x Night Engineer",
        tagline: "Top 1% of committers.",
        description: "You've kept a 100-day streak alive.",
        strengths: ["Ships 25 pull requests a month"],
        funFact: "Your reviews catch 3x more bugs.",
      })
    );

    expect(await personality()).toEqual(fallback);
    // Treated like a failed AI call: cached briefly, so it is retried soon.
    expect(minutesCached()).toBeLessThanOrEqual(10);
  });
});

describe("GET /api/ai-insights: numbers must come from the user's data", () => {
  async function mentorSummary() {
    const { GET } = await import("@/app/api/ai-insights/route");
    const res = await GET(request("/api/ai-insights?type=weekly_summary"));
    return (await res.json()).data.aiSummary;
  }

  it("drops a summary with an invented figure and caches the drop briefly", async () => {
    modelWrites(
      "Great week! You cut your PR review time by 40%. Keep it up by reviewing daily."
    );

    expect(await mentorSummary()).toBeNull();
    expect(mocks.upsert.mock.calls.at(-1)![0].content.aiSummary).toBeNull();
    // Treated like a failed AI call: cached briefly, so it is retried soon.
    expect(minutesCached()).toBeLessThanOrEqual(10);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('"40%"'));
  });

  it("keeps a summary whose numbers all come from the prompt", async () => {
    const summary =
      "You made 214 commits in the last 90 days and merged 9 PRs. A 5-day streak shows momentum. Aim for 2 reviews a day next week.";
    modelWrites(summary);

    expect(await mentorSummary()).toBe(summary);
  });
});
