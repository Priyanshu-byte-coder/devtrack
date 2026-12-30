import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  upsert: vi.fn(),
  groqChatCompletion: vi.fn(),
  metrics: vi.fn(),
}));

declare global {
  // eslint-disable-next-line no-var
  var metricsMemoryCache:
    Map<string, { value: unknown; expiresAt: number }> | undefined;
}

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: vi.fn().mockResolvedValue(null),
  refundAiQuota: vi.fn(),
}));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groqChatCompletion }));
vi.mock("@/lib/ai-prompts", () => ({
  weeklyProductivityPrompt: vi
    .fn()
    .mockReturnValue({ system: "system", data: "data" }),
}));
vi.mock("@/lib/ai-mentor", () => ({
  analyzePatterns: vi.fn().mockReturnValue([]),
  computeTrends: vi.fn().mockReturnValue({ direction: "up", percentage: 5 }),
}));
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));

const DAY_MS = 24 * 60 * 60 * 1000;
const FALLBACK_TTL_MS = 10 * 60 * 1000;
let counter = 0;
const request = (query = "type=weekly_summary") =>
  new Request(`http://localhost/api/ai-insights?${query}`, {
    headers: { cookie: "next-auth.session-token=tok" },
  });
const groqReply = (content: string, finish_reason: string) =>
  Response.json({ choices: [{ message: { content }, finish_reason }] });

async function summaryFor(content: string, finish_reason: string) {
  mocks.groqChatCompletion.mockResolvedValue(groqReply(content, finish_reason));
  const { GET } = await import("@/app/api/ai-insights/route");
  const body = await (await GET(request())).json();
  return body.data.aiSummary;
}

function setupStatefulSupabase() {
  let storedRow: {
    content: unknown;
    generated_at: string;
    expires_at: string;
  } | null = null;

  const upsert = vi.fn(
    async (row: {
      content: unknown;
      generated_at: string;
      expires_at: string;
    }) => {
      storedRow = row;
      return { error: null };
    }
  );
  const maybeSingle = vi.fn(async () => {
    if (storedRow && Date.parse(storedRow.expires_at) >= Date.now()) {
      return { data: storedRow, error: null };
    }
    return { data: null, error: null };
  });
  const chain: Record<string, unknown> = { maybeSingle };
  for (const m of ["eq", "gte", "order", "limit"]) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  mocks.supabaseFrom.mockReturnValue({
    select: vi.fn().mockReturnValue(chain),
    upsert,
  });
  return { upsert };
}

describe("GET /api/ai-insights — Groq summary cut off at max_tokens", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.metricsMemoryCache?.clear();
    process.env.GROQ_API_KEY = "test-key";
    counter += 1;
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "alice",
    });
    // Unique user per test so the in-memory rate limiter never interferes.
    mocks.resolveAppUser.mockResolvedValue({ id: `trunc-user-${counter}` });
    mocks.metrics.mockResolvedValue([
      { data: {}, total: 0 },
      { open: 0, merged: 0 },
      { current: 0, longest: 0, totalActiveDays: 0 },
      { repos: [] },
    ]);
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
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete process.env.GROQ_API_KEY;
  });

  it("keeps and caches a complete summary for 24 hours", async () => {
    expect(await summaryFor("You shipped a lot. Keep going!", "stop")).toBe(
      "You shipped a lot. Keep going!"
    );
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          aiSummary: "You shipped a lot. Keep going!",
        }),
      }),
      expect.any(Object)
    );
    const [row] = mocks.upsert.mock.calls[0] as [
      { generated_at: string; expires_at: string },
    ];
    expect(Date.parse(row.expires_at) - Date.parse(row.generated_at)).toBe(
      DAY_MS
    );
  });

  it("drops the unfinished sentence and caches the truncated summary in ai_insights for 10 minutes", async () => {
    const summary = await summaryFor(
      "Great work keeping a 6-day streak. Your trend is up, and the quick 1.6",
      "length"
    );
    expect(summary).toBe("Great work keeping a 6-day streak.");
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    const [row] = mocks.upsert.mock.calls[0] as [
      {
        content: { aiSummary: unknown };
        generated_at: string;
        expires_at: string;
      },
    ];
    expect(row.content.aiSummary).toBe("Great work keeping a 6-day streak.");
    expect(Date.parse(row.expires_at) - Date.parse(row.generated_at)).toBe(
      FALLBACK_TTL_MS
    );
  });

  it("does not display or cache an unfinished sentence after a formatted initialism", async () => {
    const summary = await summaryFor(
      "Activity rose. The **9 a.m.** spike was driven by",
      "length"
    );
    expect(summary).toBe("Activity rose.");
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({ aiSummary: "Activity rose." }),
      }),
      expect.any(Object)
    );
  });

  it("returns no AI summary when nothing complete is left and caches the null fallback for 10 minutes", async () => {
    expect(await summaryFor("", "length")).toBeNull();
    expect(
      await summaryFor("Your trend is up and the quick 1.6", "length")
    ).toBeNull();
    expect(mocks.upsert).toHaveBeenCalledTimes(2);
    for (const [row] of mocks.upsert.mock.calls as Array<
      [
        {
          content: { aiSummary: unknown };
          generated_at: string;
          expires_at: string;
        },
      ]
    >) {
      expect(row.content.aiSummary).toBeNull();
      expect(Date.parse(row.expires_at) - Date.parse(row.generated_at)).toBe(
        FALLBACK_TTL_MS
      );
    }
  });

  it("reuses a fallback-cached truncated summary from Supabase ai_insights for 10 minutes before retrying Groq", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T00:00:00.000Z"));

    const { upsert } = setupStatefulSupabase();
    mocks.groqChatCompletion
      .mockResolvedValueOnce(
        groqReply(
          "Great work keeping a 6-day streak. Your trend is up",
          "length"
        )
      )
      .mockResolvedValueOnce(
        groqReply("Complete weekly summary. Keep it up!", "stop")
      );

    const { GET } = await import("@/app/api/ai-insights/route");

    const first = await (await GET(request())).json();
    expect(first.cached).toBe(false);
    expect(first.data.aiSummary).toBe("Great work keeping a 6-day streak.");
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1);
    const [firstRow] = upsert.mock.calls[0] as [
      { generated_at: string; expires_at: string },
    ];
    expect(
      Date.parse(firstRow.expires_at) - Date.parse(firstRow.generated_at)
    ).toBe(FALLBACK_TTL_MS);

    vi.advanceTimersByTime(5 * 60 * 1000);
    const second = await (await GET(request())).json();
    expect(second.cached).toBe(true);
    expect(second.data.aiSummary).toBe("Great work keeping a 6-day streak.");
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5 * 60 * 1000 + 1);
    const third = await (await GET(request())).json();
    expect(third.cached).toBe(false);
    expect(third.data.aiSummary).toBe("Complete weekly summary. Keep it up!");
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(2);
    const [secondRow] = upsert.mock.calls[1] as [
      { generated_at: string; expires_at: string },
    ];
    expect(
      Date.parse(secondRow.expires_at) - Date.parse(secondRow.generated_at)
    ).toBe(DAY_MS);

    const fourth = await (await GET(request())).json();
    expect(fourth.cached).toBe(true);
    expect(fourth.data.aiSummary).toBe("Complete weekly summary. Keep it up!");
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(2);
  });

  it("reuses a fallback-cached truncated summary from scoped metrics-cache for 10 minutes before retrying Groq", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T00:00:00.000Z"));

    mocks.groqChatCompletion
      .mockResolvedValueOnce(
        groqReply(
          "Great work keeping a 6-day streak. Your trend is up",
          "length"
        )
      )
      .mockResolvedValueOnce(
        groqReply("Complete combined summary. Keep it up!", "stop")
      );

    const { GET } = await import("@/app/api/ai-insights/route");

    const first = await (
      await GET(request("type=weekly_summary&accountId=combined"))
    ).json();
    expect(first.cached).toBe(false);
    expect(first.data.aiSummary).toBe("Great work keeping a 6-day streak.");
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1);
    const firstEntry = Array.from(
      globalThis.metricsMemoryCache?.entries() ?? []
    ).find(([key]) => key.includes(":insights:"));
    expect(firstEntry?.[1].expiresAt).toBe(Date.now() + FALLBACK_TTL_MS);

    vi.advanceTimersByTime(5 * 60 * 1000);
    const second = await (
      await GET(request("type=weekly_summary&accountId=combined"))
    ).json();
    expect(second.cached).toBe(true);
    expect(second.data.aiSummary).toBe("Great work keeping a 6-day streak.");
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5 * 60 * 1000 + 1);
    const third = await (
      await GET(request("type=weekly_summary&accountId=combined"))
    ).json();
    expect(third.cached).toBe(false);
    expect(third.data.aiSummary).toBe("Complete combined summary. Keep it up!");
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(2);
    const secondEntry = Array.from(
      globalThis.metricsMemoryCache?.entries() ?? []
    ).find(([key]) => key.includes(":insights:"));
    expect(secondEntry?.[1].expiresAt).toBe(Date.now() + DAY_MS);

    const fourth = await (
      await GET(request("type=weekly_summary&accountId=combined"))
    ).json();
    expect(fourth.cached).toBe(true);
    expect(fourth.data.aiSummary).toBe(
      "Complete combined summary. Keep it up!"
    );
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(2);
  });

  it("caches with the 10-minute fallback TTL when two concurrent requests share a truncated reply", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T00:00:00.000Z"));

    const { upsert } = setupStatefulSupabase();
    let release!: (res: Response) => void;
    mocks.groqChatCompletion
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            release = resolve;
          })
      )
      .mockResolvedValueOnce(
        groqReply("Complete summary after retry.", "stop")
      );

    const { GET } = await import("@/app/api/ai-insights/route");

    const reqA = GET(request()).then((r) => r.json());
    const reqB = GET(request()).then((r) => r.json());
    await vi.waitFor(() =>
      expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1)
    );
    release(
      groqReply("Great work keeping a 6-day streak. Your trend is up", "length")
    );

    const [a, b] = await Promise.all([reqA, reqB]);
    expect(a.data.aiSummary).toBe("Great work keeping a 6-day streak.");
    expect(b.data.aiSummary).toBe("Great work keeping a 6-day streak.");
    expect(upsert).toHaveBeenCalled();
    for (const [row] of upsert.mock.calls as Array<
      [{ generated_at: string; expires_at: string }]
    >) {
      expect(Date.parse(row.expires_at) - Date.parse(row.generated_at)).toBe(
        FALLBACK_TTL_MS
      );
    }

    const withinWindow = await (await GET(request())).json();
    expect(withinWindow.cached).toBe(true);
    expect(withinWindow.data.aiSummary).toBe(
      "Great work keeping a 6-day streak."
    );
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(FALLBACK_TTL_MS + 1);
    const next = await (await GET(request())).json();
    expect(next.cached).toBe(false);
    expect(next.data.aiSummary).toBe("Complete summary after retry.");
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(2);
    const lastRow = upsert.mock.calls.at(-1)?.[0] as {
      generated_at: string;
      expires_at: string;
    };
    expect(
      Date.parse(lastRow.expires_at) - Date.parse(lastRow.generated_at)
    ).toBe(DAY_MS);
  });
});
