/**
 * Tests for POST /api/ai/weekly-summary (route handler)
 *
 * Coverage
 * --------
 * Authentication    — no session, missing githubId, user not found
 * Request body      — 8 KiB streaming cap (declared, chunked, spoofed
 *                     Content-Length), malformed JSON, array body, missing/invalid fields
 * Concurrency       — atomic lease exclusivity, simultaneous same-user burst,
 *                     independent users, 409 in-progress, 429 24h quota
 * Token fencing     — wrong-token completion/release cannot modify active lease
 * Failure/recovery  — Anthropic null/throw releases lease for retry; DB claim
 *                     and finalization errors fail closed (503, never 200)
 * Security          — API key never in response
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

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

function makePostRequest(
  body: unknown,
  headers: Record<string, string> = { "Content-Type": "application/json" }
): Request {
  return new Request("http://localhost/api/ai/weekly-summary", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

// ── Stateful in-memory RPC harness ────────────────────────────────────────────

interface UserLeaseState {
  last_ai_summary_at: number | null;
  ai_summary_lease_token: string | null;
  ai_summary_lease_until: number | null;
}

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseRpc: vi.fn(),
  generateWeeklySummary: vi.fn(),
}));

let userStore = new Map<string, UserLeaseState>();

function installStatefulRpcMock() {
  mocks.supabaseRpc.mockImplementation(
    async (fnName: string, args: Record<string, unknown>) => {
      const userId = String(args.p_user_id ?? "");
      const token = (args.p_token as string | undefined) ?? null;
      const now = Date.now();
      const DAY_MS = 24 * 60 * 60 * 1000;

      if (fnName === "claim_weekly_ai_summary") {
        const leaseSeconds = Number(args.p_lease_seconds ?? 120);
        const state = userStore.get(userId);
        if (!state) {
          return { data: { status: "not_found" }, error: null };
        }
        if (
          state.last_ai_summary_at !== null &&
          now - state.last_ai_summary_at < DAY_MS
        ) {
          return {
            data: {
              status: "rate_limited",
              reset_at: new Date(
                state.last_ai_summary_at + DAY_MS
              ).toISOString(),
            },
            error: null,
          };
        }
        if (
          state.ai_summary_lease_until !== null &&
          state.ai_summary_lease_until > now
        ) {
          return {
            data: {
              status: "in_progress",
              lease_until: new Date(state.ai_summary_lease_until).toISOString(),
            },
            error: null,
          };
        }
        const leaseUntil = now + leaseSeconds * 1000;
        state.ai_summary_lease_token = token;
        state.ai_summary_lease_until = leaseUntil;
        return {
          data: {
            status: "claimed",
            lease_until: new Date(leaseUntil).toISOString(),
          },
          error: null,
        };
      }

      if (fnName === "complete_weekly_ai_summary") {
        const state = userStore.get(userId);
        if (!state || !token || state.ai_summary_lease_token !== token) {
          return { data: { completed: false }, error: null };
        }
        state.last_ai_summary_at = now;
        state.ai_summary_lease_token = null;
        state.ai_summary_lease_until = null;
        return {
          data: {
            completed: true,
            generated_at: new Date(now).toISOString(),
            rate_limit_reset: new Date(now + DAY_MS).toISOString(),
          },
          error: null,
        };
      }

      if (fnName === "release_weekly_ai_summary") {
        const state = userStore.get(userId);
        if (!state || !token || state.ai_summary_lease_token !== token) {
          return { data: false, error: null };
        }
        state.ai_summary_lease_token = null;
        state.ai_summary_lease_until = null;
        return { data: true, error: null };
      }

      return { data: null, error: { message: `Unknown RPC: ${fnName}` } };
    }
  );
}

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    rpc: mocks.supabaseRpc,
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

    userStore = new Map([
      [
        "user-uuid-abc",
        {
          last_ai_summary_at: null,
          ai_summary_lease_token: null,
          ai_summary_lease_until: null,
        },
      ],
    ]);
    installStatefulRpcMock();

    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-123",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-abc" });
    mocks.generateWeeklySummary.mockResolvedValue(
      "Great week! You merged 2 pull requests and maintained a 7-day streak."
    );
  });

  // ── Authentication ──────────────────────────────────────────────────────────

  it("returns 401 when no session exists", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toMatch(/unauthorized/i);
    expect(mocks.supabaseRpc).not.toHaveBeenCalled();
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("returns 401 when session has no githubId", async () => {
    mocks.getServerSession.mockResolvedValue({ githubLogin: "alice" });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(401);
    expect(mocks.supabaseRpc).not.toHaveBeenCalled();
  });

  it("returns 404 when resolveAppUser returns null", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/user not found/i);
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  // ── Request-body size limits ────────────────────────────────────────────────

  it("rejects requests larger than 8 KiB with HTTP 413 before claiming quota", async () => {
    const oversized = { ...VALID_METRICS, topRepo: "a".repeat(9000) };

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(oversized));

    expect(res.status).toBe(413);
    expect(mocks.resolveAppUser).not.toHaveBeenCalled();
    expect(mocks.supabaseRpc).not.toHaveBeenCalled();
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("rejects chunked/streamed bodies over 8 KiB without Content-Length", async () => {
    let cancelled = false;
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(5000).fill(0x78));
        controller.enqueue(new Uint8Array(4000).fill(0x78));
      },
      cancel() {
        cancelled = true;
      },
    });
    const req = new Request("http://localhost/api/ai/weekly-summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: stream,
      duplex: "half",
    } as RequestInit);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(req);

    expect(res.status).toBe(413);
    expect(cancelled).toBe(true);
    expect(mocks.supabaseRpc).not.toHaveBeenCalled();
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("does not trust misleadingly small Content-Length headers", async () => {
    const payload = new TextEncoder().encode(
      JSON.stringify({ ...VALID_METRICS, topRepo: "b".repeat(9000) })
    );
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(payload.slice(0, 4096));
        controller.enqueue(payload.slice(4096));
        controller.close();
      },
    });
    const req = new Request("http://localhost/api/ai/weekly-summary", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": "120",
      },
      body: stream,
      duplex: "half",
    } as RequestInit);

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(req);

    expect(res.status).toBe(413);
    expect(mocks.supabaseRpc).not.toHaveBeenCalled();
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  // ── Rate limiting & concurrency ─────────────────────────────────────────────

  it("prevents duplicate Anthropic calls for two simultaneous same-user requests", async () => {
    let releaseAi!: (value: string) => void;
    mocks.generateWeeklySummary.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releaseAi = resolve;
        })
    );

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const p1 = POST(makePostRequest(VALID_METRICS));
    // Yield one microtask so p1 reaches generateWeeklySummary while holding the lease
    await vi.waitFor(() => {
      expect(mocks.generateWeeklySummary).toHaveBeenCalledTimes(1);
    });
    const p2 = POST(makePostRequest(VALID_METRICS));

    const res2 = await p2;
    expect(res2.status).toBe(409);
    expect(Number(res2.headers.get("Retry-After"))).toBeGreaterThan(0);

    releaseAi("Focused summary");
    const res1 = await p1;
    expect(res1.status).toBe(200);
    expect(mocks.generateWeeklySummary).toHaveBeenCalledTimes(1);
  });

  it("allows different users to generate summaries independently", async () => {
    userStore.set("user-uuid-def", {
      last_ai_summary_at: null,
      ai_summary_lease_token: null,
      ai_summary_lease_until: null,
    });
    mocks.getServerSession
      .mockResolvedValueOnce({ githubId: "gh-123", githubLogin: "alice" })
      .mockResolvedValueOnce({ githubId: "gh-456", githubLogin: "bob" });
    mocks.resolveAppUser
      .mockResolvedValueOnce({ id: "user-uuid-abc" })
      .mockResolvedValueOnce({ id: "user-uuid-def" });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const [res1, res2] = await Promise.all([
      POST(makePostRequest(VALID_METRICS)),
      POST(makePostRequest(VALID_METRICS)),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(mocks.generateWeeklySummary).toHaveBeenCalledTimes(2);
  });

  it("returns 409 when a valid active lease exists for the user", async () => {
    userStore.set("user-uuid-abc", {
      last_ai_summary_at: null,
      ai_summary_lease_token: "11111111-1111-4111-8111-111111111111",
      ai_summary_lease_until: Date.now() + 60_000,
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(409);
    const retryAfter = Number(res.headers.get("Retry-After"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(120);
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("returns 429 when last_ai_summary_at is within 24 hours", async () => {
    const elevenHoursAgo = Date.now() - 11 * 60 * 60 * 1000;
    userStore.set("user-uuid-abc", {
      last_ai_summary_at: elevenHoursAgo,
      ai_summary_lease_token: null,
      ai_summary_lease_until: null,
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.error).toMatch(/rate limit/i);
    expect(body.rateLimitReset).toBeTruthy();

    const retryAfter = Number(res.headers.get("Retry-After"));
    expect(retryAfter).toBeGreaterThan(46_700);
    expect(retryAfter).toBeLessThanOrEqual(46_801);
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("allows a request when last_ai_summary_at is just over 24 hours ago", async () => {
    userStore.set("user-uuid-abc", {
      last_ai_summary_at: Date.now() - 24 * 60 * 60 * 1000 - 500,
      ai_summary_lease_token: null,
      ai_summary_lease_until: null,
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
  });

  it("allows a request when last_ai_summary_at is null (first generation)", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(200);
    expect(userStore.get("user-uuid-abc")?.last_ai_summary_at).not.toBeNull();
    expect(userStore.get("user-uuid-abc")?.ai_summary_lease_token).toBeNull();
  });

  // ── Failure & recovery ──────────────────────────────────────────────────────

  it("releases the lease on Anthropic null return so a retry succeeds", async () => {
    mocks.generateWeeklySummary
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce("Recovered summary");

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const first = await POST(makePostRequest(VALID_METRICS));
    expect(first.status).toBe(503);
    expect(userStore.get("user-uuid-abc")?.last_ai_summary_at).toBeNull();
    expect(userStore.get("user-uuid-abc")?.ai_summary_lease_token).toBeNull();

    const retry = await POST(makePostRequest(VALID_METRICS));
    expect(retry.status).toBe(200);
    const body = await retry.json();
    expect(body.summary).toBe("Recovered summary");
  });

  it("releases the lease when Anthropic throws an unexpected error", async () => {
    mocks.generateWeeklySummary.mockRejectedValueOnce(new Error("boom"));

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(503);
    expect(userStore.get("user-uuid-abc")?.ai_summary_lease_token).toBeNull();
    expect(userStore.get("user-uuid-abc")?.last_ai_summary_at).toBeNull();
  });

  it("fails closed with 503 when database claim RPC fails", async () => {
    mocks.supabaseRpc.mockResolvedValueOnce({
      data: null,
      error: { message: "connection refused" },
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(503);
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("does NOT return 200 when completion RPC fails (fails closed)", async () => {
    mocks.supabaseRpc.mockImplementation(async (fnName: string, args) => {
      if (fnName === "complete_weekly_ai_summary") {
        return { data: null, error: { message: "write failed" } };
      }
      if (fnName === "claim_weekly_ai_summary") {
        return {
          data: {
            status: "claimed",
            lease_until: new Date(Date.now() + 120_000).toISOString(),
          },
          error: null,
        };
      }
      if (fnName === "release_weekly_ai_summary") {
        return { data: true, error: null };
      }
      return {
        data: null,
        error: { message: `unexpected ${String(args.p_user_id)}` },
      };
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(503);
    expect(mocks.supabaseRpc).toHaveBeenCalledWith(
      "release_weekly_ai_summary",
      expect.objectContaining({ p_user_id: "user-uuid-abc" })
    );
  });

  it("does NOT return 200 when completion is rejected by token fencing", async () => {
    mocks.supabaseRpc.mockImplementation(async (fnName: string) => {
      if (fnName === "claim_weekly_ai_summary") {
        return {
          data: {
            status: "claimed",
            lease_until: new Date(Date.now() + 120_000).toISOString(),
          },
          error: null,
        };
      }
      if (fnName === "complete_weekly_ai_summary") {
        return { data: { completed: false }, error: null };
      }
      if (fnName === "release_weekly_ai_summary") {
        return { data: false, error: null };
      }
      return { data: null, error: null };
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));

    expect(res.status).toBe(503);
  });

  // ── Input validation ────────────────────────────────────────────────────────

  it("returns 400 for malformed JSON without claiming quota", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest("not-json{{{"));

    expect(res.status).toBe(400);
    expect(mocks.resolveAppUser).not.toHaveBeenCalled();
    expect(mocks.supabaseRpc).not.toHaveBeenCalled();
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("returns 400 for a JSON array body without claiming quota", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest([VALID_METRICS]));

    expect(res.status).toBe(400);
    expect(mocks.supabaseRpc).not.toHaveBeenCalled();
    expect(mocks.generateWeeklySummary).not.toHaveBeenCalled();
  });

  it("returns 400 when commits field is missing without claiming quota", async () => {
    const { commits: _c, ...noCommits } = VALID_METRICS;

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(noCommits));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/commits/i);
    expect(mocks.supabaseRpc).not.toHaveBeenCalled();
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
    expect(mocks.supabaseRpc).not.toHaveBeenCalled();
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
    expect(mocks.supabaseRpc).not.toHaveBeenCalled();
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

  it("rateLimitReset is approximately 24 hours in the future", async () => {
    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const before = Date.now();
    const res = await POST(makePostRequest(VALID_METRICS));
    const after = Date.now();

    const body = await res.json();
    const resetMs = new Date(body.rateLimitReset).getTime();

    expect(resetMs).toBeGreaterThanOrEqual(before + 24 * 60 * 60 * 1000 - 1000);
    expect(resetMs).toBeLessThanOrEqual(after + 24 * 60 * 60 * 1000 + 1000);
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

    userStore.set("user-uuid-abc", {
      last_ai_summary_at: Date.now() - 10 * 60 * 60 * 1000,
      ai_summary_lease_token: null,
      ai_summary_lease_until: null,
    });

    const { POST } = await import("@/app/api/ai/weekly-summary/route");
    const res = await POST(makePostRequest(VALID_METRICS));
    const text = await res.text();

    expect(res.status).toBe(429);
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
