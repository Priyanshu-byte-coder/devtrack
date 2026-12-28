/**
 * The Sunday weekly summary sent by /api/notifications/discord-sync (#4543).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  fetchPublicStreak: vi.fn(),
  fetchPublicContributions: vi.fn(),
  fetchWeeklyMergedPrs: vi.fn(),
  sendWeeklySummary: vi.fn(),
  sendStreakAtRisk: vi.fn(),
  sendMilestoneReached: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.from },
}));

vi.mock("@/lib/public-profile-data", () => ({
  fetchPublicStreak: mocks.fetchPublicStreak,
  fetchPublicContributions: mocks.fetchPublicContributions,
}));

vi.mock("@/lib/weekly-digest", () => ({
  fetchWeeklyMergedPrs: mocks.fetchWeeklyMergedPrs,
}));

vi.mock("@/lib/discord", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/discord")>("@/lib/discord");
  return {
    ...actual,
    sendStreakAtRisk: mocks.sendStreakAtRisk,
    sendMilestoneReached: mocks.sendMilestoneReached,
    sendWeeklySummary: mocks.sendWeeklySummary,
  };
});

const user = {
  id: "u1",
  github_login: "octocat",
  discord_webhook_url: "https://discord.com/api/webhooks/1/token",
  timezone: "UTC",
  last_discord_notification_at: null,
  discord_muted_until: null,
};

/** One page holding `user`; updates resolve without error. */
function usersQuery() {
  const query = {
    select: () => query,
    not: () => query,
    or: () => query,
    gt: () => query,
    order: () => query,
    limit: () => Promise.resolve({ data: [user], error: null }),
    update: () => {
      const update = {
        eq: () => update,
        is: () => update,
        select: () => Promise.resolve({ data: [{ id: user.id }], error: null }),
        then: (resolve: (value: unknown) => void) => resolve({ error: null }),
      };
      return update;
    },
  };
  return query;
}

const cronRequest = () =>
  new Request("http://localhost/api/notifications/discord-sync", {
    headers: { authorization: "Bearer secret" },
  });

/** Contributions on each of the 8 dates a 7-day search can return. */
const eightDays = {
  total: 16,
  data: Object.fromEntries(
    [
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ].map((date) => [date, 2])
  ),
};

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("CRON_SECRET", "secret");
  vi.stubEnv("GITHUB_TOKEN", "gh-token");
  // Sunday 6 December 2026, 20:00 UTC: the weekly summary is due.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-06T20:00:00Z"));
  mocks.from.mockImplementation(usersQuery);
  mocks.fetchPublicStreak.mockResolvedValue({
    current: 0,
    lastCommitDate: "2026-12-06",
  });
  mocks.fetchPublicContributions.mockResolvedValue(eightDays);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("Discord notification claims", () => {
  it("allows only one overlapping invocation to send", async () => {
    let timestamp: string | null = null;
    mocks.from.mockImplementation(() => ({
      ...usersQuery(),
      limit: () =>
        Promise.resolve({
          data: [{ ...user, last_discord_notification_at: timestamp }],
          error: null,
        }),
      update: ({
        last_discord_notification_at: next,
      }: {
        last_discord_notification_at: string | null;
      }) => {
        let expected: string | null = null;
        const update = {
          eq: (_column: string, value: string) => {
            expected = value;
            return update;
          },
          is: () => {
            expected = null;
            return update;
          },
          select: async () => {
            if (timestamp !== expected) return { data: [], error: null };
            timestamp = next;
            return { data: [{ id: user.id }], error: null };
          },
        };
        return update;
      },
    }));
    mocks.fetchWeeklyMergedPrs.mockResolvedValue(3);
    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    const results = await Promise.all([GET(cronRequest()), GET(cronRequest())]);
    expect(results.every((response) => response.status === 200)).toBe(true);
    expect(mocks.sendWeeklySummary).toHaveBeenCalledOnce();
    expect(timestamp).not.toBeNull();
  });
});
describe("GET /api/notifications/discord-sync weekly summary", () => {
  it.each(["streak lookup", "streak alert", "milestone alert"])(
    "still sends the weekly summary after a failed %s",
    async (failure) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      if (failure === "streak lookup") {
        mocks.fetchPublicStreak.mockRejectedValueOnce(
          new Error("lookup failed")
        );
      } else if (failure === "streak alert") {
        mocks.fetchPublicStreak.mockResolvedValueOnce({
          current: 4,
          lastCommitDate: "2026-12-05",
        });
        mocks.sendStreakAtRisk.mockRejectedValueOnce(
          new Error("Discord failed")
        );
      } else {
        mocks.fetchPublicStreak.mockResolvedValueOnce({
          current: 7,
          lastCommitDate: "2026-12-06",
        });
        mocks.sendMilestoneReached.mockRejectedValueOnce(
          new Error("Discord failed")
        );
      }
      mocks.fetchWeeklyMergedPrs.mockResolvedValue(3);
      const { GET } =
        await import("@/app/api/notifications/discord-sync/route");
      const res = await GET(cronRequest());
      expect(mocks.sendWeeklySummary).toHaveBeenCalledOnce();
      expect((await res.json()).notificationsSent).toBe(1);
      expect(log).toHaveBeenCalled();
      log.mockRestore();
    }
  );

  it("records a successful streak alert even when the summary fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.fetchPublicStreak.mockResolvedValueOnce({
      current: 4,
      lastCommitDate: "2026-12-05",
    });
    mocks.sendWeeklySummary.mockRejectedValueOnce(new Error("Discord failed"));
    mocks.fetchWeeklyMergedPrs.mockResolvedValue(3);
    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    const res = await GET(cronRequest());
    expect(mocks.sendStreakAtRisk).toHaveBeenCalledOnce();
    expect((await res.json()).notificationsSent).toBe(1);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
  it("sends the PRs merged this week and at most 7 active days", async () => {
    mocks.fetchWeeklyMergedPrs.mockResolvedValue(3);

    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    const res = await GET(cronRequest());

    expect(res.status).toBe(200);
    expect(mocks.fetchWeeklyMergedPrs).toHaveBeenCalledWith(
      "octocat",
      "gh-token"
    );
    expect(mocks.sendWeeklySummary).toHaveBeenCalledWith(
      user.discord_webhook_url,
      "octocat",
      { commits: 16, prs: 3, activeDays: 7 }
    );
  });

  it("still sends the summary, without a PR count, when the PR search fails", async () => {
    mocks.fetchWeeklyMergedPrs.mockRejectedValue(new Error("rate limited"));

    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    await GET(cronRequest());

    expect(mocks.sendWeeklySummary).toHaveBeenCalledWith(
      user.discord_webhook_url,
      "octocat",
      { commits: 16, prs: null, activeDays: 7 }
    );
  });
});

describe("GET /api/notifications/discord-sync streak timezone", () => {
  afterEach(() => {
    user.timezone = "UTC";
  });

  it.each([
    ["America/Los_Angeles", "America/Los_Angeles", "2026-12-07T04:00:00Z"],
    ["Not/AZone", "UTC", "2026-12-06T20:00:00Z"],
  ])(
    "reads the streak of a %s user on the %s clock",
    async (stored, used, at) => {
      user.timezone = stored;
      vi.setSystemTime(new Date(at));
      mocks.fetchWeeklyMergedPrs.mockResolvedValue(0);

      const { GET } =
        await import("@/app/api/notifications/discord-sync/route");
      await GET(cronRequest());

      // The public streak (server token inside), with the member's freezes
      // looked up by id.
      expect(mocks.fetchPublicStreak).toHaveBeenCalledWith("octocat", {
        id: "u1",
        timezone: used,
      });
    }
  );
});

describe("GET /api/notifications/discord-sync streak-at-risk alert", () => {
  it("stays quiet on a freeze-only day (#4382)", async () => {
    // Committed yesterday, froze today: streak alive, lastCommitDate is
    // yesterday, but the freeze means nothing is at risk.
    mocks.fetchPublicStreak.mockResolvedValue({
      current: 5,
      lastCommitDate: "2026-12-05",
      freezeDates: ["2026-12-06"],
    });
    mocks.fetchWeeklyMergedPrs.mockResolvedValue(0);

    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    const res = await GET(cronRequest());

    expect(res.status).toBe(200);
    expect(mocks.sendStreakAtRisk).not.toHaveBeenCalled();
  });

  it("still warns when today has neither a commit nor a freeze", async () => {
    mocks.fetchPublicStreak.mockResolvedValue({
      current: 5,
      lastCommitDate: "2026-12-05",
      freezeDates: ["2026-12-01"],
    });
    mocks.fetchWeeklyMergedPrs.mockResolvedValue(0);

    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    const res = await GET(cronRequest());

    expect(res.status).toBe(200);
    expect(mocks.sendStreakAtRisk).toHaveBeenCalledWith(
      user.discord_webhook_url,
      "octocat",
      5
    );
  });
});

describe("GET /api/notifications/discord-sync webhook validation", () => {
  const originalWebhookUrl = user.discord_webhook_url;

  afterEach(() => {
    user.discord_webhook_url = originalWebhookUrl;
  });

  it.each([
    "https://discordapp.com/api/webhooks/1/token",
    "https://canary.discord.com/api/webhooks/1/token",
    "https://ptb.discord.com/api/webhooks/1/token",
  ])("processes accepted Discord webhook URL %s", async (webhookUrl) => {
    user.discord_webhook_url = webhookUrl;
    mocks.fetchWeeklyMergedPrs.mockResolvedValue(0);

    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    const res = await GET(cronRequest());

    expect(res.status).toBe(200);
    expect(mocks.sendWeeklySummary).toHaveBeenCalledWith(
      webhookUrl,
      "octocat",
      { commits: 16, prs: 0, activeDays: 7 }
    );
  });

  it.each([
    "https://evil.discord.com/api/webhooks/1/token",
    "https://canary.ptb.discord.com/api/webhooks/1/token",
    "http://discord.com/api/webhooks/1/token",
    "https://discord.com/api/webhooks/1/token/extra",
  ])("skips invalid Discord webhook URL %s", async (webhookUrl) => {
    user.discord_webhook_url = webhookUrl;

    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    const res = await GET(cronRequest());

    expect(res.status).toBe(200);
    expect((await res.json()).processed).toBe(0);
    expect(mocks.sendWeeklySummary).not.toHaveBeenCalled();
  });
});

describe("GET /api/notifications/discord-sync evening window", () => {
  it.each([
    ["20:23", "2026-12-06T20:23:00Z"],
    ["21:23", "2026-12-06T21:23:00Z"],
    ["23:23", "2026-12-06T23:23:00Z"],
  ])(
    "reminds a user whose 20:00 run was missed, at %s local",
    async (_, at) => {
      vi.setSystemTime(new Date(at));
      mocks.fetchPublicStreak.mockResolvedValueOnce({
        current: 4,
        lastCommitDate: "2026-12-05",
      });
      mocks.fetchWeeklyMergedPrs.mockResolvedValue(0);

      const { GET } =
        await import("@/app/api/notifications/discord-sync/route");
      const res = await GET(cronRequest());

      expect(mocks.sendStreakAtRisk).toHaveBeenCalledOnce();
      expect((await res.json()).notificationsSent).toBe(1);
    }
  );

  it.each([
    ["19:23", "2026-12-06T19:23:00Z"],
    ["00:23", "2026-12-07T00:23:00Z"],
    ["08:23", "2026-12-06T08:23:00Z"],
  ])("leaves the user alone at %s local", async (_, at) => {
    vi.setSystemTime(new Date(at));

    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    await GET(cronRequest());

    expect(mocks.fetchPublicStreak).not.toHaveBeenCalled();
    expect(mocks.sendStreakAtRisk).not.toHaveBeenCalled();
    expect(mocks.sendWeeklySummary).not.toHaveBeenCalled();
  });
});
