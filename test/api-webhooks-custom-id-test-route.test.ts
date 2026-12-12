// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  isSafeUrl: vi.fn(),
  decryptSecretKey: vi.fn(),
  signPayload: vi.fn(),
  safeWebhookFetch: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/ssrf-protection", () => ({
  isSafeUrl: mocks.isSafeUrl,
}));
vi.mock("@/lib/webhooks", () => ({
  decryptSecretKey: mocks.decryptSecretKey,
  signPayload: mocks.signPayload,
}));
vi.mock("@/lib/safe-webhook-fetch", () => ({
  safeWebhookFetch: mocks.safeWebhookFetch,
}));

import { POST } from "@/app/api/webhooks/custom/[id]/test/route";

const TEST_WEBHOOK_ID = "webhook-test-123";
const TEST_USER_ID = "user-test-456";

function makeRequest(id = TEST_WEBHOOK_ID): NextRequest {
  return new NextRequest(`http://localhost/api/webhooks/custom/${id}/test`, {
    method: "POST",
  });
}

function makeContext(id = TEST_WEBHOOK_ID) {
  return { params: Promise.resolve({ id }) };
}

function setupSupabaseMocks({
  webhookResult = {
    data: {
      id: TEST_WEBHOOK_ID,
      url: "https://hooks.example.com/devtrack",
      secret_key: "encrypted-key",
      secret_iv: "iv-hex",
    },
    error: null,
  },
  insertMock = vi.fn().mockResolvedValue({ data: null, error: null }),
}: {
  webhookResult?: { data: unknown; error: unknown };
  insertMock?: ReturnType<typeof vi.fn>;
} = {}) {
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "webhook_configs") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue(webhookResult),
            }),
          }),
        }),
      };
    }

    if (table === "webhook_deliveries") {
      return {
        insert: insertMock,
      };
    }

    throw new Error(`Unexpected table queried: ${table}`);
  });

  return { insertMock };
}

describe("POST /api/webhooks/custom/[id]/test", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-999",
      githubLogin: "octocat",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: TEST_USER_ID });
    mocks.isSafeUrl.mockResolvedValue(true);
    mocks.decryptSecretKey.mockReturnValue("decrypted-webhook-secret");
    mocks.signPayload.mockReturnValue("deadbeefsignature");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 401 when there is no authenticated session", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const res = await POST(makeRequest(), makeContext());
    const body = await res.json();

    expect(res.status).toBe(401);
    expect(body).toEqual({ error: "Unauthorized" });
    expect(mocks.resolveAppUser).not.toHaveBeenCalled();
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    expect(mocks.safeWebhookFetch).not.toHaveBeenCalled();
  });

  it("returns 401 when session lacks githubId or githubLogin", async () => {
    mocks.getServerSession.mockResolvedValue({ githubId: "gh-999" });

    const res = await POST(makeRequest(), makeContext());

    expect(res.status).toBe(401);
    expect(mocks.resolveAppUser).not.toHaveBeenCalled();
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
  });

  it("returns 404 when the authenticated user cannot be resolved", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);

    const res = await POST(makeRequest(), makeContext());
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(body).toEqual({ error: "User not found" });
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
  });

  it("returns 404 when the webhook does not exist (PGRST116)", async () => {
    setupSupabaseMocks({
      webhookResult: {
        data: null,
        error: {
          code: "PGRST116",
          message: "JSON object requested, multiple (or no) rows returned",
        },
      },
    });

    const res = await POST(makeRequest(), makeContext());
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(body).toEqual({ error: "Webhook not found" });
    expect(mocks.safeWebhookFetch).not.toHaveBeenCalled();
  });

  it("returns 500 with sanitized error when Supabase returns an operational error", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    setupSupabaseMocks({
      webhookResult: {
        data: null,
        error: {
          code: "08006",
          message: "FATAL: connection refused to postgres-internal.local:5432",
        },
      },
    });

    const res = await POST(makeRequest(), makeContext());
    const body = await res.json();

    expect(res.status).toBe(500);
    expect(body).toEqual({ error: "Failed to fetch webhook" });
    expect(JSON.stringify(body)).not.toContain("postgres-internal");
    expect(JSON.stringify(body)).not.toContain("08006");
    expect(mocks.safeWebhookFetch).not.toHaveBeenCalled();
    expect(consoleSpy).toHaveBeenCalled();
  });

  it("returns 500 when webhook secret decryption fails", async () => {
    setupSupabaseMocks();
    mocks.decryptSecretKey.mockReturnValue(null);

    const res = await POST(makeRequest(), makeContext());
    const body = await res.json();

    expect(res.status).toBe(500);
    expect(body).toEqual({ error: "Failed to decrypt webhook secret" });
    expect(mocks.safeWebhookFetch).not.toHaveBeenCalled();
  });

  it("returns 400 when webhook URL fails SSRF safety validation", async () => {
    setupSupabaseMocks({
      webhookResult: {
        data: {
          id: TEST_WEBHOOK_ID,
          url: "http://127.0.0.1:8080/internal",
          secret_key: "encrypted-key",
          secret_iv: "iv-hex",
        },
        error: null,
      },
    });
    mocks.isSafeUrl.mockResolvedValue(false);

    const res = await POST(makeRequest(), makeContext());
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.error).toContain("Webhook URL is not allowed");
    expect(mocks.safeWebhookFetch).not.toHaveBeenCalled();
  });

  it("delivers signed test payload and records delivery on success (HTTP 200)", async () => {
    const { insertMock } = setupSupabaseMocks();
    mocks.safeWebhookFetch.mockResolvedValue(
      new Response('{"received":true}', { status: 202 })
    );

    const res = await POST(makeRequest(), makeContext());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      success: true,
      statusCode: 202,
      responseBody: '{"received":true}',
      message: "Test webhook delivered successfully",
    });

    expect(mocks.safeWebhookFetch).toHaveBeenCalledTimes(1);
    const [targetUrl, fetchInit] = mocks.safeWebhookFetch.mock.calls[0];
    expect(targetUrl).toBe("https://hooks.example.com/devtrack");
    expect(fetchInit.method).toBe("POST");
    expect(fetchInit.headers).toEqual({
      "Content-Type": "application/json",
      "X-Webhook-Signature": "sha256=deadbeefsignature",
      "X-Webhook-Event": "test",
      "X-Webhook-Delivery-Id": expect.stringMatching(/^[0-9a-f-]{36}$/),
      "X-Webhook-Id": TEST_WEBHOOK_ID,
    });

    const parsedSentPayload = JSON.parse(fetchInit.body);
    expect(parsedSentPayload.event).toBe("test");
    expect(typeof parsedSentPayload.timestamp).toBe("string");
    expect(parsedSentPayload.data).toEqual({
      message: "This is a test webhook delivery from DevTrack",
      webhookId: TEST_WEBHOOK_ID,
      userId: TEST_USER_ID,
      test: true,
    });

    expect(mocks.signPayload).toHaveBeenCalledWith(
      fetchInit.body,
      "decrypted-webhook-secret"
    );

    expect(insertMock).toHaveBeenCalledTimes(1);
    expect(insertMock).toHaveBeenCalledWith({
      id: expect.any(String),
      webhook_id: TEST_WEBHOOK_ID,
      event: "test",
      payload: parsedSentPayload,
      status_code: 202,
      success: true,
      error_message: null,
    });
  });

  it("records failed HTTP delivery when remote endpoint returns non-OK status", async () => {
    const { insertMock } = setupSupabaseMocks();
    mocks.safeWebhookFetch.mockResolvedValue(
      new Response("Bad Gateway", { status: 502 })
    );

    const res = await POST(makeRequest(), makeContext());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      success: false,
      statusCode: 502,
      responseBody: "Bad Gateway",
      message: "Test webhook delivery failed",
    });

    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expect.any(String),
        webhook_id: TEST_WEBHOOK_ID,
        event: "test",
        status_code: 502,
        success: false,
        error_message: "HTTP 502",
      })
    );
  });

  it("records failed delivery when safeWebhookFetch throws a network error", async () => {
    const { insertMock } = setupSupabaseMocks();
    mocks.safeWebhookFetch.mockRejectedValue(new Error("Request timed out"));

    const res = await POST(makeRequest(), makeContext());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      success: false,
      error: "Request timed out",
      message: "Test webhook delivery failed",
    });

    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expect.any(String),
        webhook_id: TEST_WEBHOOK_ID,
        event: "test",
        success: false,
        error_message: "Request timed out",
      })
    );
  });
});
