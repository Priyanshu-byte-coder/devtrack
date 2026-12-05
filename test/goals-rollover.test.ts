import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Goal rollover must archive what the user actually did in the period that
 * ended, not the progress stored at the last sync. These tests run the goals
 * routes against a small in-memory stand-in for the Supabase tables they use.
 */

type Row = Record<string, unknown>;

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  githubRequest: vi.fn(),
  dispatchToAllWebhooks: vi.fn().mockResolvedValue(undefined),
  /** Writes to fail once, as "table:operation:payloadKey". */
  failOnce: new Set<string>(),
  db: {
    goals: [] as Row[],
    goal_history: [] as Row[],
    user_tokens: [] as Row[],
  },
}));

type Table = keyof typeof mocks.db;

function matches(row: Row, filters: Array<(row: Row) => boolean>) {
  return filters.every((f) => f(row));
}

const time = (value: unknown) => Date.parse(String(value));

/** Enough of the PostgREST builder for the goal routes. */
function table(name: Table) {
  const filters: Array<(row: Row) => boolean> = [];
  let op: "select" | "insert" | "update" | "upsert" = "select";
  let payload: Row = {};
  let returning = false;
  let single: "single" | "maybe" | null = null;
  let sort: { column: string; ascending: boolean } | null = null;

  const run = () => {
    for (const key of Object.keys(payload)) {
      const target = `${name}:${op}:${key}`;
      if (mocks.failOnce.delete(target))
        return { data: null, error: { message: `injected ${target}` } };
    }
    const rows = mocks.db[name];
    if (op === "insert" || op === "upsert") {
      const existing = rows.find(
        (r) =>
          r.goal_id === payload.goal_id &&
          time(r.period_start) === time(payload.period_start)
      );
      if (existing && op === "insert")
        return { data: null, error: { code: "23505" } };
      if (existing) Object.assign(existing, payload);
      else rows.push({ ...payload });
      return { data: null, error: null };
    }
    const hit = rows.filter((r) => matches(r, filters));
    if (sort) {
      const { column, ascending } = sort;
      hit.sort(
        (a, b) => (time(a[column]) - time(b[column])) * (ascending ? 1 : -1)
      );
    }
    if (op === "update") hit.forEach((r) => Object.assign(r, payload));
    const data = hit.map((r) => ({ ...r }));
    if (single) {
      if (data.length === 0)
        return single === "maybe"
          ? { data: null, error: null }
          : { data: null, error: { code: "PGRST116" } };
      return { data: data[0], error: null };
    }
    return { data: op === "update" && !returning ? null : data, error: null };
  };

  const builder = {
    select: () => {
      if (op !== "select") returning = true;
      return builder;
    },
    insert: (p: Row) => ((op = "insert"), (payload = p), builder),
    upsert: (p: Row) => ((op = "upsert"), (payload = p), builder),
    update: (p: Row) => ((op = "update"), (payload = p), builder),
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), builder),
    lt: (c: string, v: unknown) => (
      filters.push((r) =>
        typeof v === "number" ? Number(r[c]) < v : time(r[c]) < time(v)
      ),
      builder
    ),
    in: (c: string, v: unknown[]) => (
      filters.push((r) => v.includes(r[c])),
      builder
    ),
    or: (expr: string) => {
      // Only the form the rollover uses: period_start.lt.X,period_start.is.null
      const lt = /period_start\.lt\.([^,]+)/.exec(expr)?.[1];
      filters.push(
        (r) =>
          r.period_start == null ||
          (lt ? time(r.period_start) < time(lt) : false)
      );
      return builder;
    },
    order: (c: string, opts?: { ascending?: boolean }) => {
      sort = { column: c, ascending: opts?.ascending ?? true };
      return builder;
    },
    limit: () => builder,
    single: () => ((single = "single"), builder),
    maybeSingle: () => ((single = "maybe"), builder),
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve().then(run).then(resolve, reject),
  };
  return builder;
}

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
/** The SQL rollover_goals function: archives the stored progress. */
function rolloverGoals({ p_now }: { p_now: string }) {
  const now = new Date(p_now);
  for (const goal of mocks.db.goals) {
    if (goal.recurrence !== "weekly" && goal.recurrence !== "monthly") continue;
    const next =
      goal.recurrence === "monthly"
        ? Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
        : Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate() - ((now.getUTCDay() + 6) % 7)
          );
    if (goal.period_start != null && time(goal.period_start) >= next) continue;
    const start = new Date(time(goal.period_start ?? 0)).toISOString();
    if (
      !mocks.db.goal_history.some(
        (r) => r.goal_id === goal.id && time(r.period_start) === time(start)
      )
    )
      mocks.db.goal_history.push({
        goal_id: goal.id,
        user_id: goal.user_id,
        period_start: start,
        period_end: new Date(next - 1).toISOString(),
        target: goal.target,
        achieved: goal.current,
        completed: Number(goal.current) >= Number(goal.target),
      });
    Object.assign(goal, {
      current: 0,
      period_start: new Date(next).toISOString(),
      goal_reset_version: Number(goal.goal_reset_version) + 1,
    });
  }
  return Promise.resolve({ data: null, error: null });
}

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: (name: Table) => table(name) },
}));
vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: {
    from: (name: Table) => table(name),
    rpc: (_: string, args: { p_now: string }) => rolloverGoals(args),
  },
}));
vi.mock("@/lib/cron-auth", () => ({ validateCronRequest: () => null }));
vi.mock("@/lib/cron-batch", () => ({
  claimCronBatch: async () => ({ cursor: null, finish: async () => {} }),
}));
vi.mock("@/lib/crypto", () => ({ decryptToken: () => "token" }));
vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/github-rate-limit", () => ({
  throwIfGitHubRateLimited: vi.fn(),
  githubRateLimitResponse: () => null,
}));
vi.mock("@/lib/webhooks", () => ({
  dispatchToAllWebhooks: mocks.dispatchToAllWebhooks,
}));
vi.mock("@/lib/sanitize", () => ({ stripHtml: (s: string) => s }));

import { GET } from "@/app/api/goals/route";
import { POST as SYNC } from "@/app/api/goals/sync/route";
import { GET as CRON } from "@/app/api/cron/goals-sync/route";
import { PATCH } from "@/app/api/goals/[id]/route";

// Monday 2026-05-18, 09:00 UTC: the week of 2026-05-11 has just ended.
const NOW = "2026-05-18T09:00:00.000Z";

function weeklyGoal(overrides: Row = {}): Row {
  return {
    id: "goal-1",
    user_id: "user-1",
    title: "Ten commits a week",
    target: 10,
    current: 8, // last synced on Friday
    unit: "commits",
    repo: null,
    recurrence: "weekly",
    deadline: null,
    period_start: "2026-05-11T00:00:00+00:00", // as PostgreSQL returns it
    created_at: "2026-05-01T00:00:00+00:00",
    goal_reset_version: 3,
    last_synced_at: "2026-05-15T18:00:00+00:00",
    week_start: "2026-05-11",
    is_public: false,
    category: null,
    ...overrides,
  };
}

/** GitHub search: commits between two instants, from a list of commit times. */
function githubWithCommits(commitTimes: string[]) {
  mocks.githubRequest.mockImplementation(async (url: string) => {
    const q = new URL(url).searchParams.get("q") ?? "";
    const range = /author-date:(\S+)\.\.(\S+)/.exec(q);
    if (!range) throw new Error(`unexpected query ${q}`);
    const [from, to] = [Date.parse(range[1]), Date.parse(range[2])];
    const total = commitTimes.filter((t) => {
      const at = Date.parse(t);
      return at >= from && at <= to;
    }).length;
    return new Response(
      JSON.stringify({ total_count: total, incomplete_results: false })
    );
  });
}

const history = () => mocks.db.goal_history;
const goal = () => mocks.db.goals[0];

const githubCalls = () => mocks.githubRequest.mock.calls.length;
const queries = () =>
  mocks.githubRequest.mock.calls.map(([url]) =>
    new URL(url as string).searchParams.get("q")
  );

/** What the dashboard does: load goals, then sync (the last sync is old). */
async function openDashboard() {
  expect((await GET()).status).toBe(200);
  return SYNC();
}

const cronUser = {
  user_id: "user-1",
  encrypted_token: "x",
  token_iv: "y",
  users: { github_login: "alice" },
};
const runCron = async () =>
  (await CRON(new Request("http://localhost/api/cron/goals-sync"))).json();

describe("goal rollover archives the finished period's real progress", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(NOW));
    mocks.db.goals = [weeklyGoal()];
    mocks.db.goal_history = [];
    mocks.db.user_tokens = [];
    mocks.failOnce.clear();
    mocks.dispatchToAllWebhooks.mockClear();
    mocks.githubRequest.mockReset();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-1",
      githubLogin: "alice",
      accessToken: "token",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  });
  afterEach(() => vi.useRealTimers());

  // 8 commits up to Friday's sync, 3 more on Sunday, 2 this Monday.
  const commits = [
    ...Array.from({ length: 8 }, (_, i) => `2026-05-1${1 + (i % 5)}T10:00:00Z`),
    "2026-05-17T20:00:00Z",
    "2026-05-17T21:00:00Z",
    "2026-05-17T23:59:59Z", // last second of the week
    "2026-05-18T00:00:00Z", // first instant of the next week
    "2026-05-18T08:00:00Z",
  ];

  it("records the commits made after the last sync when the dashboard opens", async () => {
    githubWithCommits(commits);

    expect((await openDashboard()).status).toBe(200);

    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({
      goal_id: "goal-1",
      target: 10,
      achieved: 11,
      completed: true,
    });
    expect(time(history()[0].period_start)).toBe(time("2026-05-11T00:00:00Z"));
    expect(time(history()[0].period_end)).toBe(
      time("2026-05-17T23:59:59.999Z")
    );
    expect(goal()).toMatchObject({ current: 2, goal_reset_version: 4 });
    // The finished week's recount and this week's progress.
    expect(githubCalls()).toBe(2);
  });

  it("rolls the goal over itself when Sync runs before the dashboard loads", async () => {
    githubWithCommits(commits);

    expect((await SYNC()).status).toBe(200);
    await GET();

    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({ achieved: 11, completed: true });
    expect(goal()).toMatchObject({ current: 2, goal_reset_version: 4 });
    expect(githubCalls()).toBe(2);
  });

  it("counts activity at the first instant of a period only in that period", async () => {
    githubWithCommits(commits);

    await openDashboard();

    expect(queries()).toHaveLength(2);
    expect(queries()).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          "author-date:2026-05-11T00:00:00.000Z..2026-05-17T23:59:59.999Z"
        ),
        expect.stringContaining("author-date:2026-05-18T00:00:00.000Z.."),
      ])
    );
    // 2026-05-17T23:59:59Z is in last week's 11; 2026-05-18T00:00:00Z is in
    // this week's 2, and in nothing else.
    expect(history()[0].achieved).toBe(11);
    expect(goal().current).toBe(2);
  });

  it("closes a goal left for several weeks at the end of its own week", async () => {
    mocks.db.goals = [
      weeklyGoal({ period_start: "2026-04-27T00:00:00+00:00", current: 2 }),
    ];
    githubWithCommits([
      "2026-04-28T10:00:00Z",
      "2026-04-29T10:00:00Z",
      "2026-05-03T23:00:00Z", // last hour of that week
      "2026-05-04T00:00:00Z", // next week
      "2026-05-12T10:00:00Z",
    ]);

    await openDashboard();

    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({ achieved: 3, completed: false });
    expect(time(history()[0].period_start)).toBe(time("2026-04-27T00:00:00Z"));
    expect(time(history()[0].period_end)).toBe(
      time("2026-05-03T23:59:59.999Z")
    );
  });

  it("closes a month on its last millisecond, leap day included", async () => {
    vi.setSystemTime(new Date("2028-03-01T00:30:00.000Z"));
    mocks.db.goals = [
      weeklyGoal({
        recurrence: "monthly",
        period_start: "2028-02-01T00:00:00+00:00",
        current: 1,
        last_synced_at: "2028-02-20T00:00:00+00:00",
      }),
    ];
    githubWithCommits([
      "2028-01-31T23:59:59Z",
      "2028-02-01T00:00:00Z",
      "2028-02-29T23:59:59Z",
      "2028-03-01T00:00:00Z",
    ]);

    await openDashboard();

    expect(history()[0]).toMatchObject({ achieved: 2 });
    expect(time(history()[0].period_end)).toBe(
      time("2028-02-29T23:59:59.999Z")
    );
    expect(goal().current).toBe(1);
  });

  it("closes a legacy period that didn't start on a Monday at that week's end", async () => {
    mocks.db.goals = [
      weeklyGoal({ period_start: "2026-05-13T15:00:00+00:00" }),
    ];
    githubWithCommits(commits);

    await openDashboard();

    expect(time(history()[0].period_end)).toBe(
      time("2026-05-17T23:59:59.999Z")
    );
  });

  it("corrects the archived total once GitHub is back after a failure", async () => {
    mocks.githubRequest.mockRejectedValue(new Error("network down"));

    // GitHub down: the goal endpoint rolls over with the last synced 8.
    expect((await openDashboard()).status).toBe(502);
    expect(history()[0]).toMatchObject({ achieved: 8, completed: false });
    expect(goal()).toMatchObject({ current: 0, goal_reset_version: 4 });

    githubWithCommits(commits);
    mocks.githubRequest.mockClear();
    expect((await SYNC()).status).toBe(200);

    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({ achieved: 11, completed: true });
    expect(goal()).toMatchObject({ current: 2, goal_reset_version: 4 });
    expect(githubCalls()).toBe(2);

    // Reconciled once: later syncs only count the current week.
    mocks.githubRequest.mockClear();
    await SYNC();
    expect(githubCalls()).toBe(1);
    expect(history()[0].achieved).toBe(11);
  });

  it("writes nothing when Sync can't reach GitHub", async () => {
    mocks.githubRequest.mockRejectedValue(new Error("network down"));

    expect((await SYNC()).status).toBe(502);

    expect(history()).toHaveLength(0);
    expect(goal()).toMatchObject({ current: 8, goal_reset_version: 3 });
  });

  it("recounts five unsynced periods per sync and the rest on the next one", async () => {
    const weeks = [
      "2026-03-30",
      "2026-04-06",
      "2026-04-13",
      "2026-04-20",
      "2026-04-27",
      "2026-05-04",
      "2026-05-11",
    ];
    mocks.db.goals = [
      weeklyGoal({
        period_start: "2026-05-18T00:00:00+00:00",
        current: 0,
        last_synced_at: "2026-03-29T12:00:00+00:00",
      }),
    ];
    mocks.db.goal_history = weeks.map((week) => ({
      goal_id: "goal-1",
      user_id: "user-1",
      period_start: `${week}T00:00:00+00:00`,
      period_end: new Date(
        time(`${week}T00:00:00Z`) + 7 * 864e5 - 1
      ).toISOString(),
      target: 10,
      achieved: 0,
      completed: false,
    }));
    githubWithCommits(weeks.map((week) => `${week}T12:00:00Z`));

    await SYNC();

    // The five oldest, plus this week's progress.
    expect(history().map((row) => row.achieved)).toEqual([1, 1, 1, 1, 1, 0, 0]);
    expect(githubCalls()).toBe(6);
    // The last sync stays before the two rows still due.
    expect(time(goal().last_synced_at)).toBe(time("2026-05-03T23:59:59.999Z"));

    mocks.githubRequest.mockClear();
    await SYNC();

    expect(history().map((row) => row.achieved)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(githubCalls()).toBe(3);
    expect(time(goal().last_synced_at)).toBe(time(NOW));

    mocks.githubRequest.mockClear();
    await SYNC();
    expect(githubCalls()).toBe(1);
  });

  describe("editing a goal keeps its archived history", () => {
    // A row archived from stale progress, not yet reconciled.
    const staleRow = () => ({
      goal_id: "goal-1",
      user_id: "user-1",
      period_start: "2026-05-11T00:00:00+00:00",
      period_end: "2026-05-17T23:59:59.999+00:00",
      target: 10,
      achieved: 8,
      completed: false,
    });
    const patch = (body: Row) =>
      PATCH(
        new Request("http://localhost/api/goals/goal-1", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: "goal-1" }) }
      );

    beforeEach(() => {
      mocks.db.goals = [
        weeklyGoal({ period_start: "2026-05-18T00:00:00+00:00", current: 0 }),
      ];
      mocks.db.goal_history = [staleRow()];
      githubWithCommits(commits);
    });

    it.each([
      ["unit", { unit: "issues_opened" }],
      ["repo", { repo: "acme/other" }],
    ])("doesn't recount old periods under a new %s", async (_, change) => {
      expect((await patch(change)).status).toBe(200);
      mocks.githubRequest.mockImplementation(
        async () =>
          new Response(
            JSON.stringify({ total_count: 4, incomplete_results: false })
          )
      );

      await SYNC();

      expect(history()).toEqual([staleRow()]);
      // Only this week's progress under the new definition.
      expect(githubCalls()).toBe(1);
      expect(goal().current).toBe(4);
    });

    it("recounts against the target the period had, not the edited one", async () => {
      expect((await patch({ target: 20 })).status).toBe(200);

      await SYNC();

      expect(history()[0]).toMatchObject({
        target: 10,
        achieved: 11,
        completed: true,
      });
      expect(goal().target).toBe(20);
    });

    it("keeps a monthly row's end when the goal is switched to weekly", async () => {
      mocks.db.goal_history = [
        {
          ...staleRow(),
          period_start: "2026-04-01T00:00:00+00:00",
          period_end: "2026-04-30T23:59:59.999+00:00",
        },
      ];
      mocks.db.goals = [
        weeklyGoal({
          period_start: "2026-05-18T00:00:00+00:00",
          last_synced_at: "2026-04-20T00:00:00+00:00",
        }),
      ];
      githubWithCommits(["2026-04-02T10:00:00Z", "2026-04-29T10:00:00Z"]);

      await SYNC();

      expect(history()[0]).toMatchObject({ achieved: 2 });
      expect(time(history()[0].period_end)).toBe(
        time("2026-04-30T23:59:59.999Z")
      );
    });
  });

  it("makes one GitHub call per sync while the goal is in its current period", async () => {
    mocks.db.goals = [
      weeklyGoal({
        period_start: "2026-05-18T00:00:00+00:00",
        last_synced_at: "2026-05-18T06:00:00+00:00",
      }),
    ];
    mocks.db.goal_history = [
      {
        goal_id: "goal-1",
        user_id: "user-1",
        period_start: "2026-05-11T00:00:00+00:00",
        period_end: "2026-05-17T23:59:59.999+00:00",
        target: 10,
        achieved: 11,
        completed: true,
      },
    ];
    githubWithCommits(commits);

    await GET();
    expect(githubCalls()).toBe(0);
    await SYNC();
    await SYNC();

    expect(githubCalls()).toBe(2);
    expect(history()).toHaveLength(1);
  });

  it("keeps one history row and one reset when dashboard, Sync and cron overlap", async () => {
    mocks.db.user_tokens = [cronUser];
    githubWithCommits(commits);

    await Promise.all([openDashboard(), SYNC(), runCron()]);

    // Requests don't share counts: at most two searches per sync.
    expect(githubCalls()).toBeLessThanOrEqual(6);

    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({ achieved: 11, completed: true });
    expect(goal()).toMatchObject({ current: 2, goal_reset_version: 4 });
  });

  it("leaves goals with a manual unit to the existing rollover", async () => {
    mocks.db.goals = [weeklyGoal({ unit: "hours", current: 6 })];

    await openDashboard();

    expect(githubCalls()).toBe(0);
    expect(history()[0]).toMatchObject({ achieved: 6 });
    expect(goal()).toMatchObject({ current: 0, goal_reset_version: 4 });
  });

  it("scheduled sync corrects the row rollover_goals archived", async () => {
    mocks.db.user_tokens = [cronUser];
    githubWithCommits(commits);

    expect(await runCron()).toMatchObject({ processed: 1, failed: 0 });

    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({ achieved: 11, completed: true });
    expect(goal()).toMatchObject({ current: 2, goal_reset_version: 4 });
  });

  it("a later scheduled sync corrects a row archived while GitHub was down", async () => {
    mocks.db.user_tokens = [cronUser];
    mocks.githubRequest.mockRejectedValue(new Error("network down"));

    expect(await runCron()).toMatchObject({ processed: 0, failed: 1 });
    expect(history()[0]).toMatchObject({ achieved: 8 });

    githubWithCommits(commits);
    expect(await runCron()).toMatchObject({ processed: 1, failed: 0 });

    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({ achieved: 11, completed: true });
  });

  it("finishes the rollover on the next sync when the reset write fails", async () => {
    githubWithCommits(commits);
    mocks.failOnce.add("goals:update:goal_reset_version");

    expect((await SYNC()).status).toBe(500);
    // The exact row is saved; the goal is still on last week.
    expect(history()[0]).toMatchObject({ achieved: 11 });
    expect(goal()).toMatchObject({ current: 8, goal_reset_version: 3 });

    expect((await SYNC()).status).toBe(200);
    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({ achieved: 11, completed: true });
    expect(goal()).toMatchObject({ current: 2, goal_reset_version: 4 });
  });

  it("recovers when the progress write fails after the reset", async () => {
    githubWithCommits(commits);
    mocks.failOnce.add("goals:update:last_synced_at");

    expect((await SYNC()).status).toBe(500);
    expect(goal()).toMatchObject({ current: 0, goal_reset_version: 4 });

    expect((await SYNC()).status).toBe(200);
    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({ achieved: 11, completed: true });
    expect(goal()).toMatchObject({ current: 2, goal_reset_version: 4 });
  });

  it("leaves the goal untouched when the history write fails", async () => {
    githubWithCommits(commits);
    mocks.failOnce.add("goal_history:upsert:achieved");

    expect((await SYNC()).status).toBe(500);

    expect(history()).toHaveLength(0);
    expect(goal()).toMatchObject({ current: 8, goal_reset_version: 3 });
  });

  it("sends goal.completed for the new week, not for the archived one", async () => {
    githubWithCommits([
      ...commits,
      ...Array.from({ length: 8 }, () => "2026-05-18T08:30:00Z"),
    ]);

    await SYNC();

    // Last week (11/10) is archived without an event, as before; this
    // week's 10/10 crosses the target once.
    expect(mocks.dispatchToAllWebhooks).toHaveBeenCalledTimes(1);
    expect(mocks.dispatchToAllWebhooks).toHaveBeenCalledWith(
      "user-1",
      "goal.completed",
      expect.objectContaining({ goalId: "goal-1", target: 10 })
    );
    expect(goal().current).toBe(10);
  });
});
