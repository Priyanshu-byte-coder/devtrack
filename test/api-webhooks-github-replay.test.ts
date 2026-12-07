import crypto from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getUpstashConfig: vi.fn(),
  upstashPipeline: vi.fn(),
}));

vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mocks.getUpstashConfig,
  upstashPipeline: mocks.upstashPipeline,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: vi.fn(() => ({
      update: vi.fn(() => ({
        eq: vi.fn(() => ({
          select: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({ data: null, error: null })),
          })),
        })),
      })),
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(async () => ({ data: null, error: null })),
        })),
      })),
    })),
  },
}));

vi.mock("@/lib/error-handler", () => ({ logError: vi.fn() }));
vi.mock("@/lib/metrics-cache", () => ({
  invalidateUserMetricsCache: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { POST } from "@/app/api/webhooks/github/route";

const SECRET = "test-webhook-secret";
const BODY = JSON.stringify({ action: "opened" });

function sign(body: string): string {
  return `sha256=${crypto.createHmac("sha256", SECRET).update(body).digest("hex")}`;
}

function makeRequest(options: {
  deliveryId?: string | null;
  signature?: string;
}): NextRequest {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-github-event": "issues",
    "x-hub-signature-256": options.signature ?? sign(BODY),
  };
  if (options.deliveryId !== null) {
    headers["x-github-delivery"] = options.deliveryId ?? crypto.randomUUID();
  }
  return new Request("http://localhost:3000/api/webhooks/github", {
    method: "POST",
    headers,
    body: BODY,
  }) as unknown as NextRequest;
}

describe("POST /api/webhooks/github — replay protection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GITHUB_WEBHOOK_SECRET = SECRET;
    mocks.getUpstashConfig.mockReturnValue({
      url: "https://redis.example.com",
      token: "tok",
    });
  });

  it("uses Upstash SET NX EX when configured and rejects duplicate deliveries", async () => {
    const deliveryId = "deliv-upstash-1";
    mocks.upstashPipeline
      .mockResolvedValueOnce([{ result: "OK" }])
      .mockResolvedValueOnce([{ result: null }]);

    const first = await POST(makeRequest({ deliveryId }));
    expect(first.status).toBe(200);
    expect(mocks.upstashPipeline).toHaveBeenCalledWith([
      ["SET", `webhook:github:delivery:${deliveryId}`, "1", "NX", "EX", 300],
    ]);

    const replay = await POST(makeRequest({ deliveryId }));
    expect(replay.status).toBe(401);
    expect(await replay.json()).toEqual({ error: "Replay request detected" });
  });

  it("falls back to bounded in-memory replay protection when Upstash is unreachable", async () => {
    const deliveryId = "deliv-fallback-1";
    mocks.upstashPipeline.mockRejectedValue(new Error("Redis timeout"));

    const first = await POST(makeRequest({ deliveryId }));
    expect(first.status).toBe(200);

    const replay = await POST(makeRequest({ deliveryId }));
    expect(replay.status).toBe(401);
    expect(await replay.json()).toEqual({ error: "Replay request detected" });
  });

  it("verifies signature before recording deliveryId so forged requests cannot poison replay cache", async () => {
    const deliveryId = "deliv-forged-1";
    mocks.upstashPipeline.mockResolvedValueOnce([{ result: "OK" }]);

    const forged = await POST(
      makeRequest({ deliveryId, signature: "sha256=deadbeef" })
    );
    expect(forged.status).toBe(401);
    expect(await forged.json()).toEqual({ error: "Invalid signature" });
    expect(mocks.upstashPipeline).not.toHaveBeenCalled();

    const legitimate = await POST(makeRequest({ deliveryId }));
    expect(legitimate.status).toBe(200);
    expect(mocks.upstashPipeline).toHaveBeenCalledTimes(1);
  });

  it("rejects requests missing x-github-delivery", async () => {
    const res = await POST(makeRequest({ deliveryId: null }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Replay request detected" });
    expect(mocks.upstashPipeline).not.toHaveBeenCalled();
  });
});
