// @vitest-environment node
/**
 * A closed monthly season is the previous UTC calendar month, not the
 * rolling 30-day board the live leaderboard shows (#4987). On February 1
 * the rolling window starts on January 3 and already includes February
 * activity, so archiving it credits the wrong month at both ends.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  previousSeasonWindow,
  seasonWindow,
} from "@/lib/gamification/season-window";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  store: new Map<string, string>(),
  requests: [] as Array<{ query: string; variables: Record<string, unknown> }>,
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/crypto", () => ({ decryptToken: vi.fn(() => null) }));
vi.mock("@/lib/github-app", () => ({
  resolveServerGitHubToken: async () => "shared-token",
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/metrics-cache", () => {
  const read = (key: string) => {
    const raw = mocks.store.get(key);
    return raw === undefined ? null : JSON.parse(raw);
  };
  return {
    cacheGet: vi.fn(async (key: string) => read(key)),
    cacheGetMany: vi.fn(async (keys: string[]) => keys.map(read)),
    cacheSet: vi.fn(async (key: string, value: unknown) => {
      mocks.store.set(key, JSON.stringify(value));
    }),
    cacheDelete: vi.fn(),
    invalidateLeaderboardCache: vi.fn(),
  };
});
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        in: async () => ({ data: [], error: null }),
      }),
    }),
  },
}));

describe("seasonWindow", () => {
  it("covers a 31-day month from its first day to the next month's first", () => {
    expect(seasonWindow("2027-01")).toEqual({
      season: "2027-01",
      start: "2027-01-01",
      endExclusive: "2027-02-01",
      cacheScope: "season:2027-01",
    });
  });

  it("covers 30-day months and February in leap and non-leap years", () => {
    expect(seasonWindow("2027-04").endExclusive).toBe("2027-05-01");
    expect(seasonWindow("2027-02").endExclusive).toBe("2027-03-01");
    expect(seasonWindow("2028-02").endExclusive).toBe("2028-03-01");
    expect(seasonWindow("2028-02").start).toBe("2028-02-01");
  });

  it("rolls December into January of the next year", () => {
    expect(seasonWindow("2026-12")).toMatchObject({
      start: "2026-12-01",
      endExclusive: "2027-01-01",
    });
  });

  it("names the previous month on the 1st and on a delayed close alike", () => {
    const onTheFirst = previousSeasonWindow(new Date("2027-02-01T00:05:00Z"));
    const delayed = previousSeasonWindow(new Date("2027-02-06T00:05:00Z"));
    expect(delayed).toEqual(onTheFirst);
    expect(onTheFirst.season).toBe("2027-01");
    expect(
      previousSeasonWindow(new Date("2027-01-01T00:05:00Z")).season
    ).toBe("2026-12");
  });
});

describe("leaderboardPlayerRows with a season window", () => {
  const player = [{ id: "u1", github_login: "jan-player", is_sponsor: false }];

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-02-01T00:05:00Z"));
    mocks.store.clear();
    mocks.requests = [];
    mocks.githubRequest.mockReset();
    mocks.githubRequest.mockImplementation(
      async (_url: string, init: { body: string }) => {
        const { query, variables } = JSON.parse(init.body);
        mocks.requests.push({ query, variables });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              user: {
                year: {
                  contributionYears: [2027],
                  contributionCalendar: {
                    weeks: [
                      {
                        contributionDays: [
                          { date: "2027-01-01", contributionCount: 1 },
                          { date: "2027-01-30", contributionCount: 1 },
                          { date: "2027-01-31", contributionCount: 1 },
                          { date: "2027-02-01", contributionCount: 1 },
                        ],
                      },
                    ],
                  },
                },
                period: {
                  totalCommitContributions: 10,
                  totalPullRequestContributions: 2,
                  totalPullRequestReviewContributions: 1,
                  totalRepositoriesWithContributedCommits: 2,
                  pullRequestContributions: { nodes: [] },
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

  it("bounds the contribution query to the calendar month", async () => {
    const { leaderboardPlayerRows } = await import("@/lib/leaderboard");
    const [row] = await leaderboardPlayerRows(player, "month", {
      window: seasonWindow("2027-01"),
    });

    expect(mocks.requests).toHaveLength(1);
    expect(mocks.requests[0].query).toContain("to: $to");
    expect(mocks.requests[0].variables).toMatchObject({
      from: "2027-01-01T00:00:00Z",
      to: "2027-01-31T23:59:59Z",
    });
    // January 1, 30 and 31 count; February 1 belongs to the next season.
    expect(row.activeDays).toBe(3);
    // The streak standing on January 31, not extended by February 1.
    expect(row.streak).toBe(2);
  });

  it("keeps season stats apart from the rolling board's saved stats", async () => {
    const { leaderboardPlayerRows } = await import("@/lib/leaderboard");
    await leaderboardPlayerRows(player, "month", {
      window: seasonWindow("2027-01"),
    });
    expect([...mocks.store.keys()]).toEqual([
      "leaderboard:player:last-good:season:2027-01:jan-player",
    ]);

    // The rolling month board does not reuse the season's stats: it asks
    // GitHub again, with no upper bound, as it always has.
    await leaderboardPlayerRows(player, "month");
    expect(mocks.requests).toHaveLength(2);
    expect(mocks.requests[1].query).not.toContain("to: $to");
    expect(mocks.requests[1].variables).not.toHaveProperty("to");
  });

  it("reuses a closed month's stats on a delayed close instead of refetching", async () => {
    const { leaderboardPlayerRows } = await import("@/lib/leaderboard");
    await leaderboardPlayerRows(player, "month", {
      window: seasonWindow("2027-01"),
    });
    // A month later the window is still the same finished month, so its
    // saved stats are reused however old they are.
    vi.setSystemTime(new Date("2027-03-01T00:05:00Z"));
    const [row] = await leaderboardPlayerRows(player, "month", {
      window: seasonWindow("2027-01"),
    });
    expect(mocks.requests).toHaveLength(1);
    expect(row.activeDays).toBe(3);
  });
});
