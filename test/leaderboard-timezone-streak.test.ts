/**
 * Leaderboard contribution queries must extend past today's UTC date (to
 * UTC+14) and evaluate streaks/active days in each player's saved timezone so
 * leaderboard stats agree with contribution-days, profile, and streak badges.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  users: [] as Array<{
    id: string;
    github_login: string;
    is_sponsor: boolean;
    timezone?: string | null;
  }>,
  selectedColumns: [] as string[],
}));

vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/crypto", () => ({ decryptToken: vi.fn(() => null) }));
vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: vi.fn(),
  cacheGetMany: vi.fn(async (keys: string[]) => keys.map(() => null)),
  cacheSet: vi.fn(),
  cacheDelete: vi.fn(),
  invalidateLeaderboardCache: vi.fn(),
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/supabase", () => {
  const query = (table: string) => {
    const chain: Record<string, unknown> = {};
    const result =
      table === "users"
        ? { data: mocks.users, error: null }
        : { data: [], error: null };
    chain.select = (columns: string) => {
      if (table === "users") mocks.selectedColumns.push(columns);
      return chain;
    };
    for (const m of ["eq", "in", "order"]) chain[m] = () => chain;
    chain.limit = () => Promise.resolve(result);
    chain.then = (resolve: (v: unknown) => void) => resolve(result);
    return chain;
  };
  return { supabaseAdmin: { from: query } };
});

const calendars: Record<string, string[]> = {
  // In Asia/Kolkata at 2026-12-28T20:00Z, local date is 2026-12-29.
  // Missed 2026-12-28, committed on 2026-12-29 (plus 2026-12-30 which is future).
  india: ["2026-12-27", "2026-12-29", "2026-12-30"],
  // Missing timezone falls back to UTC (2026-12-28); 2026-12-29 is future in UTC.
  utcuser: ["2026-12-27", "2026-12-29"],
  // Invalid legacy timezone also falls back safely to UTC.
  badtz: ["2026-12-27", "2026-12-28", "2026-12-29"],
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-28T20:00:00Z"));
  process.env.GITHUB_TOKEN = "test-token";
  mocks.selectedColumns = [];
  mocks.users = [
    {
      id: "u-india",
      github_login: "india",
      is_sponsor: false,
      timezone: "Asia/Kolkata",
    },
    {
      id: "u-utc",
      github_login: "utcuser",
      is_sponsor: false,
      timezone: null,
    },
    {
      id: "u-badtz",
      github_login: "badtz",
      is_sponsor: false,
      timezone: "Not/A_Zone",
    },
  ];
  mocks.githubRequest.mockReset();
  mocks.githubRequest.mockImplementation(
    async (_url: string, init: { body: string }) => {
      const { variables } = JSON.parse(init.body) as {
        variables: { login: string };
      };
      const dates = calendars[variables.login] ?? [];
      return {
        ok: true,
        json: async () => ({
          data: {
            user: {
              year: {
                contributionYears: [2026],
                contributionCalendar: {
                  weeks: [
                    {
                      contributionDays: dates.map((date) => ({
                        date,
                        contributionCount: 2,
                      })),
                    },
                  ],
                },
                commitContributionsByRepository: [],
              },
              period: {
                totalCommitContributions: dates.length * 2,
                totalPullRequestContributions: 0,
                totalPullRequestReviewContributions: 0,
                totalRepositoriesWithContributedCommits: 1,
              },
            },
          },
        }),
      };
    }
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("buildLeaderboard timezone-aware boundaries and streaks", () => {
  it("requests a UTC+14 to bound, selects user timezones, and ignores future local dates", async () => {
    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const payload = await buildLeaderboard({ period: "week" });
    const by = (login: string) =>
      payload.leaders.commits.find((entry) => entry.username === login)!;

    expect(mocks.selectedColumns.some((c) => c.includes("timezone"))).toBe(
      true
    );

    const requestBody = JSON.parse(
      mocks.githubRequest.mock.calls[0][1].body
    ) as {
      query: string;
      variables: { to: string };
    };
    expect(requestBody.query).toContain("$to: DateTime!");
    expect(requestBody.query).toContain(
      "year: contributionsCollection(from: $yearAgo, to: $to)"
    );
    expect(requestBody.query).toContain(
      "period: contributionsCollection(from: $from, to: $to)"
    );
    expect(requestBody.variables.to).toBe("2026-12-29T10:00:00.000Z");

    // Asia/Kolkata local today is 2026-12-29: 2026-12-29 counts (streak 1),
    // while future date 2026-12-30 is ignored (activeDays = 2, not 3).
    expect(by("india")).toMatchObject({ streak: 1, activeDays: 2 });

    // Missing timezone falls back to UTC (2026-12-28): 2026-12-29 is future and
    // excluded, while 2026-12-27 (UTC yesterday) keeps streak at 1.
    expect(by("utcuser")).toMatchObject({ streak: 1, activeDays: 1 });

    // Invalid timezone also falls back to UTC: 2026-12-27 and 2026-12-28 count
    // (streak 2, activeDays 2), and 2026-12-29 is ignored.
    expect(by("badtz")).toMatchObject({ streak: 2, activeDays: 2 });
  });

  it("evaluates calculateCurrentStreak in the player's timezone when UTC is ahead a day", async () => {
    vi.setSystemTime(new Date("2026-12-29T01:00:00Z"));
    mocks.users = [
      {
        id: "u-ny",
        github_login: "nyuser",
        is_sponsor: false,
        timezone: "America/New_York",
      },
    ];
    // At 2026-12-29T01:00Z it is 2026-12-28 in America/New_York (EST), so
    // 2026-12-26 and 2026-12-27 are a live 2-day streak ending yesterday.
    // A UTC-only calculation sees today as 2026-12-29 and returns 0.
    calendars.nyuser = ["2026-12-26", "2026-12-27"];

    const { buildLeaderboard } = await import("@/lib/leaderboard");
    const payload = await buildLeaderboard({ period: "week" });
    const entry = payload.leaders.commits.find((e) => e.username === "nyuser")!;

    expect(entry).toMatchObject({ streak: 2, activeDays: 2 });
  });
});
