import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: vi.fn() } }));
vi.mock("@/lib/error-handler", () => ({ logError: vi.fn() }));
vi.mock("@/lib/metrics-cache", () => ({
  invalidateUserMetricsCache: vi.fn(),
}));

const SECRET = "test-webhook-secret";

function sign(body: string): string {
  return `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;
}

function request(
  body: string,
  deliveryId: string,
  signature: string | null
): NextRequest {
  const headers: Record<string, string> = {
    "x-github-event": "ping",
    "x-github-delivery": deliveryId,
  };
  if (signature) headers["x-hub-signature-256"] = signature;
  return new NextRequest("http://localhost/api/webhooks/github", {
    method: "POST",
    headers,
    body,
  });
}

describe("POST /api/webhooks/github replay protection", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("GITHUB_WEBHOOK_SECRET", SECRET);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("doesn't record a delivery ID from an unsigned request", async () => {
    const { POST } = await import("@/app/api/webhooks/github/route");
    const body = JSON.stringify({ zen: "hi" });

    const forged = await POST(request(body, "delivery-1", "sha256=bad"));
    expect(forged.status).toBe(401);
    expect(await forged.json()).toEqual({ error: "Invalid signature" });

    // The real delivery with the same ID must still go through.
    const real = await POST(request(body, "delivery-1", sign(body)));
    expect(real.status).toBe(200);
  });

  it("still rejects a replayed signed delivery", async () => {
    const { POST } = await import("@/app/api/webhooks/github/route");
    const body = JSON.stringify({ zen: "hi" });

    expect((await POST(request(body, "delivery-2", sign(body)))).status).toBe(
      200
    );
    const replay = await POST(request(body, "delivery-2", sign(body)));
    expect(replay.status).toBe(401);
    expect(await replay.json()).toEqual({ error: "Replay request detected" });
  });

  it("rejects an oversized delivery ID", async () => {
    const { POST } = await import("@/app/api/webhooks/github/route");
    const body = JSON.stringify({ zen: "hi" });
    const res = await POST(request(body, "x".repeat(65), sign(body)));
    expect(res.status).toBe(401);
  });
});
