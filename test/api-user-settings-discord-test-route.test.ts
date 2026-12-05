import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/user/settings/discord-test/route";
import { getServerSession } from "@/lib/server-session";
import { sendTestNotification } from "@/lib/discord";

vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/discord", () => ({
  sendTestNotification: vi.fn(),
}));

const mockedSession = vi.mocked(getServerSession);
const mockedSend = vi.mocked(sendTestNotification);

const WEBHOOK = "https://discord.com/api/webhooks/123/abc";

function request(body: unknown) {
  return new NextRequest("http://localhost/api/user/settings/discord-test", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

describe("POST /api/user/settings/discord-test", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockedSession.mockResolvedValue({ githubLogin: "octocat" } as never);
    mockedSend.mockResolvedValue(undefined as never);
  });

  it("returns 401 when there is no session", async () => {
    mockedSession.mockResolvedValue(null as never);

    const res = await POST(request({ webhookUrl: WEBHOOK }));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it("returns 400 for a malformed JSON body", async () => {
    const res = await POST(request("{not json"));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid JSON body" });
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", {}],
    ["not a string", { webhookUrl: 42 }],
    [
      "not a Discord webhook",
      { webhookUrl: "https://evil.example/api/webhooks/1/x" },
    ],
    [
      "a Discord URL that is not a webhook",
      { webhookUrl: "https://discord.com/channels/1" },
    ],
  ])("returns 400 when webhookUrl is %s", async (_label, body) => {
    const res = await POST(request(body));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid Discord Webhook URL" });
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it.each([WEBHOOK, "https://discordapp.com/api/webhooks/123/abc"])(
    "sends a test notification to %s",
    async (webhookUrl) => {
      const res = await POST(request({ webhookUrl }));

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: true });
      expect(mockedSend).toHaveBeenCalledWith(webhookUrl, "octocat");
    }
  );

  it("returns 500 when sending the notification fails", async () => {
    mockedSend.mockRejectedValue(new Error("Discord API error: 404"));

    const res = await POST(request({ webhookUrl: WEBHOOK }));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Discord API error: 404" });
  });
});
