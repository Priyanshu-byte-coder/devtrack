/**
 * Tests for POST /api/ai-feedback (route handler, #4378)
 *
 * Coverage
 * --------
 * Authentication — no session / missing githubId (401), user not found (404)
 * Validation     — unknown feature, empty/oversized outputKey, non-boolean
 *                  helpful, unknown reason, reason with helpful=true,
 *                  unknown source, oversized model, malformed JSON (400)
 * Rate limiting  — per-user fixed window returns 429 + Retry-After
 * Upsert         — first rating inserts, re-rating the same output updates
 *                  the same row (no duplicate); a different outputKey is a
 *                  different row; user_id always comes from the session, so
 *                  one user can never write another user's row
 * Errors         — database failure returns 500 without leaking details
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const VALID_BODY = {
  feature: "ai_mentor",
  outputKey: "weekly_summary:2026-12-22",
  helpful: true,
  reason: null,
  source: "ai",
  model: null,
};

function makePostRequest(body: unknown): Request {
  return new Request("http://localhost/api/ai-feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

type FeedbackRow = Record<string, unknown>;

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  // In-memory stand-in for the ai_feedback table, keyed by the unique
  // (user_id, feature, output_key) constraint, so upsert semantics are
  // exercised for real instead of asserted from mock calls alone.
  rows: new Map<string, FeedbackRow>(),
  upsertError: null as unknown,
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
    from: vi.fn((table: string) => ({
      upsert: vi.fn((row: FeedbackRow, options: { onConflict: string }) => ({
        select: vi.fn(() => ({
          single: vi.fn(async () => {
            if (table !== "ai_feedback") {
              return { data: null, error: { message: "wrong table" } };
            }
            if (options.onConflict !== "user_id,feature,output_key") {
              return { data: null, error: { message: "wrong conflict key" } };
            }
            if (mocks.upsertError) {
              return { data: null, error: mocks.upsertError };
            }
            const key = `${row.user_id}|${row.feature}|${row.output_key}`;
            const existing = mocks.rows.get(key);
            const saved = { ...existing, ...row };
            mocks.rows.set(key, saved);
            return {
              data: {
                feature: saved.feature,
                output_key: saved.output_key,
                helpful: saved.helpful,
                reason: saved.reason,
                updated_at: saved.updated_at,
              },
              error: null,
            };
          }),
        })),
      })),
    })),
  },
}));

import { POST } from "@/app/api/ai-feedback/route";

function signInAs(userId: string) {
  mocks.getServerSession.mockResolvedValue({
    githubId: `gh-${userId}`,
    githubLogin: userId,
  });
  mocks.resolveAppUser.mockResolvedValue({ id: userId });
}

describe("POST /api/ai-feedback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rows.clear();
    mocks.upsertError = null;
    signInAs("user-1");
  });

  it("returns 401 without a session", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const res = await POST(makePostRequest(VALID_BODY));
    expect(res.status).toBe(401);
    expect(mocks.rows.size).toBe(0);
  });

  it("returns 401 when the session has no githubId", async () => {
    mocks.getServerSession.mockResolvedValue({ githubLogin: "someone" });
    const res = await POST(makePostRequest(VALID_BODY));
    expect(res.status).toBe(401);
  });

  it("returns 404 when the app user cannot be resolved", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);
    const res = await POST(makePostRequest(VALID_BODY));
    expect(res.status).toBe(404);
    expect(mocks.rows.size).toBe(0);
  });

  it.each([
    ["unknown feature", { ...VALID_BODY, feature: "roast" }],
    ["missing feature", { ...VALID_BODY, feature: undefined }],
    ["empty outputKey", { ...VALID_BODY, outputKey: "   " }],
    ["oversized outputKey", { ...VALID_BODY, outputKey: "x".repeat(201) }],
    ["non-boolean helpful", { ...VALID_BODY, helpful: "yes" }],
    ["unknown reason", { ...VALID_BODY, helpful: false, reason: "boring" }],
    [
      "reason with helpful=true",
      { ...VALID_BODY, helpful: true, reason: "inaccurate" },
    ],
    ["unknown source", { ...VALID_BODY, source: "human" }],
    ["oversized model", { ...VALID_BODY, model: "m".repeat(101) }],
  ])("returns 400 for %s", async (_label, body) => {
    const res = await POST(makePostRequest(body));
    expect(res.status).toBe(400);
    expect(mocks.rows.size).toBe(0);
  });

  it("returns 400 for malformed JSON", async () => {
    const res = await POST(makePostRequest("{not json"));
    expect(res.status).toBe(400);
  });

  it("saves a helpful rating scoped to the session user", async () => {
    // A user_id smuggled in the body must be ignored.
    const res = await POST(
      makePostRequest({ ...VALID_BODY, user_id: "someone-else" })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({
      feature: "ai_mentor",
      outputKey: "weekly_summary:2026-12-22",
      helpful: true,
      reason: null,
    });
    expect(mocks.rows.size).toBe(1);
    const [row] = [...mocks.rows.values()];
    expect(row.user_id).toBe("user-1");
    expect(row.source).toBe("ai");
  });

  it("re-rating the same output updates the row instead of duplicating it", async () => {
    await POST(makePostRequest(VALID_BODY));
    const res = await POST(
      makePostRequest({
        ...VALID_BODY,
        helpful: false,
        reason: "wrong_numbers",
      })
    );
    expect(res.status).toBe(200);
    expect(mocks.rows.size).toBe(1);
    const [row] = [...mocks.rows.values()];
    expect(row.helpful).toBe(false);
    expect(row.reason).toBe("wrong_numbers");
  });

  it("a different outputKey is a separate rating", async () => {
    await POST(makePostRequest(VALID_BODY));
    await POST(
      makePostRequest({ ...VALID_BODY, outputKey: "weekly_summary:2026-12-23" })
    );
    expect(mocks.rows.size).toBe(2);
  });

  it("another user rating the same output gets their own row", async () => {
    await POST(makePostRequest(VALID_BODY));
    signInAs("user-2");
    await POST(makePostRequest({ ...VALID_BODY, helpful: false }));
    expect(mocks.rows.size).toBe(2);
    const byUser = new Map(
      [...mocks.rows.values()].map((row) => [row.user_id, row.helpful])
    );
    expect(byUser.get("user-1")).toBe(true);
    expect(byUser.get("user-2")).toBe(false);
  });

  it("returns 429 with Retry-After after the per-user limit", async () => {
    signInAs("rate-limited-user");
    for (let i = 0; i < 30; i += 1) {
      const res = await POST(
        makePostRequest({ ...VALID_BODY, outputKey: `weekly_summary:day-${i}` })
      );
      expect(res.status).toBe(200);
    }
    const res = await POST(makePostRequest(VALID_BODY));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("returns 500 when the database write fails", async () => {
    mocks.upsertError = { message: "connection refused" };
    const res = await POST(makePostRequest(VALID_BODY));
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe("Internal server error");
    expect(JSON.stringify(json)).not.toContain("connection refused");
  });
});
