/**
 * Every public streak is counted from contribution days, like the leaderboard
 * (#5048): the README badge showed 15 while the profile and leaderboard
 * showed 31 for the same member, because the badge counted commit days from
 * a capped commit search.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  activeContributionDays,
  fetchContributionDays,
  fetchPublicContributionDays,
} from "@/lib/contribution-days";
import {
  fetchPublicProfile,
  fetchPublicStreak,
} from "@/lib/public-profile-data";
import { GET as streakBadge } from "@/app/api/badge/streak-shield/route";
import { isGitHubBusyError } from "@/lib/github-busy";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import { commitCollections } from "./contribution-collections-shim";

type Day = Record<string, number>;

const state = vi.hoisted(() => ({
  /** Contributions per calendar day, and README commits per day, by login. */
  calendars: new Map<string, { days: Day; readme: Day }>(),
  user: { id: "member-1", timezone: "America/Los_Angeles" as string | null },
  freezes: [] as string[],
  /** On the leaderboard, with a token that also sees private work. */
  onBoard: false,
  tokenWorks: true,
  gitHubDown: false,
  privateDays: {} as Record<string, number>,
  savedStreak: 0,
  graphqlBodies: [] as string[],
}));

vi.mock("@/lib/github-app", () => ({
  resolveServerGitHubToken: vi.fn().mockResolvedValue("server-token"),
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: vi.fn(async (url: string, init?: RequestInit) => {
    if (url !== "https://api.github.com/graphql") {
      if (url.includes("/users/")) return Response.json({ public_gists: 0 });
      throw new Error(`Unexpected GitHub request: ${url}`);
    }
    const body = String(init?.body);
    state.graphqlBodies.push(body);
    const { query, variables } = JSON.parse(body) as {
      query: string;
      variables: { login: string; to?: string };
    };
    if (body.includes("query ProfileStats")) {
      return Response.json({
        data: {
          publicPrs: { issueCount: 0 },
          user: {
            repositories: { nodes: [] },
            recent: { commitContributionsByRepository: [] },
          },
        },
      });
    }
    if (!body.includes("query StreakDays"))
      throw new Error("Unexpected GraphQL query");
    const login = variables.login;
    if (state.gitHubDown) return new Response("", { status: 504 });
    const cal = state.calendars.get(login.toLowerCase());
    const own = JSON.stringify(init?.headers).includes("member-token");
    if (own && !state.tokenWorks)
      return new Response("Bad credentials", { status: 401 });
    if (!cal)
      return Response.json({
        data: { user: null },
        errors: [{ type: "NOT_FOUND", message: "no such user" }],
      });
    const { year, ...collections } = commitCollections(query, variables, {
      // GitHub keeps the login's own casing; the match ignores it.
      [`${login.toUpperCase()}/${login}`]: cal.readme,
    });
    // GitHub leaves out days after `to`, which defaults to now in UTC.
    const lastDay = (variables.to ?? new Date().toISOString()).slice(0, 10);
    return Response.json({
      data: {
        user: {
          ...collections,
          year: {
            ...year,
            contributionCalendar: {
              weeks: [
                {
                  contributionDays: Object.entries({
                    ...cal.days,
                    ...(own ? state.privateDays : {}),
                  })
                    .filter(([date]) => date <= lastDay)
                    .map(([date, contributionCount]) => ({
                      date,
                      contributionCount,
                    })),
                },
              ],
            },
          },
        },
      },
    });
  }),
}));

/** A query builder: every call chains; awaiting gives rows, single() a row. */
function query(table: string): unknown {
  const rows =
    table === "streak_freezes"
      ? state.freezes.map((freeze_date) => ({ freeze_date }))
      : state.onBoard && table === "users"
        ? [{ id: state.user.id }]
        : state.onBoard && table === "user_tokens"
          ? [{ encrypted_token: "x", token_iv: "y" }]
          : [];
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "ilike", "order", "limit", "gte"])
    q[m] = () => q;
  q.single = async () => ({
    data: table === "users" ? state.user : null,
    error: null,
  });
  q.then = (resolve: (v: unknown) => void) =>
    resolve({ data: rows, error: null });
  return q;
}

vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: { from: (table: string) => query(table) },
  getUserByUsername: vi.fn(async (login: string) => ({
    ...state.user,
    github_login: login,
    pinned_repos: [],
    show_weekly_goals: false,
  })),
}));
vi.mock("@/lib/crypto", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/crypto")>()),
  decryptToken: () => "member-token",
}));
vi.mock("@/lib/leaderboard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/leaderboard")>()),
  getSavedPlayerStats: async () => ({ streak: state.savedStreak }),
}));
vi.mock("@/lib/badge-validation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/badge-validation")>()),
  isRegisteredDevTrackUser: vi.fn().mockResolvedValue(true),
  isPublicBadgeWidgetEnabled: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/redis-cache-helper", () => ({
  getCachedData: vi.fn().mockResolvedValue(null),
  setCachedData: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/pinned-repos", () => ({
  fetchPinnedRepoDetails: vi.fn().mockResolvedValue([]),
}));

/** `n` days before `day`, as YYYY-MM-DD. */
function before(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function activeRange(from: string, to: string, count = 1): Day {
  const days: Day = {};
  for (let d = from; d <= to; d = before(d, -1)) days[d] = count;
  return days;
}

async function badgeNumbers(login: string) {
  const res = await streakBadge(
    new NextRequest(
      `https://devtrack.live/api/badge/streak-shield?user=${login}`
    )
  );
  expect(res.status).toBe(200);
  const title = (await res.text()).match(/<title>(.*?)<\/title>/)?.[1] ?? "";
  const match = title.match(/^DevTrack: (\d+)-day streak, best (\d+) days?$/);
  expect(match, title).not.toBeNull();
  return { current: Number(match![1]), longest: Number(match![2]) };
}

let loginSeq = 0;
/** A fresh login per test, so the shared cache never carries over. */
function nextLogin(): string {
  loginSeq += 1;
  return `streaker${loginSeq}`;
}

beforeEach(() => {
  state.calendars.clear();
  state.freezes = [];
  state.graphqlBodies = [];
  state.onBoard = false;
  state.tokenWorks = true;
  state.gitHubDown = false;
  state.privateDays = {};
  state.savedStreak = 0;
  state.user = { id: "member-1", timezone: "America/Los_Angeles" };
  // 03:00 UTC on 10 December is still the evening of 9 December in Los
  // Angeles: today there is 2026-12-09, yesterday 2026-12-08.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T03:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("one streak on every public surface", () => {
  it("gives the badge, profile and digest/Discord the same numbers", async () => {
    const login = nextLogin();
    state.calendars.set(login, {
      days: {
        // A 10-day run: the longest.
        ...activeRange("2026-11-20", "2026-11-29", 3),
        // 30 Nov: nothing. 1 Dec: only a profile README commit.
        "2026-12-01": 1,
        "2026-12-02": 2,
        "2026-12-03": 1,
        // 4 Dec: nothing, but a streak freeze covers it.
        "2026-12-05": 4,
        "2026-12-06": 1,
        // README commits plus real work still counts.
        "2026-12-07": 3,
        "2026-12-08": 1,
        // 9 Dec (today in Los Angeles): nothing yet.
      },
      readme: { "2026-12-01": 1, "2026-12-07": 1 },
    });
    state.freezes = ["2026-12-04"];

    // 2 to 8 December with the freeze. Counting the README-only day would
    // make it 8; counting today on the UTC clock would make it 0.
    const expected = { current: 7, longest: 10 };

    const badge = await badgeNumbers(login);
    const profile = await fetchPublicProfile(login);
    // Discord passes the member it already loaded; the digest may not.
    const discord = await fetchPublicStreak(login, {
      id: "member-1",
      timezone: "America/Los_Angeles",
    });
    const digest = await fetchPublicStreak(login);

    expect(badge).toEqual(expected);
    expect(profile?.streak).toMatchObject({ ...expected, complete: true });
    expect(discord).toMatchObject(expected);
    expect(digest).toMatchObject(expected);

    // One calendar request served all four: the cache is shared per login.
    const calendarRequests = state.graphqlBodies.filter((b) =>
      b.includes("query StreakDays")
    );
    expect(calendarRequests).toHaveLength(1);
  });

  describe("for someone on the leaderboard", () => {
    // Public work on two days; private work on the days around them.
    const setUp = () => {
      const login = nextLogin();
      state.user = { id: `member-${login}`, timezone: "UTC" };
      state.calendars.set(login, {
        days: { "2026-12-08": 1, "2026-12-09": 1 },
        readme: {},
      });
      state.privateDays = activeRange("2026-11-20", "2026-12-07");
      return login;
    };

    it("counts private work, on the profile and the badge alike", async () => {
      const login = setUp();
      state.onBoard = true;
      const expected = { current: 20, longest: 20 };
      expect(await badgeNumbers(login)).toEqual(expected);
      expect((await fetchPublicProfile(login))?.streak).toMatchObject(expected);
    });

    it("keeps the leaderboard's last count when their token fails", async () => {
      const login = setUp();
      state.onBoard = true;
      state.tokenWorks = false;
      state.savedStreak = 19;
      const expected = { current: 19, longest: 19 };
      expect(await badgeNumbers(login)).toEqual(expected);
      expect((await fetchPublicProfile(login))?.streak).toMatchObject(expected);
    });

    it("still shows a profile whose calendar GitHub can't answer", async () => {
      const login = setUp();
      state.onBoard = true;
      state.gitHubDown = true;
      state.savedStreak = 19;
      expect((await fetchPublicProfile(login))?.streak).toMatchObject({
        current: 19,
        longest: 19,
        complete: false,
      });
    });

    it("says GitHub is busy when there is no saved streak either", async () => {
      const login = setUp();
      state.gitHubDown = true;
      const error = await fetchPublicStreak(login).catch((e: unknown) => e);
      expect(isGitHubBusyError(error)).toBe(true);
    });

    it("never counts private work for someone who isn't on it", async () => {
      const login = setUp();
      state.savedStreak = 19;
      const expected = { current: 2, longest: 2 };
      expect(await badgeNumbers(login)).toEqual(expected);
      expect((await fetchPublicProfile(login))?.streak).toMatchObject(expected);
    });
  });

  it("ends the current streak at a two-day gap a few days ago", async () => {
    const login = nextLogin();
    const today = "2026-12-09";
    state.calendars.set(login, {
      days: {
        ...activeRange(before(today, 9), before(today, 6)),
        // before(today, 5) and before(today, 4): nothing.
        ...activeRange(before(today, 3), before(today, 1)),
      },
      readme: {},
    });

    const streak = await fetchPublicStreak(login);

    expect(streak).toMatchObject({ current: 3, longest: 4 });
    expect(await badgeNumbers(login)).toEqual({ current: 3, longest: 4 });
  });

  it("doesn't let README-only days keep a streak alive", async () => {
    const login = nextLogin();
    state.calendars.set(login, {
      // Real work on 5 and 6 Dec; 7 and 8 Dec only README auto-commits.
      days: {
        "2026-12-05": 2,
        "2026-12-06": 1,
        "2026-12-07": 2,
        "2026-12-08": 1,
      },
      readme: { "2026-12-07": 2, "2026-12-08": 1 },
    });

    const streak = await fetchPublicStreak(login);

    expect(streak).toMatchObject({
      current: 0,
      longest: 2,
      lastCommitDate: "2026-12-06",
    });
  });
});

describe("a year of README commits (#5512)", () => {
  it("counts none of them towards the badge's best streak", async () => {
    const login = nextLogin();
    state.calendars.set(login, {
      days: {
        ...activeRange("2025-12-11", "2026-12-09"),
        // The only coding, long before the newest 100 README days.
        ...activeRange("2026-03-01", "2026-03-04", 3),
      },
      readme: activeRange("2025-12-11", "2026-12-09"),
    });

    expect(await badgeNumbers(login)).toEqual({ current: 0, longest: 4 });
  });
});

describe("today in time zones away from UTC", () => {
  it.each([
    ["Asia/Kolkata", "2026-12-09T18:45:00Z"],
    ["Australia/Sydney", "2026-12-09T23:00:00Z"],
    ["Pacific/Kiritimati", "2026-12-09T10:00:00Z"],
  ])(
    "counts a commit made today in %s before UTC gets there",
    async (timezone, now) => {
      vi.setSystemTime(new Date(now));
      state.user.timezone = timezone;
      const login = nextLogin();
      state.calendars.set(login, {
        days: { "2026-12-07": 1, "2026-12-08": 0, "2026-12-10": 2 },
        readme: {},
      });

      expect(await fetchPublicStreak(login)).toMatchObject({
        current: 1,
        lastCommitDate: "2026-12-10",
      });
    }
  );

  it.each(["UTC", "America/Los_Angeles"])(
    "leaves tomorrow out without ending the streak in %s",
    async (timezone) => {
      vi.setSystemTime(new Date("2026-12-09T18:45:00Z"));
      state.user.timezone = timezone;
      const login = nextLogin();
      state.calendars.set(login, {
        days: activeRange("2026-12-07", "2026-12-10"),
        readme: {},
      });

      expect(await fetchPublicStreak(login)).toMatchObject({
        current: 3,
        longest: 3,
        lastCommitDate: "2026-12-09",
        totalActiveDays: 3,
      });
    }
  );
});

describe("activeContributionDays", () => {
  const year = (days: Day, readmeRepo: string, readme: Day) => ({
    contributionCalendar: {
      weeks: [
        {
          contributionDays: Object.entries(days).map(
            ([date, contributionCount]) => ({ date, contributionCount })
          ),
        },
      ],
    },
    commitContributionsByRepository: [
      {
        repository: { nameWithOwner: readmeRepo },
        contributions: {
          totalCount: 1,
          nodes: Object.entries(readme).map(([day, commitCount]) => ({
            occurredAt: `${day}T08:00:00Z`,
            commitCount,
          })),
        },
      },
    ],
  });

  it("keeps days with more than README commits, drops README-only and empty days", () => {
    expect(
      activeContributionDays(
        "Dev",
        year({ "2026-12-01": 0, "2026-12-02": 2, "2026-12-03": 3 }, "dev/DEV", {
          "2026-12-02": 2,
          "2026-12-03": 2,
        })
      )
    ).toEqual(["2026-12-03"]);
  });

  it("only treats the member's own login/login repository as the README", () => {
    expect(
      activeContributionDays(
        "dev",
        year({ "2026-12-02": 2 }, "dev/dotfiles", { "2026-12-02": 2 })
      )
    ).toEqual(["2026-12-02"]);
  });
});

describe("fetching contribution days", () => {
  it("shares one public cache entry per login, whatever its casing", async () => {
    const login = nextLogin();
    state.calendars.set(login, { days: { "2026-12-08": 1 }, readme: {} });

    await fetchPublicContributionDays(login);
    const again = await fetchPublicContributionDays(login.toUpperCase());

    expect([...again]).toEqual(["2026-12-08"]);
    expect(again.complete).toBe(true);
    expect(
      state.graphqlBodies.filter((b) => b.includes("query StreakDays"))
    ).toHaveLength(1);
  });

  it("keeps the dashboard's own-token view apart from the public one", async () => {
    const login = nextLogin();
    state.calendars.set(login, { days: { "2026-12-08": 1 }, readme: {} });

    await fetchPublicContributionDays(login);
    await fetchContributionDays(login, "user-token", {
      bypass: false,
      userId: "github-42",
    });

    expect(
      state.graphqlBodies.filter((b) => b.includes("query StreakDays"))
    ).toHaveLength(2);
  });

  it("asks for the leaderboard's year, up to today in UTC+14", async () => {
    const login = nextLogin();
    state.calendars.set(login, { days: {}, readme: {} });

    await fetchPublicContributionDays(login);

    const body = JSON.parse(state.graphqlBodies[0]) as {
      variables: { login: string; yearAgo: string; to: string };
    };
    expect(body.variables).toEqual({
      login,
      yearAgo: new Date(Date.now() - 365 * 86_400_000).toISOString(),
      to: "2026-12-10T17:00:00.000Z",
    });
  });

  it("fails rather than reporting no activity for an unknown login", async () => {
    await expect(fetchPublicContributionDays(nextLogin())).rejects.toThrow(
      /no such user/
    );
  });

  it("turns GraphQL's own rate limit into a rate-limit error", async () => {
    const { githubRequest } = await import("@/lib/github-request");
    vi.mocked(githubRequest).mockResolvedValueOnce(
      Response.json({
        data: null,
        errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }],
      })
    );

    await expect(
      fetchPublicContributionDays(nextLogin())
    ).rejects.toBeInstanceOf(GitHubRateLimitError);
  });
});
