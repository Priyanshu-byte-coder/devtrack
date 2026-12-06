/**
 * Tests for POST /api/ai/weekly-summary (route handler)
 *
 * Coverage
 * --------
 * Authentication    — no session, missing githubId, user not found
 * Rate limiting     — 24-hour rolling window, Retry-After header, boundary
 *                     edge cases, atomic claim before generation
 * Concurrency       — simulated claim loss (mock returns zero rows)
 * Rollback          — CAS release after a failed generation, release failures
 * Input validation  — missing fields, wrong types, invalid trend values,
 *                     null topRepo, float streak
 * AI service call   — success path, service unavailable (503), DB error (500)
 * Security          — API key never in response
 *
 * Scope note
 * ----------
 * Supabase is mocked here: these tests prove the route's control flow, the
 * query it builds, and how it reacts to each database outcome. They do NOT
 * prove that Postgres serializes concurrent claims — the conditional UPDATE's
 * semantics are exercised against real SQL in scripts/check-database.cjs.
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

const USER_ID = "user-uuid-abc";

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
  /** `select(...).eq(...).single()` — quota pre-check and post-claim re-read. */
  selectSingle: vi.fn(),
  /** `update(...).eq(...).or(...).select()` — the atomic claim. */
  claim: vi.fn(),
  /** `update(...).eq(...).eq(...).select()` — the CAS rollback. */
  release: vi.fn(),
  generateWeeklySummary: vi.fn(),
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
      select: vi.fn(() => ({
        eq: vi.fn(() => ({ single: mocks.selectSingle })),
      })),
      update: vi.fn((payload: Record<string, unknown>) => {
        const filters: { column: string; value: unknown }[] = [];
        const builder = {
          eq(column: string, value: unknown) {
            filters.push({ column, value });
            return builder;
          },
          or(filter: string) {
            return {
              select: vi.fn(() => mocks.claim(payload, filter, [...filters])),
            };
          },
          select: vi.fn(() => mocks.release(payload, [...filters])),
        };
        return builder;
      }),
    })),
  },
}));
vi.mock("@/lib/anthropic", () => ({
  generateWeeklySummary: mocks.generateWeeklySummary,
}));

// ─────────────────────────────────────────────────────────────────────────────

describe("POST /api/ai/weekly-summary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();

    // Defaults: authenticated, user found, first generation, claim won,
    // AI available, rollback applied.
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-123",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: USER_ID });
    mocks.selectSingle.mockResolvedValue({
      data: { last_ai_summary_at: null },
      error: null,
    });
    mocks.claim.mockImplementation(
      async (payload: { last_ai_summary_at: string }) => ({
        data: [{ last_ai_summary_at: payload.last_ai_summary_at }],
        error: null,
      })
    );
    mocks.release.mockResolvedValue({
      data: [{ last_ai_summary_at: null }],
      error: null,
    });
    mocks.generateWeeklySummary.mockResolvedValue(
      "Great week! You merged 2 pull requests and maintained a 7-day streak."
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Value the route asked Postgres to store in this claim. */
  function claimedAtFromMock(): string {
    return (mocks.claim.mock.calls[0][0] as { last_ai_summary_at: string })
      .last_ai_summary_at;
  }

  // ── Authentication ──────────────────────────────────────────────────────────

  it("returns 401 when no session exists", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toMatch(/unauthorized/i);
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it("returns 401 when session has no githubId", async () => {
    mocks.getServerSession.mockResolvedValue({ githubLogin: "alice" });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(401);
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it("returns 404 when resolveAppUser returns null", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/user not found/i);
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  // ── Rate limiting: pre-check fast path ──────────────────────────────────────

  it("returns 429 when last_ai_summary_at is within 24 hours", async () => {
    const elevenHoursAgo = new Date(
      Date.now() - 11 * 60 * 60 * 1000
    ).toISOString();
    mocks.selectSingle.mockResolvedValue({
      data: { last_ai_summary_at: elevenHoursAgo },
      error: null,
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.error).toMatch(/rate limit/i);
    expect(body.rateLimitReset).toBeTruthy();

    const retryAfter = Number(res.headers.get("Retry-After"));
    expect(retryAfter).toBeGreaterThan(0);

    // The pre-check must short-circuit before any claim or generation.
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("allows a request when last_ai_summary_at is just over 24 hours ago", async () => {
    const justOver = new Date(
      Date.now() - 24 * 60 * 60 * 1000 - 500
    ).toISOString();
    mocks.selectSingle.mockResolvedValue({
      data: { last_ai_summary_at: justOver },
      error: null,
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
    expect(mocks.claim).toHaveBeenCalledTimes(1);
  });

  it("allows a request when last_ai_summary_at is null (first generation)", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
    expect(mocks.claim).toHaveBeenCalledTimes(1);
  });

  it("Retry-After for an 11-hour-old request is approximately 46800 seconds", async () => {
    const elevenHoursAgo = new Date(
      Date.now() - 11 * 60 * 60 * 1000
    ).toISOString();
    mocks.selectSingle.mockResolvedValue({
      data: { last_ai_summary_at: elevenHoursAgo },
      error: null,
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(429);
    const retryAfter = Number(res.headers.get("Retry-After"));
    // 13 hours remaining ≈ 46800 seconds
    expect(retryAfter).toBeGreaterThan(46_700);
    expect(retryAfter).toBeLessThanOrEqual(46_801);
  });

  // ── Boundary: exactly 24 hours ──────────────────────────────────────────────

  it("treats exactly 24 hours as available and uses an inclusive cutoff", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T12:00:00.000Z"));
    const exactly24hAgo = "2026-12-04T12:00:00.000Z";
    mocks.selectSingle.mockResolvedValue({
      data: { last_ai_summary_at: exactly24hAgo },
      error: null,
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
    expect(mocks.claim).toHaveBeenCalledTimes(1);
    // `lte` (not `lt`) is what makes the DB agree with the JS pre-check.
    expect(mocks.claim.mock.calls[0][1]).toBe(
      `last_ai_summary_at.is.null,last_ai_summary_at.lte.${exactly24hAgo}`
    );
  });

  it("rejects one millisecond inside the 24-hour boundary", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T12:00:00.000Z"));
    mocks.selectSingle.mockResolvedValue({
      data: { last_ai_summary_at: "2026-12-04T12:00:00.001Z" },
      error: null,
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(429);
    expect(Number(res.headers.get("Retry-After"))).toBe(1);
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  // ── Atomic claim ────────────────────────────────────────────────────────────

  it("claims the quota before calling the AI service", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
    expect(mocks.claim).toHaveBeenCalledTimes(1);

    const [payload, filter, claimFilters] = mocks.claim.mock.calls[0];
    expect(payload).toEqual({
      last_ai_summary_at: claimedAtFromMock(),
    });
    expect(filter).toMatch(
      /^last_ai_summary_at\.is\.null,last_ai_summary_at\.lte\.\d{4}-\d{2}-\d{2}T[\d:.]+Z$/
    );
    expect(claimFilters).toContainEqual({
      column: "id",
      value: USER_ID,
    });
    expect(mocks.claim.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.generateWeeklySummary.mock.invocationCallOrder[0]
    );
  });

  it("returns 500 and does not call the AI service when the claim fails", async () => {
    mocks.claim.mockResolvedValue({
      data: null,
      error: { message: "connection refused" },
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Internal server error");
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("returns 500 when the claim response is not an array", async () => {
    mocks.claim.mockResolvedValue({ data: null, error: null });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Internal server error");
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("returns 500 when the claim updates more than one row", async () => {
    mocks.claim.mockResolvedValue({
      data: [
        { last_ai_summary_at: "2026-12-05T12:00:00.000Z" },
        { last_ai_summary_at: "2026-12-05T12:00:00.000Z" },
      ],
      error: null,
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Internal server error");
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("returns 429 with a refreshed Retry-After when the claim loses the race", async () => {
    mocks.claim.mockResolvedValue({ data: [], error: null });
    mocks.selectSingle
      .mockResolvedValueOnce({
        data: { last_ai_summary_at: null },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          last_ai_summary_at: new Date(
            Date.now() - 3 * 60 * 60 * 1000
          ).toISOString(),
        },
        error: null,
      });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.error).toMatch(/rate limit/i);
    expect(body.rateLimitReset).toBeTruthy();

    // 21 hours remaining ≈ 75600 seconds
    const retryAfter = Number(res.headers.get("Retry-After"));
    expect(retryAfter).toBeGreaterThan(75_590);
    expect(retryAfter).toBeLessThanOrEqual(75_601);

    // The losing request never spends AI credits and never releases the winner.
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("returns 429 when the claim is lost and the re-read fails", async () => {
    mocks.claim.mockResolvedValue({ data: [], error: null });
    mocks.selectSingle
      .mockResolvedValueOnce({
        data: { last_ai_summary_at: null },
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: { message: "read failed" } });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(429);
    // Fallback must never understate the wait.
    expect(Number(res.headers.get("Retry-After"))).toBe(86_400);
    expect(errorSpy).toHaveBeenCalled();
  });

  it("lets exactly one of two concurrent requests claim the quota", async () => {
    // Two requests read the same NULL timestamp, then race for the claim;
    // Postgres would hand the first one the row and return [] to the second.
    mocks.claim
      .mockImplementationOnce(
        async (payload: { last_ai_summary_at: string }) => ({
          data: [{ last_ai_summary_at: payload.last_ai_summary_at }],
          error: null,
        })
      )
      .mockImplementationOnce(async () => ({ data: [], error: null }));

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const responses = await Promise.all([
      POST(makePostRequest(VALID_METRICS)),
      POST(makePostRequest(VALID_METRICS)),
    ]);

    expect(responses.map((r) => r.status).sort()).toEqual([200, 429]);
    expect(mocks.claim).toHaveBeenCalledTimes(2);
    expect(mocks.generateWeeklySummary).toHaveBeenCalledTimes(1);
    expect(mocks.release).not.toHaveBeenCalled();
  });

  // ── Rollback ────────────────────────────────────────────────────────────────

  it("releases the claim and returns 503 when AI generation returns null", async () => {
    mocks.generateWeeklySummary.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(503);
    expect(mocks.claim).toHaveBeenCalledTimes(1);
    expect(mocks.release).toHaveBeenCalledTimes(1);
  });

  it("restores a NULL previous timestamp when generation fails", async () => {
    mocks.generateWeeklySummary.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    await POST(makePostRequest(VALID_METRICS));

    const claimedAt = claimedAtFromMock();
    const [payload, filters] = mocks.release.mock.calls[0];

    expect(payload).toEqual({ last_ai_summary_at: null });
    expect(filters).toEqual([
      { column: "id", value: USER_ID },
      // Compare-and-swap: only this request's claim may be released.
      { column: "last_ai_summary_at", value: claimedAt },
    ]);
  });

  it("restores the previous timestamp when generation fails", async () => {
    const previous = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();
    mocks.selectSingle.mockResolvedValue({
      data: { last_ai_summary_at: previous },
      error: null,
    });
    mocks.generateWeeklySummary.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    await POST(makePostRequest(VALID_METRICS));

    const [payload, filters] = mocks.release.mock.calls[0];
    expect(payload).toEqual({ last_ai_summary_at: previous });
    expect(filters[1]).toEqual({
      column: "last_ai_summary_at",
      value: claimedAtFromMock(),
    });
  });

  it("does NOT release the claim after a successful generation", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("does NOT release the claim when the body is invalid", async () => {
    const { commits: _c, ...noCommits } = VALID_METRICS;

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(noCommits));

    expect(res.status).toBe(400);
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("still returns 503 when the rollback also fails", async () => {
    mocks.generateWeeklySummary.mockResolvedValue(null);
    mocks.release.mockResolvedValue({
      data: null,
      error: { message: "release failed" },
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toMatch(/unavailable/i);
    expect(
      errorSpy.mock.calls.some((call) =>
        String(call[0]).includes("Failed to release quota claim")
      )
    ).toBe(true);
  });

  it("preserves the generation error when the rollback also fails", async () => {
    const generationError = new Error("anthropic exploded");
    mocks.generateWeeklySummary.mockRejectedValue(generationError);
    mocks.release.mockRejectedValue(new Error("release exploded"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { POST } = await import("@/app/api/ai/weekly-summary/route");

    await expect(POST(makePostRequest(VALID_METRICS))).rejects.toThrow(
      "anthropic exploded"
    );
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(
      errorSpy.mock.calls.some((call) =>
        String(call[0]).includes("Failed to release quota claim")
      )
    ).toBe(true);
  });

  // ── Input validation ────────────────────────────────────────────────────────

  it("returns 400 for a non-JSON body", async () => {
    const req = new Request("http://localhost/api/ai/weekly-summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not-json{{{",
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(req);

    expect(res.status).toBe(400);
    expect(mocks.claim).not.toHaveBeenCalled();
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

  it("returns 200 with summary, generatedAt, and rateLimitReset on success", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual([
      "generatedAt",
      "rateLimitReset",
      "summary",
    ]);
    expect(typeof body.summary).toBe("string");
    expect(body.summary.length).toBeGreaterThan(0);
    expect(body.generatedAt).toBeTruthy();
    expect(body.rateLimitReset).toBeTruthy();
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
    mocks.selectSingle.mockResolvedValue({
      data: null,
      error: { message: "connection refused" },
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(500);
    expect(mocks.claim).not.toHaveBeenCalled();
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

    const tenHoursAgo = new Date(
      Date.now() - 10 * 60 * 60 * 1000
    ).toISOString();
    mocks.selectSingle.mockResolvedValue({
      data: { last_ai_summary_at: tenHoursAgo },
      error: null,
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));
    const text = await res.text();

    expect(text).not.toContain("sk-ant-super-secret");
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
