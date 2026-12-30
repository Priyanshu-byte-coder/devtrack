/**
 * An answer written by a fallback model while the preferred model was rate
 * limited (429), failing (5xx) or unreachable is kept in the AI cache for
 * 10 minutes only, not 7 days: identical requests meanwhile reuse it instead
 * of each paying for two calls, and the preferred model is asked again soon
 * after. groq.ts already refuses to remember such a model as the working
 * one; these tests hold the cache to the same rule.
 *
 * A model that is permanently unavailable (retired, blocked) is different:
 * the fallback is the new normal, so its answers are stored as before.
 *
 * Unlike the other route tests, `@/lib/groq` is not mocked here. The real
 * model fallback runs against a fake Groq API.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  githubRequest: vi.fn(),
  metrics: vi.fn(),
  quota: vi.fn(),
  /** Where AI usage records go (src/lib/ai-usage.ts). */
  loggerInfo: vi.fn(),
  /** Every ai_insights row a route writes (the 24h outer cache). */
  rows: [] as {
    insight_type: string;
    generated_at: string;
    expires_at: string;
  }[],
}));

vi.mock("@sentry/nextjs", () => ({ logger: { info: mocks.loggerInfo } }));
vi.mock("@/lib/server-session", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: () => true,
  upstashRateLimitFixedWindow: async () => ({ allowed: true }),
  upstashRateLimitRefund: async () => {},
}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.quota,
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: async (githubId: string) => ({ id: `user-${githubId}` }),
}));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));
// The 24h ai_insights row is never read back, so every visit reaches the
// input-keyed AI cache, which is what most of these tests observe. Rows are
// recorded so the outer cache's lifetime can be checked too.
vi.mock("@/lib/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "gte", "order", "limit"])
    chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: null, error: null });
  chain.upsert = async (row: (typeof mocks.rows)[number]) => {
    mocks.rows.push(row);
    return { error: null };
  };
  return { supabaseAdmin: { from: () => chain } };
});

declare global {
  // eslint-disable-next-line no-var
  var metricsMemoryCache:
    Map<string, { value: unknown; expiresAt: number }> | undefined;
}

// The first two of groq.ts's candidate models.
const PRIMARY = "openai/gpt-oss-120b";
const SECOND = "openai/gpt-oss-20b";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });

// ── fake GitHub ─────────────────────────────────────────────────────────────

mocks.githubRequest.mockImplementation(async (url: string) => {
  const [, , name, rest] =
    url.match(/repos\/([^/]+)\/([^/]+)(?:\/(\w+))?$/) ?? [];
  if (rest === "readme")
    return json({ content: Buffer.from("# Popular").toString("base64") });
  if (rest === "languages") return json({ TypeScript: 1000 });
  return json({
    name,
    description: "A popular library",
    topics: [],
    stargazers_count: 42,
    private: false,
    visibility: "public",
  });
});

// ── fake Groq API ───────────────────────────────────────────────────────────

type Failure = 404 | 429 | 503 | "network";
/** How the preferred model answers; every other model answers normally. */
let primaryFails: Failure | null;
/** When set, every model fails like this. */
let allFail: Failure | null;
let finishReason: string | undefined;
let delayMs: number;

const failure = (kind: Failure): Response => {
  if (kind === "network") throw new TypeError("fetch failed");
  if (kind === 404)
    return json(
      { error: { code: "model_not_found", message: "does not exist" } },
      404
    );
  return json({ error: { message: "try again later" } }, kind);
};

const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body)) as {
    model: string;
    messages: { content: string }[];
  };
  if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  if (allFail) return failure(allFail);
  if (body.model === PRIMARY && primaryFails) return failure(primaryFails);

  const prompt = body.messages.map((m) => m.content).join("\n");
  const content = prompt.includes("archetype")
    ? JSON.stringify({
        archetype: `The ${body.model} Builder`,
        tagline: "t",
        description: "d",
        strengths: ["s"],
        funFact: "f",
      })
    : `Written by ${body.model}.`;
  return json({
    model: body.model,
    choices: [{ message: { content }, finish_reason: finishReason ?? "stop" }],
  });
});
vi.stubGlobal("fetch", fetchMock);

const groqCalls = () => fetchMock.mock.calls.length;

const MINUTE = 60 * 1000;
/** How long the last ai_insights row of this type is kept. */
const outerTtl = (type: string) => {
  const row = mocks.rows.filter((r) => r.insight_type === type).at(-1);
  if (!row) throw new Error(`no ${type} row written`);
  return Date.parse(row.expires_at) - Date.parse(row.generated_at);
};

// ── routes, loaded fresh so groq.ts forgets its working model ───────────────

let tutor: (req: NextRequest) => Promise<Response>;
let personality: (req: Request) => Promise<Response>;
let mentor: (req: Request) => Promise<Response>;

function as(login: string) {
  mocks.session.mockResolvedValue({
    githubId: login,
    githubLogin: login,
    accessToken: `token-${login}`,
    user: { email: `${login}@example.com` },
  });
}

/** What the Tutor page asks for when a repo is opened. */
async function analyze(login: string): Promise<Response> {
  as(login);
  return tutor(
    new NextRequest("http://localhost/api/project-tutor", {
      method: "POST",
      body: JSON.stringify({
        repoUrl: "https://github.com/acme/popular",
        action: "analyze",
      }),
    })
  );
}
const analysisFor = async (login: string) =>
  (await (await analyze(login)).json()).analysis as string;

const visit = (route: (req: Request) => Promise<Response>, path: string) =>
  route(
    new Request(`http://localhost${path}`, {
      headers: { cookie: "next-auth.session-token=tok" },
    })
  );

/** Moves the clock on (only Date: real timers keep running). */
const later = (minutes: number) =>
  vi.setSystemTime(Date.now() + minutes * MINUTE);

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-12T10:00:00Z"));
  vi.resetModules();
  globalThis.metricsMemoryCache?.clear();
  fetchMock.mockClear();
  mocks.loggerInfo.mockClear();
  mocks.quota.mockReset().mockResolvedValue(null);
  mocks.rows.length = 0;
  vi.stubEnv("GROQ_API_KEY", "test-key");
  vi.stubEnv("GROQ_MODEL", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  primaryFails = null;
  allFail = null;
  finishReason = undefined;
  delayMs = 0;
  mocks.metrics.mockResolvedValue([
    // Enough activity for Personality to ask the model at all.
    {
      data: {
        "2026-12-01": 8,
        "2026-12-02": 6,
        "2026-12-03": 7,
        "2026-12-04": 5,
        "2026-12-07": 9,
        "2026-12-08": 5,
      },
      timeBlocks: { night: 40 },
    },
    { open: 1, merged: 4, avgReviewHours: 24 },
    { current: 2, longest: 9, totalActiveDays: 6, activeDays90d: 6 },
    { repos: [{ name: "devtrack", commits: 40 }] },
  ]);
  ({ POST: tutor } = await import("@/app/api/project-tutor/route"));
  ({ GET: personality } = await import("@/app/api/personality/route"));
  ({ GET: mentor } = await import("@/app/api/ai-insights/route"));
});

// ── Project Tutor: one stored answer is shared by every player ──────────────

describe("Project Tutor analysis (shared across players)", () => {
  it("stores an answer from the preferred model, so the next player costs no call", async () => {
    expect(await analysisFor("alice")).toBe(`Written by ${PRIMARY}.`);
    expect(groqCalls()).toBe(1);

    expect(await analysisFor("bob")).toBe(`Written by ${PRIMARY}.`);
    expect(groqCalls()).toBe(1);
  });

  it.each([
    [429, "rate limited"],
    [503, "failing"],
    ["network", "unreachable"],
  ] as const)(
    "shares a fallback answer for 10 minutes while the preferred model is %s (%s), then asks it again",
    async (kind: Failure, _state: string) => {
      primaryFails = kind;
      // The player gets the stand-in model's answer...
      expect(await analysisFor("alice")).toBe(`Written by ${SECOND}.`);
      expect(groqCalls()).toBe(2);

      // ...and so does the next player, without another call.
      later(9);
      expect(await analysisFor("bob")).toBe(`Written by ${SECOND}.`);
      expect(groqCalls()).toBe(2);

      // After 10 minutes the preferred model (back now) is asked again...
      later(2);
      primaryFails = null;
      expect(await analysisFor("carol")).toBe(`Written by ${PRIMARY}.`);
      expect(groqCalls()).toBe(3);

      // ...and its answer is stored for the full 7 days.
      later(60 * 24);
      expect(await analysisFor("dave")).toBe(`Written by ${PRIMARY}.`);
      expect(groqCalls()).toBe(3);
      // AI quota is spent only for the two answers that needed a call.
      expect(mocks.quota).toHaveBeenCalledTimes(2);
    }
  );

  it("during a long rate limit, makes one fallback call per 10 minutes, not one per player", async () => {
    primaryFails = 429;
    for (const [minute, player] of [
      [0, "p1"],
      [3, "p2"],
      [3, "p3"],
      [3, "p4"],
      [3, "p5"],
    ] as const) {
      later(minute);
      expect(await analysisFor(player)).toBe(`Written by ${SECOND}.`);
    }
    // 12 minutes, 5 players: two rounds of (429 + fallback answer).
    expect(groqCalls()).toBe(4);
    expect(mocks.quota).toHaveBeenCalledTimes(2);
  });

  it("stores the fallback answer when the preferred model is gone for good (404)", async () => {
    primaryFails = 404;
    expect(await analysisFor("alice")).toBe(`Written by ${SECOND}.`);
    expect(groqCalls()).toBe(2);

    expect(await analysisFor("bob")).toBe(`Written by ${SECOND}.`);
    expect(groqCalls()).toBe(2);
  });

  it("stores nothing when every model fails, and asks again next time", async () => {
    allFail = 503;
    const res = await analyze("alice");
    expect(res.ok).toBe(false);
    expect(groqCalls()).toBe(3);

    allFail = null;
    expect(await analysisFor("bob")).toBe(`Written by ${PRIMARY}.`);
    expect(groqCalls()).toBe(4);
  });

  it("still does not store a reply cut off at max_tokens", async () => {
    finishReason = "length";
    await analysisFor("alice");
    finishReason = undefined;
    await analysisFor("bob");
    expect(groqCalls()).toBe(2);
  });

  it("two tabs share one fallback call while the preferred model is rate limited", async () => {
    primaryFails = 429;
    delayMs = 20;
    const [a, b] = await Promise.all([
      analysisFor("alice"),
      analysisFor("alice"),
    ]);
    expect(a).toBe(`Written by ${SECOND}.`);
    expect(b).toBe(`Written by ${SECOND}.`);
    // One 429 from the preferred model, one answer from the fallback.
    expect(groqCalls()).toBe(2);

    primaryFails = null;
    later(11);
    expect(await analysisFor("bob")).toBe(`Written by ${PRIMARY}.`);
    expect(groqCalls()).toBe(3);
  });
});

// ── Per-user answers ────────────────────────────────────────────────────────

describe("AI Mentor summary", () => {
  const summary = async () =>
    (await (await visit(mentor, "/api/ai-insights?type=weekly_summary")).json())
      .data.aiSummary as string;

  it("keeps a summary written while the preferred model was rate limited for 10 minutes, in both caches", async () => {
    as("mia");
    primaryFails = 429;
    expect(await summary()).toBe(`Written by ${SECOND}.`);
    expect(groqCalls()).toBe(2);
    expect(outerTtl("weekly_summary")).toBe(10 * MINUTE);

    // Reused from the AI cache, and the 24h row still keeps it 10 minutes.
    later(5);
    primaryFails = null;
    expect(await summary()).toBe(`Written by ${SECOND}.`);
    expect(groqCalls()).toBe(2);
    expect(outerTtl("weekly_summary")).toBe(10 * MINUTE);

    later(6);
    expect(await summary()).toBe(`Written by ${PRIMARY}.`);
    expect(groqCalls()).toBe(3);
    expect(outerTtl("weekly_summary")).toBe(24 * 60 * MINUTE);
  });
});

describe("Personality report", () => {
  it("keeps a report written while the preferred model was failing for 10 minutes, in both caches", async () => {
    as("dana");
    primaryFails = 503;
    const first = await (await visit(personality, "/api/personality")).json();
    expect(first.data.source).toBe("ai");
    expect(first.data.archetype).toBe(`The ${SECOND} Builder`);
    expect(groqCalls()).toBe(2);

    later(5);
    primaryFails = null;
    const reused = await (await visit(personality, "/api/personality")).json();
    expect(reused.data.archetype).toBe(`The ${SECOND} Builder`);
    expect(groqCalls()).toBe(2);
    expect(outerTtl("personality")).toBe(10 * MINUTE);

    later(6);
    const next = await (await visit(personality, "/api/personality")).json();
    expect(next.data.archetype).toBe(`The ${PRIMARY} Builder`);
    expect(groqCalls()).toBe(3);
  });

  it("stores a report from the preferred model as before", async () => {
    as("dana");
    await visit(personality, "/api/personality");
    await visit(personality, "/api/personality");
    expect(groqCalls()).toBe(1);
    expect(outerTtl("personality")).toBe(24 * 60 * MINUTE);
  });

  it.each([429, 503, "network"] as const)(
    "keeps a report written after a %s failure in the 24h row for 10 minutes only",
    async (kind) => {
      as("dana");
      primaryFails = kind;
      const first = await (await visit(personality, "/api/personality")).json();
      expect(first.data.archetype).toBe(`The ${SECOND} Builder`);
      expect(outerTtl("personality")).toBe(10 * MINUTE);
    }
  );

  it("keeps a report from the replacement of a retired model for 24 hours", async () => {
    as("dana");
    primaryFails = 404;
    const first = await (await visit(personality, "/api/personality")).json();
    expect(first.data.archetype).toBe(`The ${SECOND} Builder`);
    expect(outerTtl("personality")).toBe(24 * 60 * MINUTE);

    await visit(personality, "/api/personality");
    expect(groqCalls()).toBe(2); // the 404, then one answer reused
  });

  it("still keeps the rule-based report for 10 minutes when every model fails", async () => {
    as("dana");
    allFail = 503;
    const first = await (await visit(personality, "/api/personality")).json();
    expect(first.data.source).not.toBe("ai");
    expect(outerTtl("personality")).toBe(10 * MINUTE);
  });
});

// ── Usage records: one per call to Groq, under the feature that asked ───────

describe("AI usage records", () => {
  const records = () =>
    mocks.loggerInfo.mock.calls.map(([, { feature, model, outcome }]) => [
      feature,
      model,
      outcome,
    ]);

  it.each([
    ["project_tutor", () => analyze("erin")],
    ["personality", () => visit(personality, "/api/personality")],
    ["ai_mentor", () => visit(mentor, "/api/ai-insights?type=weekly_summary")],
  ])(
    "records the failed call and the fallback's answer under %s",
    async (feature, ask) => {
      as("erin");
      primaryFails = 429;
      expect((await ask()).ok).toBe(true);
      expect(records()).toEqual([
        [feature, PRIMARY, "error"],
        [feature, SECOND, "success"],
      ]);
    }
  );

  it("adds no record when a stored answer is reused, since nothing was called", async () => {
    await analysisFor("alice");
    await analysisFor("bob");
    expect(records()).toEqual([["project_tutor", PRIMARY, "success"]]);
  });
});
