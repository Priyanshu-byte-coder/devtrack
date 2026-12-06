/**
 * A freeze covers today like a commit for the Discord alerts (#4382).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchPublicStreak: vi.fn(),
  sendStreakAtRisk: vi.fn(),
  sendMilestoneReached: vi.fn(),
}));

vi.mock("@/lib/supabase", () => {
  const user = {
    id: "user-1",
    github_login: "dev",
    discord_webhook_url: "https://discord.com/api/webhooks/1/token",
    timezone: "UTC",
    last_discord_notification_at: null,
    discord_muted_until: null,
  };
  const query = () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "not", "or", "gt", "order", "update", "eq"])
      q[m] = () => q;
    q.limit = () => Promise.resolve({ data: [user], error: null });
    q.then = (resolve: (v: unknown) => unknown) =>
      Promise.resolve({ error: null }).then(resolve);
    return q;
  };
  return { supabaseAdmin: { from: query } };
});

vi.mock("@/lib/public-profile-data", () => ({
  fetchPublicStreak: mocks.fetchPublicStreak,
  fetchPublicContributions: vi.fn(),
}));

vi.mock("@/lib/discord", () => ({
  sendStreakAtRisk: mocks.sendStreakAtRisk,
  sendMilestoneReached: mocks.sendMilestoneReached,
  sendWeeklySummary: vi.fn(),
}));

const cronRequest = () =>
  new Request("http://localhost/api/notifications/discord-sync", {
    headers: { authorization: "Bearer secret" },
  });

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("CRON_SECRET", "secret");
  // A Wednesday, 20:00 in UTC.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T20:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("GET /api/notifications/discord-sync on a frozen day", () => {
  it("doesn't alert when a freeze covers today", async () => {
    mocks.fetchPublicStreak.mockResolvedValue({
      current: 4,
      lastCommitDate: "2026-12-01",
      freezeDates: ["2026-12-02"],
    });
    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    await GET(cronRequest());
    expect(mocks.sendStreakAtRisk).not.toHaveBeenCalled();
  });

  it("still alerts when today has neither a commit nor a freeze", async () => {
    mocks.fetchPublicStreak.mockResolvedValue({
      current: 4,
      lastCommitDate: "2026-12-01",
      freezeDates: [],
    });
    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    await GET(cronRequest());
    expect(mocks.sendStreakAtRisk).toHaveBeenCalledTimes(1);
  });

  it("still sends a milestone reached on a freeze-only day", async () => {
    mocks.fetchPublicStreak.mockResolvedValue({
      current: 7,
      lastCommitDate: "2026-12-01",
      freezeDates: ["2026-12-02"],
    });
    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    await GET(cronRequest());
    expect(mocks.sendMilestoneReached).toHaveBeenCalledTimes(1);
  });

  it("doesn't send a milestone when today has neither a commit nor a freeze", async () => {
    mocks.fetchPublicStreak.mockResolvedValue({
      current: 7,
      lastCommitDate: "2026-12-01",
      freezeDates: [],
    });
    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    await GET(cronRequest());
    expect(mocks.sendMilestoneReached).not.toHaveBeenCalled();
  });
});
