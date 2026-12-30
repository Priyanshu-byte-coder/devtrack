import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  isValidDiscordWebhookUrl,
  sendDiscordWebhook,
  sendTestNotification,
  sendStreakAtRisk,
  sendMilestoneReached,
  sendWeeklySummary,
} from "../src/lib/discord";

describe("isValidDiscordWebhookUrl", () => {
  it.each([
    "https://discord.com/api/webhooks/1234567890/abc-DEF_123",
    "https://canary.discord.com/api/webhooks/1234567890/abc-DEF_123",
    "https://ptb.discord.com/api/webhooks/1234567890/abc-DEF_123",
    "https://discordapp.com/api/webhooks/1234567890/abc-DEF_123",
  ])("accepts %s", (url) => {
    expect(isValidDiscordWebhookUrl(url)).toBe(true);
  });

  it.each([
    "http://discord.com/api/webhooks/1234567890/abc",
    "https://example.com/api/webhooks/1234567890/abc",
    "https://evil.discord.com/api/webhooks/1234567890/abc",
    "https://canary.ptb.discord.com/api/webhooks/1234567890/abc",
    "https://discord.com/api/webhooks/abc/token",
    "https://discord.com/api/webhooks/1234567890/token/",
    "https://discord.com/api/webhooks/1234567890/token/extra",
    "https://discord.com/api/webhooks/1234567890/token?wait=true",
    "not-a-url",
    "",
    null,
    undefined,
    123,
    {},
  ])("rejects %j", (url) => {
    expect(isValidDiscordWebhookUrl(url)).toBe(false);
  });
});

describe("sendDiscordWebhook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns true when fetch succeeds", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", mockFetch);

    const result = await sendDiscordWebhook(
      "https://discord.com/api/webhooks/1234567890/abc-xyz",
      { test: "payload" }
    );
    expect(result).toBe(true);
  });

  it("throws error when fetch fails", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue({ ok: false, status: 400, statusText: "Bad Request" });
    vi.stubGlobal("fetch", mockFetch);

    await expect(
      sendDiscordWebhook(
        "https://discord.com/api/webhooks/1234567890/abc-xyz",
        { test: "payload" }
      )
    ).rejects.toThrow("Discord Webhook failed: 400 Bad Request");
  });
});

describe("sendTestNotification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends test notification successfully", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", mockFetch);

    const result = await sendTestNotification(
      "https://discord.com/api/webhooks/1234567890/abc-xyz",
      "testuser"
    );
    expect(result).toBe(true);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://discord.com/api/webhooks/1234567890/abc-xyz",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json" },
      })
    );
  });
});

describe("sendStreakAtRisk", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends streak at risk notification", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", mockFetch);

    const result = await sendStreakAtRisk(
      "https://discord.com/api/webhooks/1234567890/abc-xyz",
      "testuser",
      5
    );
    expect(result).toBe(true);
  });
});

describe("sendMilestoneReached", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends milestone notification", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", mockFetch);

    const result = await sendMilestoneReached(
      "https://discord.com/api/webhooks/1234567890/abc-xyz",
      "testuser",
      30
    );
    expect(result).toBe(true);
  });
});

describe("sendWeeklySummary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends weekly summary notification", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", mockFetch);

    const result = await sendWeeklySummary(
      "https://discord.com/api/webhooks/1234567890/abc-xyz",
      "testuser",
      { commits: 10, prs: 3, activeDays: 5 }
    );
    expect(result).toBe(true);
  });

  it("leaves out the Pull Requests field when the count is unavailable", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", mockFetch);

    await sendWeeklySummary(
      "https://discord.com/api/webhooks/1234567890/abc-xyz",
      "testuser",
      { commits: 10, prs: null, activeDays: 5 }
    );

    const { fields } = JSON.parse(mockFetch.mock.calls[0][1].body).embeds[0];
    expect(fields.map((f: { name: string }) => f.name)).toEqual([
      "Commits",
      "Active Days",
    ]);
  });
});
