import { createHmac } from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  webhook: { current: {} as Record<string, unknown> },
}));

vi.mock("@/lib/supabase", () => {
  const query = {
    select: () => query,
    eq: () => query,
    single: async () => ({ data: mocks.webhook.current, error: null }),
    insert: async () => ({ error: null }),
  };
  return { supabaseAdmin: { from: () => query } };
});
vi.mock("@/lib/crypto", () => ({
  encryptToken: vi.fn(),
  decryptToken: () => "secret",
}));
vi.mock("@/lib/ssrf-protection", () => ({ isSafeUrl: async () => true }));
vi.mock("@/lib/safe-webhook-fetch", () => ({ safeWebhookFetch: mocks.send }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: async () => ({ githubId: "1", githubLogin: "octocat" }),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: async () => ({ id: "user-1" }),
}));

import { dispatchWebhook } from "@/lib/webhooks";
import { POST } from "@/app/api/webhooks/custom/[id]/test/route";

function configure(contentType: string) {
  mocks.webhook.current = {
    id: "hook-1",
    url: "https://example.com/hook",
    secret_key: "encrypted",
    secret_iv: "iv",
    content_type: contentType,
  };
}

function sent() {
  const [, init] = mocks.send.mock.calls[0];
  return {
    type: init.headers["Content-Type"] as string,
    signature: init.headers["X-Webhook-Signature"] as string,
    body: init.body as string,
  };
}

const sign = (body: string) =>
  `sha256=${createHmac("sha256", "secret").update(body).digest("hex")}`;

const deliveries = {
  "an event delivery": () =>
    dispatchWebhook("hook-1", "goal.created", { a: 1 }),
  "the test button": () =>
    POST(new NextRequest("http://localhost/api", { method: "POST" }), {
      params: Promise.resolve({ id: "hook-1" }),
    }),
};

describe.each(Object.entries(deliveries))("%s", (_name, deliver) => {
  beforeEach(() => {
    mocks.send.mockReset();
    mocks.send.mockResolvedValue(new Response("ok", { status: 200 }));
  });

  it("form-encodes the body and signs what it sends", async () => {
    configure("application/x-www-form-urlencoded");

    await deliver();

    const { type, body, signature } = sent();
    expect(type).toBe("application/x-www-form-urlencoded");
    const payload = new URLSearchParams(body).get("payload");
    expect(JSON.parse(payload ?? "null")).toHaveProperty("event");
    expect(signature).toBe(sign(body));
  });

  it("still sends plain JSON for a JSON webhook", async () => {
    configure("application/json");

    await deliver();

    const { type, body, signature } = sent();
    expect(type).toBe("application/json");
    expect(JSON.parse(body)).toHaveProperty("event");
    expect(signature).toBe(sign(body));
  });
});
