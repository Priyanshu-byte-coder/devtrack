import { existsSync } from "node:fs";
import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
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

describe("every message", () => {
  const HOOK = "https://discord.com/api/webhooks/1234567890/abc-xyz";
  const messages = {
    test: () => sendTestNotification(HOOK, "testuser"),
    risk: () => sendStreakAtRisk(HOOK, "testuser", 1),
    milestone: () => sendMilestoneReached(HOOK, "testuser", 30),
    weekly: () =>
      sendWeeklySummary(HOOK, "testuser", {
        commits: 10,
        prs: 3,
        activeDays: 5,
      }),
  };
  const send = async (name: keyof typeof messages) => {
    const fetched = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetched);
    await messages[name]();
    return JSON.parse(fetched.mock.calls[0][1].body);
  };

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    ["test", "/dashboard", 0x2fdc6c],
    ["risk", "/dashboard/activity", 0xff7a2a],
    ["milestone", "/dashboard/activity", 0xffbe2e],
    ["weekly", "/dashboard", 0x22d8ff],
  ] as const)(
    "%s comes from Bit and links back",
    async (name, path, colour) => {
      vi.stubEnv("NEXTAUTH_URL", "https://devtrack.example/");
      const { avatar_url, embeds } = await send(name);
      expect(avatar_url).toBe("https://devtrack.example/email/bit.png");
      expect(existsSync("public/email/bit.png")).toBe(true);
      expect(embeds[0].url).toBe(`https://devtrack.example${path}`);
      expect(embeds[0].description).toContain(
        `](https://devtrack.example${path})`
      );
      expect(embeds[0].color).toBe(colour);
      expect(embeds[0].description).toContain("testuser");
    }
  );

  it("uses the live site when the app runs on a private address", async () => {
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000");
    const { avatar_url, embeds } = await send("test");
    expect(avatar_url).toBe("https://devtrack.live/email/bit.png");
    expect(embeds[0].url).toBe("https://devtrack.live/dashboard");
  });

  it("counts one day as one day", async () => {
    const { embeds } = await send("risk");
    expect(embeds[0].description).toContain("**1 day**");
  });

  it("points the milestone picture at a file that exists", async () => {
    const { embeds } = await send("milestone");
    const { pathname } = new URL(embeds[0].image.url);
    expect(existsSync(`public${pathname}`)).toBe(true);
  });
});
