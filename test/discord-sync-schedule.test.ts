import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type User = {
  id: string;
  github_login: string;
  discord_webhook_url: string;
  timezone: string;
  last_discord_notification_at: string | null;
  discord_muted_until: string | null;
};

let users: User[] = [];
const alerts: Array<{ kind: string; login: string }> = [];

vi.mock("@/lib/cron-auth", () => ({ validateCronRequest: () => null }));
vi.mock("@/lib/discord", () => ({
  sendStreakAtRisk: async (_url: string, login: string) => {
    alerts.push({ kind: "risk", login });
  },
  sendMilestoneReached: async (_url: string, login: string) => {
    alerts.push({ kind: "milestone", login });
  },
  sendWeeklySummary: async (_url: string, login: string) => {
    alerts.push({ kind: "weekly", login });
  },
}));
vi.mock("@/lib/public-profile-data", () => ({
  fetchPublicStreak: async () => ({ current: 5, lastCommitDate: "2000-01-01" }),
  fetchPublicContributions: async () => ({ total: 1, data: {} }),
}));

// The route filters in SQL (not alerted in the last 20 hours, not muted), so
// the stand-in table applies the same rules to the rows it returns.
vi.mock("@/lib/supabase", () => {
  function from() {
    let updating: Partial<User> | null = null;
    const api: Record<string, unknown> = {
      select: () => api,
      not: () => api,
      or: () => api,
      order: () => api,
      update: (values: Partial<User>) => ((updating = values), api),
      eq: async (_column: string, id: string) => {
        const row = users.find((user) => user.id === id);
        if (row && updating) Object.assign(row, updating);
        return { error: null };
      },
      range: async () => {
        const cutoff = Date.now() - 20 * 60 * 60 * 1000;
        return {
          data: users.filter(
            (user) =>
              user.last_discord_notification_at === null ||
              Date.parse(user.last_discord_notification_at) < cutoff
          ),
          error: null,
        };
      },
    };
    return api;
  }
  return { supabaseAdmin: { from } };
});

import { GET } from "@/app/api/notifications/discord-sync/route";

const ZONES = [
  "UTC",
  "Asia/Kolkata", // UTC+5:30
  "Asia/Kathmandu", // UTC+5:45
  "America/New_York",
  "America/St_Johns", // UTC-3:30
  "Pacific/Auckland",
  "Asia/Tokyo",
  "America/Los_Angeles",
];

function makeUsers(): User[] {
  return ZONES.map((timezone) => ({
    id: timezone,
    github_login: `dev-${timezone.replace(/\W/g, "-")}`,
    discord_webhook_url: "https://discord.com/api/webhooks/123/abc",
    timezone,
    last_discord_notification_at: null,
    discord_muted_until: null,
  }));
}

async function runCron() {
  await GET(new Request("http://localhost/api/notifications/discord-sync"));
}

describe("discord-sync timezone coverage", () => {
  beforeEach(() => {
    users = makeUsers();
    alerts.length = 0;
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("a single run a day reaches only the members at 20:00 local time", async () => {
    vi.setSystemTime(new Date("2026-12-04T20:00:00Z"));
    await runCron();

    expect(alerts.map((alert) => alert.login)).toEqual(["dev-UTC"]);
  });

  it("an hourly schedule alerts every member exactly once a day", async () => {
    for (let hour = 0; hour < 24; hour++) {
      // Minute 5, as in .github/workflows/discord-alerts.yml.
      vi.setSystemTime(new Date(Date.UTC(2026, 11, 4, hour, 5)));
      await runCron();
    }

    const perMember = new Map<string, number>();
    for (const alert of alerts)
      perMember.set(alert.login, (perMember.get(alert.login) ?? 0) + 1);

    expect([...perMember.keys()].sort()).toEqual(
      users.map((user) => user.github_login).sort()
    );
    expect([...perMember.values()].every((count) => count === 1)).toBe(true);
  });
});

describe("discord-sync schedule", () => {
  const root = process.cwd();

  it("is triggered hourly by a scheduled workflow", () => {
    const workflow = readFileSync(
      join(root, ".github/workflows/discord-alerts.yml"),
      "utf8"
    );
    expect(workflow).toMatch(/cron:\s*"\d+ \* \* \* \*"/);
    expect(workflow).toContain("/api/notifications/discord-sync");
  });

  it("is not also scheduled once a day in vercel.json", () => {
    const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
    const paths = (config.crons as Array<{ path: string }>).map(
      (cron) => cron.path
    );
    expect(paths).not.toContain("/api/notifications/discord-sync");
  });
});
