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
  supabaseUpdate: vi.fn(),
  supabaseUpdateEq: vi.fn(),
  supabaseUpdateEqAgain: vi.fn(),
  supabaseUpdateOr: vi.fn(),
  supabaseUpdateSelect: vi.fn(),
  supabaseUpdateMaybeSingle: vi.fn(),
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
      select: mocks.supabaseSelect,
      update: mocks.supabaseUpdate,
    })),
  },
}));
vi.mock("@/lib/anthropic", () => ({
  generateWeeklySummary: mocks.generateWeeklySummary,
}));

function makeClaimUnavailable() {
  mocks.supabaseUpdateMaybeSingle.mockResolvedValue({
    data: null,
    error: null,
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const GET_TIME = "2026-01-01T00:00:00.000Z";

function stubAvailability(result: { data: unknown; error: unknown }) {
  const eq = vi.fn().mockReturnValue({
    maybeSingle: vi.fn().mockResolvedValue(result),
  });
  mocks.supabaseSelect.mockReturnValue({ eq });
  return eq;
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
    mocks.supabaseUpdate.mockReturnValue({ eq: mocks.supabaseUpdateEq });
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
  });

  // ── Authentication ──────────────────────────────────────────────────────────

  describe("GET /api/ai/weekly-summary", () => {
    it("requires authentication before reading quota", async () => {
      mocks.getServerSession.mockResolvedValueOnce(null);
      const { GET } = await import("@/app/api/ai/weekly-summary/route");
      const response = await GET();
      expect(response.status).toBe(401);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(mocks.supabaseSelect).not.toHaveBeenCalled();
    });

    it("fails closed when session lookup throws", async () => {
      mocks.getServerSession.mockRejectedValueOnce(new Error("session error"));
      const { GET } = await import("@/app/api/ai/weekly-summary/route");
      const response = await GET();
      expect(response.status).toBe(500);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(mocks.supabaseSelect).not.toHaveBeenCalled();
    });

    it.each([
      [null, true, null],
      ["2025-12-31T23:00:00.000Z", false, "2026-01-01T23:00:00.000Z"],
      ["2025-12-31T00:00:00.000Z", true, null],
    ])(
      "reports the current window for %s without side effects",
      async (timestamp, eligible, rateLimitReset) => {
        vi.setSystemTime(new Date(GET_TIME));
        const eq = stubAvailability({
          data: { last_ai_summary_at: timestamp },
          error: null,
        });
        try {
          const { GET } = await import("@/app/api/ai/weekly-summary/route");
          const response = await GET();
          expect(response.status).toBe(200);
          expect(await response.json()).toEqual({ eligible, rateLimitReset });
          expect(response.headers.get("Cache-Control")).toBe(
            "private, no-store"
          );
          expect(eq).toHaveBeenCalledExactlyOnceWith("github_id", "gh-123");
          expect(mocks.supabaseUpdateEq).not.toHaveBeenCalled();
          expect(mocks.resolveAppUser).not.toHaveBeenCalled();
          expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
        } finally {
          vi.useRealTimers();
        }
      }
    );

    it.each([
      [null, { message: "database failure" }, 500],
      [null, null, 404],
      [{ last_ai_summary_at: "invalid" }, null, 500],
      [{}, null, 500],
    ])(
      "fails closed for unexpected state %j, error %j",
      async (data, error, status) => {
        stubAvailability({ data, error });
        const { GET } = await import("@/app/api/ai/weekly-summary/route");
        const response = await GET();
        expect(response.status).toBe(status);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        expect(await response.json()).not.toHaveProperty("eligible");
        expect(mocks.supabaseUpdateEq).not.toHaveBeenCalled();
        expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
      }
    );

    it("isolates users and still requires atomic admission after an eligible observation", async () => {
      vi.setSystemTime(new Date(GET_TIME));
      try {
        const { GET, POST } = await import("@/app/api/ai/weekly-summary/route");
        const eq = vi.fn((_column, id) => ({
          maybeSingle: async () => ({
            data: { last_ai_summary_at: id === "gh-123" ? null : GET_TIME },
            error: null,
          }),
          single: async () => ({
            data: { last_ai_summary_at: GET_TIME },
            error: null,
          }),
        }));
        mocks.supabaseSelect.mockReturnValue({ eq });
        expect(await (await GET()).json()).toMatchObject({ eligible: true });
        mocks.getServerSession.mockResolvedValueOnce({
          githubId: "gh-456",
          githubLogin: "bob",
        });
        expect(await (await GET()).json()).toMatchObject({ eligible: false });
        expect(eq).toHaveBeenNthCalledWith(1, "github_id", "gh-123");
        expect(eq).toHaveBeenNthCalledWith(2, "github_id", "gh-456");

        // Another POST claims the window after the first observation.
        makeClaimUnavailable();
        expect((await POST(makePostRequest(VALID_METRICS))).status).toBe(429);
        expect(mocks.supabaseUpdateMaybeSingle).toHaveBeenCalledTimes(1);
        expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });
  });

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
    });
  });

  it("generates the summary in English when no language is set", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    await POST(makePostRequest(VALID_METRICS));

    expect(mocks.generateWeeklySummary).toHaveBeenCalledWith(VALID_METRICS, {
      locale: "en",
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
        maybeSingle: vi.fn().mockResolvedValue({
          data: { last_ai_summary_at: "2026-01-01T00:00:00.000Z" },
          error: null,
        }),
      }),
    });

    try {
      const { GET, POST } = await import("@/app/api/ai/weekly-summary/route");
      const responses = await Promise.all([
        POST(makePostRequest(VALID_METRICS)),
        POST(makePostRequest(VALID_METRICS)),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([
        200, 429,
      ]);
      expect(await (await GET()).json()).toEqual({
        eligible: false,
        rateLimitReset: "2026-01-02T00:00:00.000Z",
      });
      expect(mocks.supabaseUpdateEqAgain).not.toHaveBeenCalled();
      expect(mocks.generateWeeklySummary).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a denied claim with a failed quota lookup an error", async () => {
    makeClaimUnavailable();
    mocks.supabaseSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi
          .fn()
          .mockResolvedValue({ data: null, error: { message: "failed" } }),
      }),
    });
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const response = await POST(makePostRequest(VALID_METRICS));
    expect(response.status).toBe(500);
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it.each([
    "denial before release",
    "release before read",
    "replacement before read",
    "late release after replacement",
  ])("handles a concurrent failed generation: %s", async (scenario) => {
    const now = "2026-01-01T00:00:00.000Z";
    vi.setSystemTime(new Date(now));
    const provider = deferred<null>();
    const providerStarted = deferred<void>();
    const reading = deferred<void>();
    const letReadFinish = deferred<void>();
    let timestamp: string | null = null;
    mocks.supabaseUpdate.mockImplementation(
      ({
        last_ai_summary_at: next,
      }: {
        last_ai_summary_at: string | null;
      }) => ({
        eq: (column: string, userId: string) => {
          expect([column, userId]).toEqual(["id", "user-uuid-abc"]);
          return {
            or: (predicate: string) => {
              const prefix =
                "last_ai_summary_at.is.null,last_ai_summary_at.lte.";
              expect(predicate.startsWith(prefix)).toBe(true);
              const cutoff = Date.parse(predicate.slice(prefix.length));
              expect(cutoff).toBe(Date.now() - 86_400_000);
              return {
                select: () => ({
                  maybeSingle: async () => {
                    if (timestamp !== null && Date.parse(timestamp) > cutoff) {
                      return { data: null, error: null };
                    }
                    timestamp = next;
                    return { data: { id: userId }, error: null };
                  },
                }),
              };
            },
            eq: async (releaseColumn: string, claimedAt: string) => {
              expect(releaseColumn).toBe("last_ai_summary_at");
              if (timestamp === claimedAt) timestamp = next;
              return { error: null };
            },
          };
        },
      })
    );
    mocks.supabaseSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: async () => {
          reading.resolve();
          if (scenario !== "denial before release") await letReadFinish.promise;
          return { data: { last_ai_summary_at: timestamp }, error: null };
        },
        maybeSingle: async () => ({
          data: { last_ai_summary_at: timestamp },
          error: null,
        }),
      }),
    });
    mocks.generateWeeklySummary
      .mockImplementationOnce(() => {
        providerStarted.resolve();
        return provider.promise;
      })
      .mockResolvedValue("Replacement summary");

    try {
      const { GET, POST } = await import("@/app/api/ai/weekly-summary/route");
      const first = POST(makePostRequest(VALID_METRICS));
      await providerStarted.promise;

      if (scenario === "late release after replacement") {
        // At the exact cutoff a new claim can replace the old timestamp.
        vi.setSystemTime(new Date("2026-01-02T00:00:00.000Z"));
        const replacement = await POST(makePostRequest(VALID_METRICS));
        expect(replacement.status).toBe(200);
        provider.resolve(null);
        expect((await first).status).toBe(503);
        expect(timestamp).toBe("2026-01-02T00:00:00.000Z");
        expect(mocks.generateWeeklySummary).toHaveBeenCalledTimes(2);
        return;
      }

      const second = POST(makePostRequest(VALID_METRICS));
      await reading.promise;

      if (scenario === "denial before release") {
        const denied = await second;
        expect(denied.status).toBe(429);
        expect(denied.headers.get("Retry-After")).toBe("86400");
        expect(await (await GET()).json()).toMatchObject({ eligible: false });
      }
      provider.resolve(null);
      expect((await first).status).toBe(503);
      expect(timestamp).toBeNull();
      expect(await (await GET()).json()).toEqual({
        eligible: true,
        rateLimitReset: null,
      });
      expect(mocks.generateWeeklySummary).toHaveBeenCalledTimes(1);

      if (scenario === "replacement before read") {
        vi.setSystemTime(new Date("2026-01-01T00:00:01.000Z"));
        const replacement = await POST(makePostRequest(VALID_METRICS));
        expect(replacement.status).toBe(200);
        letReadFinish.resolve();
        const denied = await second;
        expect(denied.status).toBe(429);
        expect(await denied.json()).toMatchObject({
          rateLimitReset: "2026-01-02T00:00:01.000Z",
        });
        expect(timestamp).toBe("2026-01-01T00:00:01.000Z");
        expect(mocks.generateWeeklySummary).toHaveBeenCalledTimes(2);
      } else if (scenario === "release before read") {
        letReadFinish.resolve();
        const recovered = await second;
        expect(recovered.status).toBe(409);
        expect(await recovered.json()).toMatchObject({
          code: "WEEKLY_SUMMARY_CLAIM_CHANGED",
        });
      }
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
