import "./setup";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { resolveAppUser } from "@/lib/resolve-user";
import { getAllAccounts, getAccountToken } from "@/lib/github-accounts";
import { githubRequest } from "@/lib/github-request";
import { commitTimelineShim } from "./commit-timeline-shim";

const db = vi.hoisted(() => ({
  freezes: [] as { freeze_date: string }[],
  timezone: null as string | null,
}));

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

// after() needs a request scope; here its task just runs straight away.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => task(),
}));
vi.mock("@/lib/server-session", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

vi.mock("@/lib/github-request", async () => {
  const { commitTimelineShim } = await import("./commit-timeline-shim");
  return { githubRequest: vi.fn(commitTimelineShim) };
});

vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: vi.fn().mockReturnValue(false),
  metricsCacheKey: vi.fn().mockImplementation((userId, endpoint, params) => {
    return `metrics:${userId}:${endpoint}:${JSON.stringify(params || {})}`;
  }),
  withMetricsCache: vi
    .fn()
    .mockImplementation((_opts: unknown, fn: () => unknown) => fn()),
  METRICS_CACHE_TTL_SECONDS: { streak: 60 },
}));

vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: vi.fn() }));

vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
}));

vi.mock("@/lib/webhooks", () => ({
  dispatchToAllWebhooks: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    gte: vi
      .fn()
      .mockImplementation(async () => ({ data: db.freezes, error: null })),
    single: vi.fn().mockImplementation(async () => ({
      data: { timezone: db.timezone },
      error: null,
    })),
    upsert: vi.fn().mockResolvedValue({ error: null }),
  },
}));

type Commit = {
  commit: { author: { date: string } };
  repository: { full_name: string };
};

const commit = (date: string, repo = "org/repo-a"): Commit => ({
  commit: { author: { date } },
  repository: { full_name: repo },
});

// Contributions on 13, 14 and 15 June. The streak is counted from GitHub's
// contribution calendar, whose days don't move with the viewer's timezone;
// the timezone decides which day is today.
const thirteenToFifteen = [
  commit("2026-06-15T08:00:00Z"),
  commit("2026-06-14T08:00:00Z"),
  commit("2026-06-13T08:00:00Z"),
];
// 02:00 UTC on 17 June is still the evening of 16 June in Los Angeles.
const losAngelesEvening = new Date("2026-06-17T02:00:00Z");

/**
 * Commit search answers per login, and the contribution calendar is built
 * from it (see commit-timeline-shim); every other GitHub search is empty.
 */
function mockCommits(byLogin: Record<string, Commit[]>) {
  mockFetch.mockImplementation(async (rawUrl: string) => {
    const url = decodeURIComponent(String(rawUrl));
    const login = Object.keys(byLogin).find((name) =>
      url.includes(`author:${name}`)
    );
    const items = url.includes("search/commits") && login ? byLogin[login] : [];
    return {
      ok: true,
      status: 200,
      json: async () => ({ total_count: items.length, items }),
    } as any;
  });
}

async function weeklySummary(query = "") {
  const { GET } = await import("@/app/api/metrics/weekly-summary/route");
  const res = await GET(
    new NextRequest(`http://localhost/api/metrics/weekly-summary${query}`)
  );
  expect(res.status).toBe(200);
  return res.json();
}

async function weeklyStreak(query = "") {
  return (await weeklySummary(query)).streak;
}

async function streakWidgetCurrent(query = "") {
  const { GET } = await import("@/app/api/metrics/streak/route");
  const res = await GET(
    new NextRequest(`http://localhost/api/metrics/streak${query}`)
  );
  expect(res.status).toBe(200);
  return (await res.json()).current;
}

describe("GET /api/metrics/weekly-summary streak", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
    vi.mocked(githubRequest).mockImplementation(commitTimelineShim);
    db.freezes = [];
    db.timezone = null;

    // A Wednesday: "yesterday" is 2026-06-16.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-06-17T12:00:00Z"));

    vi.mocked(getServerSession).mockResolvedValue({
      accessToken: "primary-token",
      githubLogin: "primary-login",
      githubId: "111",
    } as any);
    vi.mocked(resolveAppUser).mockResolvedValue({ id: "user-row-id" });
    vi.mocked(getAllAccounts).mockResolvedValue([
      { githubId: "111", githubLogin: "primary-login", token: "primary-token" },
      { githubId: "222", githubLogin: "linked-login", token: "linked-token" },
    ]);
    vi.mocked(getAccountToken).mockImplementation(async (_userId, accountId) =>
      accountId === "222" ? "linked-token" : null
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts a streak freeze, like /api/metrics/streak", async () => {
    db.freezes = [{ freeze_date: "2026-06-16" }];
    mockCommits({
      "primary-login": [
        commit("2026-06-15T08:00:00Z"),
        commit("2026-06-14T08:00:00Z"),
        commit("2026-06-13T08:00:00Z"),
      ],
    });

    expect(await weeklyStreak()).toBe(4);
    expect(await streakWidgetCurrent()).toBe(4);
  });

  it("looks back a year, not 90 days", async () => {
    const everyDay = Array.from({ length: 121 }, (_, i) =>
      commit(new Date(Date.UTC(2026, 5, 17 - i, 8)).toISOString())
    );
    mockCommits({ "primary-login": everyDay });

    expect(await weeklyStreak()).toBe(121);
    expect(await streakWidgetCurrent()).toBe(121);
  });

  it("judges today on the browser's clock", async () => {
    vi.setSystemTime(losAngelesEvening);
    mockCommits({ "primary-login": thirteenToFifteen });

    // 15 June is yesterday in Los Angeles but two days ago in UTC.
    expect(await weeklyStreak("?timezone=America%2FLos_Angeles")).toBe(3);
    expect(await streakWidgetCurrent("?timezone=America%2FLos_Angeles")).toBe(
      3
    );
    expect(await weeklyStreak()).toBe(0);
  });

  it("prefers the saved time zone over the browser's", async () => {
    vi.setSystemTime(losAngelesEvening);
    db.timezone = "America/Los_Angeles";
    mockCommits({ "primary-login": thirteenToFifteen });

    const summary = await weeklySummary("?timezone=UTC");
    expect(summary.streak).toBe(3);
    expect(summary.daysIntoWeek).toBe(2); // Tuesday in Los Angeles, Wednesday in UTC
    expect(summary.dailyCommits.at(-1).date).toBe("2026-06-16");
  });

  it("joins linked accounts' days into one streak in the combined view", async () => {
    mockCommits({
      "primary-login": [
        commit("2026-06-17T08:00:00Z"),
        commit("2026-06-15T08:00:00Z"),
      ],
      "linked-login": [commit("2026-06-16T09:00:00Z", "org/repo-b")],
    });

    expect(await weeklyStreak("?accountId=combined")).toBe(3);
    expect(await streakWidgetCurrent("?accountId=combined")).toBe(3);
  });

  it("rejects an invalid browser time zone", async () => {
    mockCommits({ "primary-login": [commit("2026-06-16T08:00:00Z")] });

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/weekly-summary?timezone=Not%2FAZone"
      )
    );

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid timezone");
  });

  it("returns 401 token_expired when streak contribution lookup fails with 401", async () => {
    mockCommits({ "primary-login": [commit("2026-06-16T08:00:00Z")] });
    vi.mocked(githubRequest).mockImplementation(async (input, init) => {
      if (String(init?.body ?? "").includes("query StreakDays")) {
        return new Response(JSON.stringify({ message: "Bad credentials" }), {
          status: 401,
        });
      }
      return commitTimelineShim(input, init);
    });

    const { GET } = await import("@/app/api/metrics/weekly-summary/route");
    const res = await GET(
      new NextRequest("http://localhost/api/metrics/weekly-summary")
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "token_expired" });
  });

  it("returns 401 token_expired from /api/metrics/streak on single-account and combined 401 errors", async () => {
    vi.mocked(githubRequest).mockImplementation(async (input, init) => {
      if (String(init?.body ?? "").includes("query StreakDays")) {
        return new Response(JSON.stringify({ message: "Bad credentials" }), {
          status: 401,
        });
      }
      return commitTimelineShim(input, init);
    });

    const { GET } = await import("@/app/api/metrics/streak/route");

    for (const query of ["", "?accountId=111", "?accountId=combined"]) {
      const res = await GET(
        new NextRequest(`http://localhost/api/metrics/streak${query}`)
      );
      expect(res.status, `query=${query || "(primary)"}`).toBe(401);
      expect(await res.json(), `query=${query || "(primary)"}`).toEqual({
        error: "token_expired",
      });
    }
  });
});
