// @vitest-environment node
/**
 * The leaderboard-refresh job builds each board over several short calls
 * (#5047): one board took over 60 seconds and Netlify stopped the call. The
 * boards it saves must equal a single full build, and a call stopped
 * part-way must leave the saved board alone and let the next run finish.
 *
 * Drives the real route and build code; GitHub, Redis, Supabase and the
 * cron lease are stand-ins. Each GitHub request moves the clock 1.5s, so
 * the 20-second budget cuts a board into a few calls.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  /** Redis: values are stored as JSON, like Upstash. */
  store: new Map<string, string>(),
  ttls: new Map<string, number>(),
  players: [] as Array<{
    id: string;
    github_login: string;
    is_sponsor: boolean;
  }>,
  /** Makes the next user_tokens query fail once this many have run. */
  failTokensAfter: Infinity,
  tokenQueries: 0,
  /** How far each GitHub request moves the clock. */
  tickMs: 1500,
  /** The lease: the cursor survives only when a call finishes it. */
  leaseCursor: null as string | null,
  finish: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/crypto", () => ({ decryptToken: vi.fn(() => null) }));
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
    cacheSet: vi.fn(async (key: string, value: unknown, ttl: number) => {
      mocks.store.set(key, JSON.stringify(value));
      mocks.ttls.set(key, ttl);
    }),
    cacheDelete: vi.fn(),
    invalidateLeaderboardCache: vi.fn(),
  };
});
vi.mock("@/lib/supabase", () => {
  const from = (table: string) => {
    const result = () =>
      table === "users"
        ? Promise.resolve({ data: [...mocks.players], error: null })
        : ++mocks.tokenQueries > mocks.failTokensAfter
          ? Promise.reject(new Error("connection reset"))
          : Promise.resolve({ data: [], error: null });
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order"]) chain[m] = () => chain;
    chain.limit = result;
    chain.then = (
      resolve: (v: unknown) => void,
      reject: (e: unknown) => void
    ) => result().then(resolve, reject);
    return chain;
  };
  return { supabaseAdmin: { from } };
});
vi.mock("@/lib/cron-batch", () => ({
  claimCronBatch: vi.fn(async () => ({
    cursor: mocks.leaseCursor,
    finish: async (next: string | null) => {
      mocks.finish(next);
      mocks.leaseCursor = next;
    },
  })),
}));

const START = new Date("2026-12-16T12:00:00Z");
const PERIODS = ["all", "month", "week"] as const;
const SECRET = "test-cron-secret";

const day = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

/** Deterministic GitHub data per player, with ties and a README bot. */
function contributionsFor(login: string) {
  const n = Number(login.replace(/\D/g, ""));
  // dev6 copies dev5 exactly, so their order rests on the tie-breaks.
  const k = n === 6 ? 5 : n;
  const streak = k % 9;
  const readme =
    k === 3
      ? [
          {
            repository: { nameWithOwner: `${login}/${login}` },
            contributions: {
              totalCount: 4,
              nodes: [{ occurredAt: `${day(0)}T01:00:00Z`, commitCount: 4 }],
            },
          },
        ]
      : [];
  return {
    user: {
      year: {
        contributionYears: [2025, 2026],
        contributionCalendar: {
          weeks: [
            {
              contributionDays: Array.from({ length: 30 }, (_, i) => ({
                date: day(i),
                contributionCount: i < streak || i % 4 === 0 ? 1 + (k % 3) : 0,
              })),
            },
          ],
        },
        commitContributionsByRepository: readme,
      },
      period: {
        totalCommitContributions: (k * 37) % 101,
        totalPullRequestContributions: (k * 13) % 17,
        totalPullRequestReviewContributions: k % 5,
        totalRepositoriesWithContributedCommits: 1 + (k % 4),
        pullRequestContributions: {
          nodes: [
            {
              pullRequest: {
                merged: true,
                mergedBy: { __typename: "User", login: "maintainer" },
                reviews: { nodes: [] },
              },
            },
            {
              pullRequest: {
                merged: k % 2 === 0,
                mergedBy: { __typename: "User", login },
                reviews: { nodes: [] },
              },
            },
          ],
        },
      },
    },
  };
}

function allTimeFor(login: string) {
  const n = Number(login.replace(/\D/g, ""));
  const k = n === 6 ? 5 : n;
  const year = (offset: number) => ({
    totalCommitContributions: k * 11 + offset,
    totalPullRequestContributions: k + offset,
    totalPullRequestReviewContributions: k % 7,
  });
  return { user: { y2025: year(3), y2026: year(5) } };
}

function players(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `u${i + 1}`,
    github_login: `dev${i + 1}`,
    is_sponsor: i === 1,
  }));
}

function oldBoard(period: string) {
  return {
    generatedAt: new Date(START.getTime() - 5 * 3600_000).toISOString(),
    refreshSeconds: 10_800,
    leaders: {
      streak: [{ id: "old", username: `old-${period}` }],
      commits: [],
      prs: [],
    },
  };
}

const boardKey = (period: string) => `leaderboard:v1:${period}`;
const savedBoard = (period: string) =>
  JSON.parse(mocks.store.get(boardKey(period)) ?? "null");
const withoutTime = (board: { generatedAt: string }) => ({
  ...board,
  generatedAt: "",
});

/** Empty Redis apart from an old saved board for each period. */
function resetRedis() {
  mocks.store.clear();
  mocks.ttls.clear();
  for (const period of PERIODS)
    mocks.store.set(boardKey(period), JSON.stringify(oldBoard(period)));
}

/** Boards from one full build each, on the same data and clock. */
async function fullBuilds() {
  resetRedis();
  vi.setSystemTime(START);
  vi.resetModules();
  const { buildLeaderboard } = await import("@/lib/leaderboard");
  const boards: Record<string, unknown> = {};
  for (const period of PERIODS)
    boards[period] = withoutTime(await buildLeaderboard({ period }));
  return boards;
}

/** One cron call, as a fresh function instance. */
async function callRoute() {
  vi.resetModules();
  const { GET } = await import("@/app/api/cron/leaderboard-refresh/route");
  const res = await GET(
    new Request("http://localhost/api/cron/leaderboard-refresh", {
      headers: { Authorization: `Bearer ${SECRET}` },
    })
  );
  return { status: res.status, body: await res.json() };
}

describe("chunked leaderboard refresh", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(START);
    process.env.CRON_SECRET = SECRET;
    process.env.GITHUB_TOKEN = "shared-token";
    mocks.players = players(30);
    mocks.failTokensAfter = Infinity;
    mocks.tokenQueries = 0;
    mocks.tickMs = 1500;
    mocks.leaseCursor = null;
    mocks.finish.mockClear();
    mocks.githubRequest.mockReset();
    mocks.githubRequest.mockImplementation(
      async (_url: string, init: { body: string }) => {
        vi.setSystemTime(Date.now() + mocks.tickMs);
        const { query, variables } = JSON.parse(init.body);
        const data = String(query).includes("LeaderboardAllTime")
          ? allTimeFor(variables.login)
          : contributionsFor(variables.login);
        return { ok: true, status: 200, json: async () => ({ data }) };
      }
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves the same boards over several calls as one full build", async () => {
    const expected = await fullBuilds();

    resetRedis();
    vi.setSystemTime(START);
    const bodies: Array<{ hasMore: boolean; refreshed: string[] }> = [];
    for (let i = 0; i < 30; i++) {
      const { status, body } = await callRoute();
      expect(status).toBe(200);
      bodies.push(body);
      // Each call ends by finishing the lease with where it got to.
      expect(mocks.finish).toHaveBeenLastCalledWith(mocks.leaseCursor);
      if (!body.hasMore) break;
    }

    // It took several calls, and every call but the last asked for more.
    expect(bodies.length).toBeGreaterThan(3);
    expect(bodies.slice(0, -1).every((b) => b.hasMore)).toBe(true);
    expect(bodies.at(-1)).toMatchObject({ hasMore: false });
    expect(mocks.finish).toHaveBeenCalledTimes(bodies.length);
    expect(mocks.leaseCursor).toBeNull();
    expect(bodies.flatMap((b) => b.refreshed).sort()).toEqual([
      "all",
      "month",
      "week",
    ]);

    for (const period of PERIODS) {
      expect(withoutTime(savedBoard(period))).toEqual(expected[period]);
      expect(mocks.ttls.get(boardKey(period))).toBe(2 * 24 * 60 * 60);
    }
    // The README commits were left out, as in the full build.
    const week = savedBoard("week");
    const readmeBot = week.leaders.commits.find(
      (e: { username: string }) => e.username === "dev3"
    );
    expect(readmeBot.commits).toBe(((3 * 37) % 101) - 4);

    // Another call finds nothing to do.
    const { body } = await callRoute();
    expect(body).toEqual({ refreshed: [], building: null, hasMore: false });
  });

  it("keeps the saved board until the build is done", async () => {
    resetRedis();
    const before = savedBoard("all");

    const first = await callRoute();
    expect(first.body).toMatchObject({
      hasMore: true,
      refreshed: [],
      building: { period: "all", total: 30 },
    });
    expect(first.body.building.done).toBeGreaterThan(0);
    expect(first.body.building.done).toBeLessThan(30);
    expect(savedBoard("all")).toEqual(before);
    // The partial work lives under its own keys, which expire.
    const buildKeys = [...mocks.ttls.keys()].filter((k) =>
      k.startsWith("leaderboard:chunked-build:")
    );
    expect(buildKeys.length).toBe(2);
    for (const key of buildKeys) expect(mocks.ttls.get(key)).toBe(12 * 60 * 60);
  });

  it("a call that fails part-way leaves the board alone and the next run finishes it", async () => {
    // Over 100 players, so a call reads tokens more than once.
    mocks.players = players(130);
    const expected = await fullBuilds();
    resetRedis();
    vi.setSystemTime(START);

    // Let "all" get under way, then fail in the middle of the next call.
    const first = await callRoute();
    expect(first.body.hasMore).toBe(true);
    const cursorBefore = mocks.leaseCursor;
    const board = savedBoard("all");

    // GitHub answers at once, so the next call finishes a whole window of
    // 100 players and then fails reading the next window's tokens.
    mocks.tickMs = 0;
    mocks.failTokensAfter = mocks.tokenQueries + 1;
    const requestsBefore = mocks.githubRequest.mock.calls.length;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = await callRoute();
    spy.mockRestore();
    expect(failed.status).toBe(500);
    expect(mocks.githubRequest.mock.calls.length - requestsBefore).toBe(200);
    // Not finished: the lease keeps the last saved cursor, the board stays.
    expect(mocks.finish).toHaveBeenCalledTimes(1);
    expect(mocks.leaseCursor).toBe(cursorBefore);
    expect(savedBoard("all")).toEqual(board);

    mocks.tickMs = 1500;
    mocks.failTokensAfter = Infinity;
    for (let i = 0; i < 60; i++) {
      const { body } = await callRoute();
      if (!body.hasMore) break;
    }
    for (const period of PERIODS)
      expect(withoutTime(savedBoard(period))).toEqual(expected[period]);
  });

  it("a call stopped mid-part is redone from the saved cursor", async () => {
    const expected = await fullBuilds();
    resetRedis();
    vi.setSystemTime(START);

    await callRoute();
    const cursorBefore = mocks.leaseCursor;
    const board = savedBoard("all");

    // The host stops the next call while it waits on GitHub: it never
    // returns, never finishes the lease, and its function is gone.
    let started = 0;
    const real = mocks.githubRequest.getMockImplementation()!;
    mocks.githubRequest.mockImplementation(async (...args: unknown[]) => {
      if (++started > 3) return new Promise(() => {});
      return real(...(args as [string, { body: string }]));
    });
    void callRoute();
    await vi.waitFor(() => expect(started).toBeGreaterThan(3));
    expect(mocks.leaseCursor).toBe(cursorBefore);
    expect(savedBoard("all")).toEqual(board);

    mocks.githubRequest.mockImplementation(real);
    for (let i = 0; i < 30; i++) {
      const { body } = await callRoute();
      if (!body.hasMore) break;
    }
    for (const period of PERIODS)
      expect(withoutTime(savedBoard(period))).toEqual(expected[period]);
  });

  it("starts over when the partial build has expired", async () => {
    const expected = await fullBuilds();
    resetRedis();
    vi.setSystemTime(START);

    await callRoute();
    expect(mocks.leaseCursor).not.toBeNull();
    for (const key of [...mocks.store.keys()])
      if (key.startsWith("leaderboard:chunked-build:")) mocks.store.delete(key);

    for (let i = 0; i < 30; i++) {
      const { body } = await callRoute();
      if (!body.hasMore) break;
    }
    for (const period of PERIODS)
      expect(withoutTime(savedBoard(period))).toEqual(expected[period]);
  });

  it("drops players who left during the build and marks a board missing a newcomer as outdated", async () => {
    resetRedis();
    mocks.players = players(40);
    await callRoute();
    expect(mocks.leaseCursor).not.toBeNull();

    // dev2 hides their profile and dev41 joins while "all" is building.
    mocks.players = [
      ...players(40).filter((p) => p.id !== "u2"),
      { id: "u41", github_login: "dev41", is_sponsor: false },
    ];
    for (let i = 0; i < 10 && !savedBoard("all").leaders.commits.length; i++)
      await callRoute();

    const all = savedBoard("all");
    const names = all.leaders.commits.map(
      (e: { username: string }) => e.username
    );
    expect(names).not.toContain("dev2");
    expect(names).not.toContain("dev41");
    expect(names).toHaveLength(39);
    expect(all.outdated).toBe(true);
  });
});

describe("rolling windows across a resumed build", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-19T23:59:58Z"));
    process.env.GITHUB_TOKEN = "shared-token";
    mocks.players = players(30);
    mocks.failTokensAfter = Infinity;
    mocks.tokenQueries = 0;
    mocks.tickMs = 1000;
    mocks.githubRequest.mockReset();
    mocks.githubRequest.mockImplementation(
      async (_url: string, init: { body: string }) => {
        vi.setSystemTime(Date.now() + mocks.tickMs);
        const { query, variables } = JSON.parse(init.body);
        const data = String(query).includes("LeaderboardAllTime")
          ? allTimeFor(variables.login)
          : contributionsFor(variables.login);
        return { ok: true, status: 200, json: async () => ({ data }) };
      }
    );
    resetRedis();
  });

  afterEach(() => vi.useRealTimers());

  it.each([
    ["week", "2026-12-13T00:00:00Z"],
    ["month", "2026-11-20T00:00:00Z"],
  ] as const)("pins the %s window across midnight", async (period, from) => {
    for (const other of PERIODS) {
      if (other !== period)
        mocks.store.set(
          boardKey(other),
          JSON.stringify({
            ...oldBoard(other),
            generatedAt: new Date().toISOString(),
          })
        );
    }
    const { refreshStaleLeaderboards } =
      await import("@/lib/leaderboard-chunked-build");
    const first = await refreshStaleLeaderboards(null, Date.now() + 1000);
    expect(first.nextCursor).toBeTruthy();
    vi.setSystemTime(new Date("2026-12-20T00:00:05Z"));
    let cursor = first.nextCursor;
    for (let i = 0; cursor && i < 40; i++) {
      const result = await refreshStaleLeaderboards(cursor, Date.now() + 1000);
      cursor = result.nextCursor;
    }
    expect(cursor).toBeNull();
    const bounds = mocks.githubRequest.mock.calls.map(
      ([, init]) => JSON.parse(init.body).variables.from
    );
    expect(bounds.length).toBeGreaterThan(1);
    expect(new Set(bounds)).toEqual(new Set([from]));
    expect(savedBoard(period).generatedAt).toBe("2026-12-19T23:59:58.000Z");
  });

  it("does not reuse a fresh player cache from a different window", async () => {
    mocks.tickMs = 0;
    const { leaderboardPlayerRows } = await import("@/lib/leaderboard");
    await leaderboardPlayerRows(mocks.players.slice(0, 1), "week");
    mocks.githubRequest.mockClear();
    vi.setSystemTime(new Date("2026-12-20T00:00:05Z"));
    await leaderboardPlayerRows(mocks.players.slice(0, 1), "week");
    expect(mocks.githubRequest).toHaveBeenCalled();
    const bounds = mocks.githubRequest.mock.calls.map(
      ([, init]) => JSON.parse(init.body).variables.from
    );
    expect(bounds).toContain("2026-12-14T00:00:00Z");
  });

  it("preserves last-good stats during an outage and marks the board outdated", async () => {
    mocks.tickMs = 0;
    const { leaderboardPlayerRows, assembleLeaderboard } =
      await import("@/lib/leaderboard");
    const first = await leaderboardPlayerRows(
      mocks.players.slice(0, 1),
      "week"
    );
    vi.setSystemTime(new Date("2026-12-20T00:00:05Z"));
    mocks.githubRequest.mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({}),
    });
    const rows = await leaderboardPlayerRows(mocks.players.slice(0, 1), "week");
    expect(rows[0]).toMatchObject({
      commits: first[0].commits,
      staleWindow: true,
    });
    const board = assembleLeaderboard(rows, "week", new Date());
    expect(board.outdated).toBe(true);
    expect(board.leaders.commits[0]).not.toHaveProperty("staleWindow");
  });
});
