/**
 * Tests for POST /api/ai/weekly-summary (route handler)
 *
 * Coverage
 * --------
 * Authentication    — no session, missing githubId, user not found
 * Rate limiting     — 24-hour rolling window, Retry-After header, boundary
 *                     edge cases, last_ai_summary_at update
 * Input validation  — missing fields, wrong types, invalid trend values,
 *                     null topRepo, float streak
 * AI service call   — success path, service unavailable (503), DB error (500)
 * Security          — API key never in response
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ── Shared test fixture ───────────────────────────────────────────────────────

const VALID_METRICS = {
  commits: { current: 12, previous: 8, delta: 4, trend: "up" as const },
  prs: {
    thisWeek: { opened: 3, merged: 2 },
    lastWeek: { opened: 2, merged: 1 },
  },
  streak: 7,
  topRepo: "owner/devtrack",
  activeDays: { thisWeek: 5, lastWeek: 4 },
};

function makePostRequest(body: unknown): Request {
  return new Request("http://localhost/api/ai/weekly-summary", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseSelect: vi.fn(),
  supabaseUpdateEq: vi.fn(),
  supabaseUpdateEqAgain: vi.fn(),
  supabaseUpdateOr: vi.fn(),
  supabaseUpdateSelect: vi.fn(),
  supabaseUpdateMaybeSingle: vi.fn(),
  generateWeeklySummary: vi.fn(),
  checkAiQuota: vi.fn(),
  refundAiQuota: vi.fn(),
  dispatchActivityAlert: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => task(),
}));
vi.mock("@/lib/webhooks", () => ({
  dispatchActivityAlert: mocks.dispatchActivityAlert,
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: vi.fn(() => ({
      select: mocks.supabaseSelect,
      update: vi.fn(() => ({ eq: mocks.supabaseUpdateEq })),
    })),
  },
}));
vi.mock("@/lib/anthropic", () => ({
  generateWeeklySummary: mocks.generateWeeklySummary,
}));
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: mocks.checkAiQuota,
  refundAiQuota: mocks.refundAiQuota,
}));

function makeClaimUnavailable() {
  mocks.supabaseUpdateMaybeSingle.mockResolvedValue({
    data: null,
    error: null,
  });
}

// ─────────────────────────────────────────────────────────────────────────────

describe("POST /api/ai/weekly-summary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();

    // Defaults: authenticated, user found, first generation, AI available
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-123",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-abc" });
    mocks.supabaseSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: { last_ai_summary_at: null },
          error: null,
        }),
      }),
    });
    mocks.supabaseUpdateEq.mockImplementation(() => ({
      or: mocks.supabaseUpdateOr,
      eq: mocks.supabaseUpdateEqAgain,
    }));
    mocks.supabaseUpdateEqAgain.mockResolvedValue({ error: null });
    mocks.supabaseUpdateOr.mockReturnValue({
      select: mocks.supabaseUpdateSelect,
    });
    mocks.supabaseUpdateSelect.mockReturnValue({
      maybeSingle: mocks.supabaseUpdateMaybeSingle,
    });
    mocks.supabaseUpdateMaybeSingle.mockResolvedValue({
      data: { id: "user-uuid-abc" },
      error: null,
    });
    mocks.generateWeeklySummary.mockResolvedValue(
      "Great week! You merged 2 pull requests and maintained a 7-day streak."
    );
    mocks.checkAiQuota.mockResolvedValue(null);
    mocks.refundAiQuota.mockResolvedValue(undefined);
  });

  // ── Webhooks ────────────────────────────────────────────────────────────────

  it("tells subscribed webhooks that the summary is ready", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));
    const body = await res.json();

    expect(mocks.dispatchActivityAlert).toHaveBeenCalledTimes(1);
    expect(mocks.dispatchActivityAlert).toHaveBeenCalledWith(
      "user-uuid-abc",
      "weekly_summary.ready",
      { summary: body.summary, generatedAt: body.generatedAt }
    );
  });

  it("sends no webhook when no summary was generated", async () => {
    mocks.generateWeeklySummary.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    await POST(makePostRequest(VALID_METRICS));

    expect(mocks.dispatchActivityAlert).not.toHaveBeenCalled();
  });

  // ── Authentication ──────────────────────────────────────────────────────────

  it("returns 401 when no session exists", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toMatch(/unauthorized/i);
  });

  it("returns 401 when session has no githubId", async () => {
    mocks.getServerSession.mockResolvedValue({ githubLogin: "alice" });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(401);
  });

  it("returns 404 when resolveAppUser returns null", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/user not found/i);
  });

  // ── Rate limiting ───────────────────────────────────────────────────────────

  it("returns 429 when last_ai_summary_at is within 24 hours", async () => {
    makeClaimUnavailable();
    const elevenHoursAgo = new Date(
      Date.now() - 11 * 60 * 60 * 1000
    ).toISOString();
    mocks.supabaseSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: { last_ai_summary_at: elevenHoursAgo },
          error: null,
        }),
      }),
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.error).toMatch(/rate limit/i);
    expect(body.rateLimitReset).toBeTruthy();

    const retryAfter = Number(res.headers.get("Retry-After"));
    expect(retryAfter).toBeGreaterThan(0);
  });

  it("allows a request when last_ai_summary_at is just over 24 hours ago", async () => {
    const justOver = new Date(
      Date.now() - 24 * 60 * 60 * 1000 - 500
    ).toISOString();
    mocks.supabaseSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: { last_ai_summary_at: justOver },
          error: null,
        }),
      }),
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
  });

  it("allows a request when last_ai_summary_at is null (first generation)", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
  });

  it("updates last_ai_summary_at after a successful generation", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    await POST(makePostRequest(VALID_METRICS));

    expect(mocks.supabaseUpdateEq).toHaveBeenCalledWith("id", "user-uuid-abc");
    expect(mocks.supabaseUpdateOr).toHaveBeenCalledWith(
      expect.stringMatching(
        /^last_ai_summary_at\.is\.null,last_ai_summary_at\.lte\./
      )
    );
  });

  it("releases the claimed window when AI returns null (503)", async () => {
    mocks.generateWeeklySummary.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    await POST(makePostRequest(VALID_METRICS));

    expect(mocks.supabaseUpdateEqAgain).toHaveBeenCalledWith(
      "last_ai_summary_at",
      expect.any(String)
    );
  });

  it("Retry-After for an 11-hour-old request is approximately 46800 seconds", async () => {
    makeClaimUnavailable();
    const elevenHoursAgo = new Date(
      Date.now() - 11 * 60 * 60 * 1000
    ).toISOString();
    mocks.supabaseSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: { last_ai_summary_at: elevenHoursAgo },
          error: null,
        }),
      }),
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(429);
    const retryAfter = Number(res.headers.get("Retry-After"));
    // 13 hours remaining ≈ 46800 seconds
    expect(retryAfter).toBeGreaterThan(46_700);
    expect(retryAfter).toBeLessThanOrEqual(46_801);
  });

  // ── Input validation ────────────────────────────────────────────────────────

  it("rejects oversized request bodies before claiming quota or calling AI", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(
      makePostRequest({ ...VALID_METRICS, topRepo: "x".repeat(9000) })
    );

    expect(res.status).toBe(413);
    expect(mocks.supabaseUpdateEq).not.toHaveBeenCalled();
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("returns 400 for a non-JSON body", async () => {
    const req = new Request("http://localhost/api/ai/weekly-summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not-json{{{",
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(req);

    expect(res.status).toBe(400);
  });

  it("returns 400 when commits field is missing", async () => {
    const { commits: _c, ...noCommits } = VALID_METRICS;

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(noCommits));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/commits/i);
  });

  it("returns 400 when commits.current is negative", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(
      makePostRequest({
        ...VALID_METRICS,
        commits: { current: -1, previous: 0, delta: -1, trend: "down" },
      })
    );

    expect(res.status).toBe(400);
  });

  it("returns 400 when commits.trend is an invalid value", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(
      makePostRequest({
        ...VALID_METRICS,
        commits: { ...VALID_METRICS.commits, trend: "sideways" },
      })
    );

    expect(res.status).toBe(400);
  });

  it("returns 400 when prs field is missing", async () => {
    const { prs: _p, ...noPrs } = VALID_METRICS;

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(noPrs));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/prs/i);
  });

  it("returns 400 when streak is a float", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest({ ...VALID_METRICS, streak: 7.5 }));

    expect(res.status).toBe(400);
  });

  it("returns 400 when topRepo is a number instead of string or null", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest({ ...VALID_METRICS, topRepo: 42 }));

    expect(res.status).toBe(400);
  });

  it("accepts topRepo: null (user with no notable repo this week)", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(
      makePostRequest({ ...VALID_METRICS, topRepo: null })
    );

    expect(res.status).toBe(200);
  });

  it("returns 400 when activeDays field is missing", async () => {
    const { activeDays: _a, ...noActiveDays } = VALID_METRICS;

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(noActiveDays));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/activeDays/i);
  });

  // ── Success path ────────────────────────────────────────────────────────────

  it.each([0, 8, 2.5, "3"])(
    "returns 400 when daysIntoWeek is %s",
    async (daysIntoWeek) => {
      const { POST } = await import("@/app/api/ai/weekly-summary/route");
      const res = await POST(
        makePostRequest({ ...VALID_METRICS, daysIntoWeek })
      );

      expect(res.status).toBe(400);
      expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
    }
  );

  it("passes daysIntoWeek to the AI so it knows the week is not over", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const metrics = { ...VALID_METRICS, daysIntoWeek: 1 };
    const res = await POST(makePostRequest(metrics));

    expect(res.status).toBe(200);
    expect(mocks.generateWeeklySummary).toHaveBeenCalledWith(metrics, {
      locale: "en",
      onAnswer: expect.any(Function),
    });
  });

  it("returns 200 with summary, generatedAt, and rateLimitReset on success", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.summary).toBe("string");
    expect(body.summary.length).toBeGreaterThan(0);
    expect(body.generatedAt).toBeTruthy();
    expect(body.rateLimitReset).toBeTruthy();
  });

  it("generates the summary in the language the user picked for the UI", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const req = new Request("http://localhost/api/ai/weekly-summary", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: "devtrack-locale=es",
      },
      body: JSON.stringify(VALID_METRICS),
    });

    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(mocks.generateWeeklySummary).toHaveBeenCalledWith(VALID_METRICS, {
      locale: "es",
      onAnswer: expect.any(Function),
    });
  });

  it("generates the summary in English when no language is set", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    await POST(makePostRequest(VALID_METRICS));

    expect(mocks.generateWeeklySummary).toHaveBeenCalledWith(VALID_METRICS, {
      locale: "en",
      onAnswer: expect.any(Function),
    });
  });

  it("rateLimitReset is approximately 24 hours in the future", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const before = Date.now();
    const res = await POST(makePostRequest(VALID_METRICS));
    const after = Date.now();

    const body = await res.json();
    const resetMs = new Date(body.rateLimitReset).getTime();

    expect(resetMs).toBeGreaterThanOrEqual(before + 24 * 60 * 60 * 1000 - 100);
    expect(resetMs).toBeLessThanOrEqual(after + 24 * 60 * 60 * 1000 + 100);
  });

  // ── Error paths ─────────────────────────────────────────────────────────────

  it("returns 503 when AI service returns null", async () => {
    mocks.generateWeeklySummary.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toMatch(/unavailable/i);
  });

  it("returns 500 when Supabase fails to read the user row", async () => {
    makeClaimUnavailable();
    mocks.supabaseSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: null,
          error: { message: "connection refused" },
        }),
      }),
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(500);
  });

  it("returns 500 without calling AI when the atomic rate-limit claim fails", async () => {
    mocks.supabaseUpdateMaybeSingle.mockResolvedValue({
      data: null,
      error: { message: "write failed" },
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(500);
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  // ── Shared AI quota ─────────────────────────────────────────────────────────

  it("charges the shared AI quota for the signed-in GitHub user before generating", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
    expect(mocks.checkAiQuota).toHaveBeenCalledTimes(1);
    expect(mocks.checkAiQuota).toHaveBeenCalledWith("gh-123");
    expect(mocks.generateWeeklySummary).toHaveBeenCalledTimes(1);
  });

  it("returns the quota response and skips generation when the shared quota is exhausted", async () => {
    mocks.checkAiQuota.mockResolvedValue(
      Response.json(
        { error: "AI usage limit reached. Please try again later." },
        { status: 429, headers: { "Retry-After": "1200" } }
      )
    );

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("1200");
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("gives the 24h claim back when the shared quota refuses the request", async () => {
    mocks.checkAiQuota.mockResolvedValue(
      Response.json({ error: "AI usage limit reached" }, { status: 429 })
    );

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    await POST(makePostRequest(VALID_METRICS));

    const claimed = mocks.supabaseUpdateOr.mock.calls.length;
    expect(claimed).toBe(1);
    // Released by user id, then only if the stored timestamp is still ours.
    expect(mocks.supabaseUpdateEq).toHaveBeenCalledTimes(2);
    expect(mocks.supabaseUpdateEq).toHaveBeenLastCalledWith(
      "id",
      "user-uuid-abc"
    );
    expect(mocks.supabaseUpdateEqAgain).toHaveBeenCalledWith(
      "last_ai_summary_at",
      expect.any(String)
    );
  });

  it("passes through a 503 from the quota store without generating", async () => {
    mocks.checkAiQuota.mockResolvedValue(
      Response.json(
        { error: "AI quota storage is unavailable" },
        { status: 503 }
      )
    );

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(503);
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("does not spend shared quota on a request the 24h window already refuses", async () => {
    makeClaimUnavailable();
    const tenHoursAgo = new Date(
      Date.now() - 10 * 60 * 60 * 1000
    ).toISOString();
    mocks.supabaseSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: { last_ai_summary_at: tenHoursAgo },
          error: null,
        }),
      }),
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(429);
    expect(mocks.checkAiQuota).not.toHaveBeenCalled();
  });

  it("charges the shared quota on every attempt, including failed generations that release the 24h window", async () => {
    mocks.generateWeeklySummary.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const first = await POST(makePostRequest(VALID_METRICS));
    const second = await POST(makePostRequest(VALID_METRICS));

    expect(first.status).toBe(503);
    expect(second.status).toBe(503);
    expect(mocks.checkAiQuota).toHaveBeenCalledTimes(2);
  });

  it("gives the hourly AI quota back when the AI returns no summary", async () => {
    mocks.generateWeeklySummary.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(503);
    expect(mocks.checkAiQuota).toHaveBeenCalledTimes(1);
    expect(mocks.refundAiQuota).toHaveBeenCalledTimes(1);
    expect(mocks.refundAiQuota).toHaveBeenCalledWith("gh-123");
  });

  it("gives the hourly AI quota back when generation throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.generateWeeklySummary.mockRejectedValue(new Error("network down"));

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(503);
    expect(mocks.refundAiQuota).toHaveBeenCalledTimes(1);
    expect(mocks.refundAiQuota).toHaveBeenCalledWith("gh-123");
  });

  it("keeps the hourly AI quota spent when Anthropic replied but the reply was unusable", async () => {
    // e.g. the reply was cut off at max_tokens, refused or empty: the call was
    // billed, so refunding it would let a user retry paid calls without limit.
    mocks.generateWeeklySummary.mockImplementation(
      async (_metrics: unknown, options?: { onAnswer?: () => void }) => {
        options?.onAnswer?.();
        return null;
      }
    );

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(503);
    expect(mocks.refundAiQuota).not.toHaveBeenCalled();
  });

  it("still gives the 24h window back when a reply was unusable", async () => {
    mocks.generateWeeklySummary.mockImplementation(
      async (_metrics: unknown, options?: { onAnswer?: () => void }) => {
        options?.onAnswer?.();
        return null;
      }
    );

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    await POST(makePostRequest(VALID_METRICS));

    expect(mocks.supabaseUpdateEqAgain).toHaveBeenCalledWith(
      "last_ai_summary_at",
      expect.any(String)
    );
  });

  it("keeps the hourly AI quota spent when a summary was delivered", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
    expect(mocks.refundAiQuota).not.toHaveBeenCalled();
  });

  it("refunds nothing when the shared quota refused the request", async () => {
    mocks.checkAiQuota.mockResolvedValue(
      Response.json({ error: "AI usage limit reached" }, { status: 429 })
    );

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(429);
    expect(mocks.refundAiQuota).not.toHaveBeenCalled();
  });

  // ── Security ────────────────────────────────────────────────────────────────

  it("never includes ANTHROPIC_API_KEY in any response body", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-super-secret");

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));
    const text = await res.text();

    expect(text).not.toContain("sk-ant-super-secret");
  });

  it("never includes ANTHROPIC_API_KEY in the 429 response body", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-super-secret");
    makeClaimUnavailable();

    const tenHoursAgo = new Date(
      Date.now() - 10 * 60 * 60 * 1000
    ).toISOString();
    mocks.supabaseSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: { last_ai_summary_at: tenHoursAgo },
          error: null,
        }),
      }),
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));
    const text = await res.text();

    expect(text).not.toContain("sk-ant-super-secret");
  });

  it("allows only one concurrent request to claim the generation window", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    mocks.supabaseUpdateMaybeSingle
      .mockResolvedValueOnce({ data: { id: "user-uuid-abc" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    mocks.supabaseSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: { last_ai_summary_at: "2026-01-01T00:00:00.000Z" },
          error: null,
        }),
      }),
    });

    try {
      const { POST } = await import("@/app/api/ai/weekly-summary/route");
      const responses = await Promise.all([
        POST(makePostRequest(VALID_METRICS)),
        POST(makePostRequest(VALID_METRICS)),
      ]);

      // The refused request can't know yet whether the other generation will
      // succeed, so it is told to retry shortly rather than wait 24h.
      expect(responses.map((response) => response.status).sort()).toEqual([
        200, 409,
      ]);
      expect(mocks.generateWeeklySummary).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  // ── Concurrent generations (#4469) ──────────────────────────────────────────

  function storedClaim(lastAiSummaryAt: string | null) {
    mocks.supabaseSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: { last_ai_summary_at: lastAiSummaryAt },
          error: null,
        }),
      }),
    });
  }

  it("answers 409 with a short Retry-After, not a 24h cooldown, while another generation may still be running", async () => {
    makeClaimUnavailable();
    storedClaim(new Date(Date.now() - 10_000).toISOString());

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toMatch(/already being generated/i);
    expect(body.rateLimitReset).toBeUndefined();
    const retryAfter = Number(res.headers.get("Retry-After"));
    expect(retryAfter).toBeGreaterThanOrEqual(49);
    expect(retryAfter).toBeLessThanOrEqual(50);
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
    expect(mocks.checkAiQuota).not.toHaveBeenCalled();
  });

  it("answers the 24h 429 once the other claim is old enough to have finished", async () => {
    makeClaimUnavailable();
    storedClaim(new Date(Date.now() - 61_000).toISOString());

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(429);
    expect((await res.json()).rateLimitReset).toBeTruthy();
  });

  it("claims the window again when the other request gave it back before the read, instead of answering 500", async () => {
    mocks.supabaseUpdateMaybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { id: "user-uuid-abc" }, error: null });
    storedClaim(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
    expect((await res.json()).summary).toBeTruthy();
    expect(mocks.supabaseUpdateOr).toHaveBeenCalledTimes(2);
    expect(mocks.generateWeeklySummary).toHaveBeenCalledTimes(1);
  });

  it("answers 409 when a third request takes the window it was given back first", async () => {
    makeClaimUnavailable();
    storedClaim(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(409);
    expect(Number(res.headers.get("Retry-After"))).toBe(60);
    expect(mocks.supabaseUpdateOr).toHaveBeenCalledTimes(2);
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("answers 500 when the second claim attempt fails", async () => {
    mocks.supabaseUpdateMaybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({
        data: null,
        error: { message: "write failed" },
      });
    storedClaim(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(500);
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("lets a request generate after the concurrent one fails and gives the window back", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    // First request claims and fails; the second is refused while it runs,
    // then claims the released window on its retry.
    mocks.supabaseUpdateMaybeSingle
      .mockResolvedValueOnce({ data: { id: "user-uuid-abc" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { id: "user-uuid-abc" }, error: null });
    storedClaim("2026-01-01T00:00:00.000Z");
    mocks.generateWeeklySummary
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce("Second try worked.");

    try {
      const { POST } = await import("@/app/api/ai/weekly-summary/route");
      const [first, second] = await Promise.all([
        POST(makePostRequest(VALID_METRICS)),
        POST(makePostRequest(VALID_METRICS)),
      ]);
      expect(first.status).toBe(503);
      expect(second.status).toBe(409);
      expect(Number(second.headers.get("Retry-After"))).toBeLessThanOrEqual(60);

      // The failed request released its claim, so the client's retry succeeds.
      storedClaim(null);
      const retry = await POST(makePostRequest(VALID_METRICS));
      expect(retry.status).toBe(200);
      expect((await retry.json()).summary).toBe("Second try worked.");
    } finally {
      vi.useRealTimers();
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Rate-limit window math — pure unit tests (no external dependencies)
// ─────────────────────────────────────────────────────────────────────────────

describe("Rate limit window calculation", () => {
  it("request made 23 h 59 m after last generation is blocked", () => {
    const lastAt = Date.now() - (23 * 60 + 59) * 60_000;
    const elapsed = Date.now() - lastAt;
    const RATE_LIMIT_MS = 24 * 60 * 60 * 1000;
    expect(elapsed < RATE_LIMIT_MS).toBe(true);
  });

  it("request made just over 24 h after last generation is allowed", () => {
    const lastAt = Date.now() - 24 * 60 * 60 * 1000 - 1;
    const elapsed = Date.now() - lastAt;
    const RATE_LIMIT_MS = 24 * 60 * 60 * 1000;
    expect(elapsed < RATE_LIMIT_MS).toBe(false);
  });

  it("Retry-After for a 13-hour-old request is approximately 39600 seconds", () => {
    const lastAt = Date.now() - 13 * 60 * 60 * 1000;
    const RATE_LIMIT_MS = 24 * 60 * 60 * 1000;
    const elapsed = Date.now() - lastAt;
    const remaining = RATE_LIMIT_MS - elapsed;
    const retryAfter = Math.ceil(remaining / 1000);
    expect(retryAfter).toBeGreaterThanOrEqual(39_599);
    expect(retryAfter).toBeLessThanOrEqual(39_601);
  });
});
