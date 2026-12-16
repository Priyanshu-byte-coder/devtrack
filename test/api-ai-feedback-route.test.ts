import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: vi.fn(async (githubId: string) => ({ id: githubId })),
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: () => ({ upsert: mocks.upsert }) },
}));
vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: () => null,
  upstashRateLimitFixedWindow: vi.fn(),
}));

import { POST } from "@/app/api/ai-feedback/route";

const valid = {
  feature: "ai_mentor_summary",
  outputKey: "2026-12-14T05:00:00.000Z",
  source: "ai",
  rating: "down",
  reason: "too_generic",
};

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/ai-feedback", {
      method: "POST",
      body: JSON.stringify(body),
    })
  );
}

describe("POST /api/ai-feedback", () => {
  beforeEach(() => {
    mocks.session.mockResolvedValue({ githubId: "1" });
    mocks.upsert.mockReset().mockResolvedValue({ error: null });
  });

  it("returns 401 when signed out", async () => {
    mocks.session.mockResolvedValue(null);
    expect((await post(valid)).status).toBe(401);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it.each([
    ["unknown feature", { feature: "nope" }],
    ["unknown rating", { rating: "meh" }],
    ["unknown reason", { reason: "rude" }],
    ["reason on a thumbs up", { rating: "up" }],
    ["long output key", { outputKey: "x".repeat(65) }],
    ["non-string model", { model: 5 }],
  ])("returns 400 for %s", async (_name, override) => {
    expect((await post({ ...valid, ...override })).status).toBe(400);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("upserts one row per user and output", async () => {
    expect((await post(valid)).status).toBe(200);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "1",
        rating: "down",
        reason: "too_generic",
        model: null,
      }),
      { onConflict: "user_id,feature,output_key" }
    );
  });

  it("returns 500 when the save fails", async () => {
    mocks.upsert.mockResolvedValue({ error: { message: "boom" } });
    expect((await post(valid)).status).toBe(500);
  });

  it("rate limits a user", async () => {
    mocks.session.mockResolvedValue({ githubId: "heavy" });
    for (let i = 0; i < 30; i++) await post(valid);
    expect((await post(valid)).status).toBe(429);
  });
});
