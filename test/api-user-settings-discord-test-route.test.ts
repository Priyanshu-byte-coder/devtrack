import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/user/settings/discord-test/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  sendTestNotification: vi.fn(),
  rateLimit: vi.fn(),
}));

vi.mock("@/lib/upstash-rest", () => ({
  upstashRateLimitFixedWindow: mocks.rateLimit,
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/discord", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/discord")>("@/lib/discord");
  return { ...actual, sendTestNotification: mocks.sendTestNotification };
});

const VALID_URL = "https://discord.com/api/webhooks/123456/abc-DEF_123";

function makeRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/user/settings/discord-test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/user/settings/discord-test", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getServerSession.mockResolvedValue({ githubLogin: "testuser" });
    mocks.rateLimit.mockResolvedValue({ allowed: true });
  });

  it("returns 429 without sending once the user is over the limit", async () => {
    mocks.rateLimit.mockResolvedValue({ allowed: false, retryAfter: 60 });
    const res = await POST(makeRequest({ webhookUrl: VALID_URL }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(mocks.sendTestNotification).not.toHaveBeenCalled();
  });

  it("returns 401 without a session", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const res = await POST(makeRequest({ webhookUrl: VALID_URL }));
    expect(res.status).toBe(401);
    expect(mocks.sendTestNotification).not.toHaveBeenCalled();
  });

  it.each([
    ["unsupported subdomain", "https://sub.discord.com/api/webhooks/123/abc"],
    [
      "chained canary/ptb subdomain",
      "https://canary.ptb.discord.com/api/webhooks/123/abc",
    ],
    ["http scheme", "http://discord.com/api/webhooks/123/abc"],
    ["extra path after the token", `${VALID_URL}/extra`],
    ["non-numeric webhook id", "https://discord.com/api/webhooks/abc/def"],
    ["not a string", 42],
    ["missing", undefined],
  ])("returns 400 for a bad webhook URL (%s)", async (_label, webhookUrl) => {
    const res = await POST(makeRequest({ webhookUrl }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid Discord Webhook URL" });
    expect(mocks.sendTestNotification).not.toHaveBeenCalled();
  });

  it("returns 400 for malformed JSON instead of leaking a SyntaxError", async () => {
    const res = await POST(makeRequest("{not json"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid JSON" });
  });

  it("returns 400 when the JSON body is not an object", async () => {
    const res = await POST(makeRequest("[1,2]"));
    expect(res.status).toBe(400);
  });

  it("enforces the 4096-byte limit on UTF-8 bytes, not characters", async () => {
    const json = JSON.stringify({ webhookUrl: VALID_URL, pad: "é" });
    const spaces = 4096 - new TextEncoder().encode(json).byteLength;
    const atLimit = json + " ".repeat(spaces);
    mocks.sendTestNotification.mockResolvedValue(true);

    const accepted = await POST(makeRequest(atLimit));
    expect(accepted.status).toBe(200);
    expect(mocks.sendTestNotification).toHaveBeenCalledTimes(1);

    const rejected = await POST(makeRequest(atLimit + " "));
    expect(rejected.status).toBe(413);
    expect(await rejected.json()).toEqual({ error: "Request too large" });
    expect(mocks.sendTestNotification).toHaveBeenCalledTimes(1);
  });

  it("returns 413 when the body is too large", async () => {
    const res = await POST(
      makeRequest({ webhookUrl: VALID_URL, pad: "x".repeat(5000) })
    );
    expect(res.status).toBe(413);
    expect(mocks.sendTestNotification).not.toHaveBeenCalled();
  });

  it("returns 502 with a generic message when Discord fails", async () => {
    mocks.sendTestNotification.mockRejectedValue(
      new Error("Discord Webhook failed: 404 Not Found")
    );
    const res = await POST(makeRequest({ webhookUrl: VALID_URL }));
    expect(res.status).toBe(502);
    const data = await res.json();
    expect(JSON.stringify(data)).not.toContain("404");
    expect(data.error).toBe("Failed to send notification to Discord");
  });

  it.each([
    ["discord.com host", VALID_URL],
    ["discordapp.com host", "https://discordapp.com/api/webhooks/123/abc"],
    [
      "canary.discord.com host",
      "https://canary.discord.com/api/webhooks/123/abc",
    ],
    ["ptb.discord.com host", "https://ptb.discord.com/api/webhooks/123/abc"],
  ])("returns success for a valid webhook (%s)", async (_label, webhookUrl) => {
    mocks.sendTestNotification.mockResolvedValue(true);
    const res = await POST(makeRequest({ webhookUrl }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(mocks.sendTestNotification).toHaveBeenCalledWith(
      webhookUrl,
      "testuser"
    );
  });
});
