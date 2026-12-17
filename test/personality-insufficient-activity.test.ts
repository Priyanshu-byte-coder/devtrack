import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MIN_PERSONALITY_ACTIVE_DAYS,
  MIN_PERSONALITY_COMMITS,
} from "@/lib/personality-analysis";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  upsert: vi.fn(),
  metrics: vi.fn(),
  groq: vi.fn(),
  quota: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.quota,
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groq }));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));
vi.mock("@/lib/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["eq", "gte", "order", "limit"]) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: null, error: null });
  return {
    supabaseAdmin: {
      from: () => ({ select: () => chain, upsert: mocks.upsert }),
    },
  };
});

const AI_REPORT = JSON.stringify({
  archetype: "The Test Pilot",
  tagline: "Ships on Fridays.",
  description: "A description.",
  strengths: ["a", "b", "c"],
  funFact: "A fact.",
});

let n = 0;

function metricsWithCommits(data: Record<string, number>) {
  return [
    { data, days: 90, timeBlocks: { morning: 0, afternoon: 0, evening: 0 } },
    { open: 0, merged: 0, avgReviewHours: 0 },
    { current: 0, longest: 0, totalActiveDays: 0 },
    { repos: [] },
  ];
}

async function run(query = "") {
  const { GET } = await import("@/app/api/personality/route");
  return GET(new Request(`http://localhost/api/personality${query}`));
}

describe("GET /api/personality — not enough activity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-key");
    n += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "a",
    });
    // Unique user per test so the in-memory rate limiter never interferes.
    mocks.resolveAppUser.mockResolvedValue({ id: `quiet-user-${n}` });
    mocks.quota.mockResolvedValue(null);
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.groq.mockResolvedValue(
      Response.json({ choices: [{ message: { content: AI_REPORT } }] })
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns no report for a user with no commits in the window", async () => {
    mocks.metrics.mockResolvedValue(metricsWithCommits({}));
    const res = await run();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      data: null,
      insufficientActivity: true,
      minimum: {
        commits: MIN_PERSONALITY_COMMITS,
        activeDays: MIN_PERSONALITY_ACTIVE_DAYS,
      },
      cached: false,
    });
  });

  it("does not call Groq, charge AI quota or store a report", async () => {
    mocks.metrics.mockResolvedValue(metricsWithCommits({}));
    await run();

    expect(mocks.groq).not.toHaveBeenCalled();
    expect(mocks.quota).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("does the same on Regenerate", async () => {
    mocks.metrics.mockResolvedValue(metricsWithCommits({}));
    const body = await (await run("?refresh=true")).json();

    expect(body.insufficientActivity).toBe(true);
    expect(mocks.groq).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("treats a single commit as not enough", async () => {
    mocks.metrics.mockResolvedValue(metricsWithCommits({ "2026-11-01": 1 }));
    const body = await (await run()).json();

    expect(body.insufficientActivity).toBe(true);
    expect(mocks.groq).not.toHaveBeenCalled();
  });

  it("generates the report once the minimum is reached", async () => {
    mocks.metrics.mockResolvedValue(
      metricsWithCommits({
        "2026-11-01": 4,
        "2026-11-02": 3,
        "2026-11-03": 3,
      })
    );
    const body = await (await run()).json();

    expect(body.insufficientActivity).toBeUndefined();
    expect(body.data.archetype).toBe("The Test Pilot");
    expect(mocks.groq).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });
});
