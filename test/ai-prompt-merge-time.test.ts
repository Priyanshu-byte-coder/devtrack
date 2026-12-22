import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  metrics: vi.fn(),
  weeklyPrompt: vi.fn(),
  personalityPrompt: vi.fn(),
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
vi.mock("@/lib/ai-prompts", () => ({
  weeklyProductivityPrompt: mocks.weeklyPrompt,
  personalityReportPrompt: mocks.personalityPrompt,
}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
// Every query misses the cache, whatever chain of filters the route uses
vi.mock("@/lib/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["eq", "gte", "order", "limit"]) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  return {
    supabaseAdmin: {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue(chain),
        upsert: vi.fn().mockResolvedValue({ error: null }),
      }),
    },
  };
});

let users = 0;

function metrics(prs: {
  open: number;
  merged: number;
  avgReviewHours: number;
}) {
  return [
    {
      // Above the personality activity threshold (10 commits on 3 days),
      // so the personality route still reaches the prompt
      data: { "2026-11-20": 4, "2026-11-25": 3, "2026-12-01": 3 },
      total: 10,
      timeBlocks: { morning: 3, afternoon: 3, evening: 2, night: 2 },
    },
    prs,
    { current: 1, longest: 4, totalActiveDays: 3 },
    { repos: [{ name: "devtrack", commits: 10 }] },
  ];
}

async function call(path: string, prompt: typeof mocks.weeklyPrompt) {
  const { GET } = await import(`@/app/api/${path}/route`);
  const res = await GET(new Request(`http://localhost/api/${path}`));
  expect(res.status).toBe(200);
  expect(prompt).toHaveBeenCalledTimes(1);
  return prompt.mock.calls[0][0];
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.GROQ_API_KEY = "test-key";
  users += 1;
  mocks.getServerSession.mockResolvedValue({
    githubId: "1",
    githubLogin: "alice",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: `prompt-inputs-user-${users}` });
  mocks.weeklyPrompt.mockReturnValue({ system: "system", data: "data" });
  mocks.personalityPrompt.mockReturnValue({ system: "system", data: "data" });
  mocks.groq.mockImplementation(async () =>
    Response.json({ choices: [{ message: { content: "Summary." } }] })
  );
});

afterEach(() => {
  delete process.env.GROQ_API_KEY;
});

describe.each([
  ["ai-insights", mocks.weeklyPrompt],
  ["personality", mocks.personalityPrompt],
])("GET /api/%s: metrics sent to the prompt", (path, prompt) => {
  it.each([
    [2, 2],
    [0, 0],
    [undefined, 3],
  ])("uses the 90-day count (%s) or the legacy total", async (activeDays90d, expected) => {
    const data = metrics({ open: 0, merged: 0, avgReviewHours: 0 });
    Object.assign(data[2], { activeDays90d });
    mocks.metrics.mockResolvedValue(data);

    const inputs = await call(path, prompt);

    expect(inputs.activeDays).toBe(expected);
  });

  it("sends the median merge time in days when PRs were merged", async () => {
    mocks.metrics.mockResolvedValue(
      metrics({ open: 2, merged: 3, avgReviewHours: 36 })
    );

    const inputs = await call(path, prompt);

    expect(inputs.prsMerged).toBe(3);
    expect(inputs.medianMergeTimeDays).toBe(1.5);
  });

  it("sends no merge time when no PR was merged", async () => {
    mocks.metrics.mockResolvedValue(
      metrics({ open: 2, merged: 0, avgReviewHours: 0 })
    );

    const inputs = await call(path, prompt);

    expect(inputs.prsMerged).toBe(0);
    expect(inputs.medianMergeTimeDays).toBeNull();
  });
});
