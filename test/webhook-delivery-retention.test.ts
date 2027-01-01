import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  lt: vi.fn(),
  oldestKept: vi.fn(),
}));

vi.mock("@/lib/supabase", () => {
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    range: () => query,
    delete: () => query,
    lt: mocks.lt,
    maybeSingle: mocks.oldestKept,
    single: async () => ({
      data: { url: "https://example.com", secret_key: "k", secret_iv: "iv" },
      error: null,
    }),
    insert: async () => ({ error: null }),
  };
  return { supabaseAdmin: { from: () => query } };
});
vi.mock("@/lib/crypto", () => ({
  encryptToken: vi.fn(),
  decryptToken: () => "secret",
}));
vi.mock("@/lib/ssrf-protection", () => ({ isSafeUrl: async () => true }));
vi.mock("@/lib/safe-webhook-fetch", () => ({
  safeWebhookFetch: async () => new Response("ok"),
}));

import { dispatchWebhook } from "@/lib/webhooks";

const DAY_MS = 24 * 60 * 60 * 1000;
const cutoff = () => Date.parse(mocks.lt.mock.calls[0][1]);

describe("webhook delivery retention", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.lt.mockResolvedValue({ error: null });
    mocks.oldestKept.mockResolvedValue({ data: null });
  });

  it("drops rows older than 30 days", async () => {
    await dispatchWebhook("hook-1", "goal.completed", {});

    expect(Date.now() - cutoff()).toBeGreaterThanOrEqual(30 * DAY_MS);
    expect(Date.now() - cutoff()).toBeLessThan(31 * DAY_MS);
  });

  it("drops rows beyond the newest 100", async () => {
    const delivered_at = new Date(Date.now() - DAY_MS).toISOString();
    mocks.oldestKept.mockResolvedValue({ data: { delivered_at } });

    await dispatchWebhook("hook-1", "goal.completed", {});

    expect(mocks.lt).toHaveBeenCalledWith("delivered_at", delivered_at);
  });

  it("still reports the delivery when pruning fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.lt.mockRejectedValue(new Error("db down"));

    await expect(
      dispatchWebhook("hook-1", "goal.completed", {})
    ).resolves.toMatchObject({ success: true });
  });
});
