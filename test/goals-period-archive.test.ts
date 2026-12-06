import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/github-rate-limit", () => ({
  throwIfGitHubRateLimited: vi.fn(),
}));
vi.mock("@/lib/webhooks", () => ({
  dispatchToAllWebhooks: vi.fn().mockResolvedValue(undefined),
}));

import { archiveFinishedGoalPeriods } from "@/lib/goals-sync";

type Goal = {
  id: string;
  user_id: string;
  unit: string;
  repo: string | null;
  period_start: string | null;
  recurrence: "weekly" | "monthly";
  target: number;
  current: number;
  goal_reset_version: number;
  week_start?: string;
};
type History = {
  goal_id: string;
  user_id: string;
  period_start: string;
  period_end: string;
  target: number;
  achieved: number;
  completed: boolean;
};

/** A tiny in-memory goals and goal_history table behind the Supabase query chain. */
function mockTables(goals: Goal[]) {
  const history: History[] = [];
  mocks.from.mockImplementation((table: string) => {
    if (table === "goal_history") {
      return {
        insert: (rows: History[]) => {
          const clash = rows.some((row) =>
            history.some(
              (h) =>
                h.goal_id === row.goal_id && h.period_start === row.period_start
            )
          );
          if (!clash) history.push(...rows);
          return Promise.resolve({
            error: clash ? { code: "23505" } : null,
          });
        },
      };
    }
    let filters: Array<(goal: Goal) => boolean> = [];
    let patch: Partial<Goal> | null = null;
    const chain: Record<string, unknown> = {
      select: () => chain,
      update: (values: Partial<Goal>) => {
        patch = values;
        return chain;
      },
      eq: (column: keyof Goal, value: unknown) => {
        filters.push((goal) => goal[column] === value);
        return chain;
      },
      in: (column: keyof Goal, values: unknown[]) => {
        filters.push((goal) => values.includes(goal[column]));
        return chain;
      },
      lt: (column: keyof Goal, value: string) => {
        filters.push(
          (goal) => Date.parse(String(goal[column])) < Date.parse(String(value))
        );
        return chain;
      },
      limit: () => chain,
      then: (resolve: (value: unknown) => unknown) => {
        const matched = goals.filter((goal) => filters.every((f) => f(goal)));
        if (patch) for (const goal of matched) Object.assign(goal, patch);
        filters = [];
        return Promise.resolve({
          data: matched.map((goal) => ({ ...goal })),
          error: null,
        }).then(resolve);
      },
    };
    return chain;
  });
  return history;
}

/** Answers each GitHub search with the count registered for its period. */
function mockGithubCounts(countFor: (query: string) => number | "fail") {
  mocks.githubRequest.mockImplementation(async (url: string) => {
    const query = new URL(url).searchParams.get("q") ?? "";
    const count = countFor(query);
    if (count === "fail") return { ok: false, status: 502 };
    return {
      ok: true,
      json: async () => ({ total_count: count, incomplete_results: false }),
    };
  });
}

const weeklyGoal = (overrides: Partial<Goal> = {}): Goal => ({
  id: "goal-1",
  user_id: "user-1",
  unit: "commits",
  repo: null,
  period_start: "2026-05-04T00:00:00.000Z",
  recurrence: "weekly",
  target: 10,
  current: 8,
  goal_reset_version: 0,
  ...overrides,
});

describe("archiveFinishedGoalPeriods", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    // Monday 2026-05-11, so the week of 2026-05-04 just finished.
    vi.setSystemTime(new Date("2026-05-11T09:00:00.000Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("stores the real total of the finished week, not the last synced value", async () => {
    const goals = [weeklyGoal()];
    const history = mockTables(goals);
    mockGithubCounts(() => 11);

    const result = await archiveFinishedGoalPeriods("user-1", "dev", "token");

    expect(result).toEqual({ archived: 1 });
    expect(history).toEqual([
      {
        goal_id: "goal-1",
        user_id: "user-1",
        period_start: "2026-05-04T00:00:00.000Z",
        period_end: "2026-05-10T23:59:59.999Z",
        target: 10,
        achieved: 11,
        completed: true,
      },
    ]);
    expect(goals[0]).toMatchObject({
      current: 0,
      period_start: "2026-05-11T00:00:00.000Z",
      goal_reset_version: 1,
    });
  });

  it("counts the finished week with the goal's own search window", async () => {
    mockTables([weeklyGoal({ repo: "octo/app" })]);
    mockGithubCounts(() => 3);

    await archiveFinishedGoalPeriods("user-1", "dev", "token");

    const query = new URL(
      mocks.githubRequest.mock.calls[0][0]
    ).searchParams.get("q");
    expect(query).toBe(
      "author:dev author-date:2026-05-04T00:00:00.000Z..2026-05-10T23:59:59.999Z repo:octo/app"
    );
  });

  it("closes a goal left for several weeks with one row per week", async () => {
    vi.setSystemTime(new Date("2026-05-25T09:00:00.000Z"));
    const goals = [weeklyGoal({ current: 2 })];
    const history = mockTables(goals);
    const counts: Record<string, number> = {
      "2026-05-04": 3,
      "2026-05-11": 12,
      "2026-05-18": 0,
    };
    mockGithubCounts(
      (query) => counts[query.match(/date:(\d{4}-\d\d-\d\d)/)![1]]
    );

    await archiveFinishedGoalPeriods("user-1", "dev", "token");

    expect(
      history.map((h) => [
        h.period_start.slice(0, 10),
        h.period_end,
        h.achieved,
        h.completed,
      ])
    ).toEqual([
      ["2026-05-04", "2026-05-10T23:59:59.999Z", 3, false],
      ["2026-05-11", "2026-05-17T23:59:59.999Z", 12, true],
      ["2026-05-18", "2026-05-24T23:59:59.999Z", 0, false],
    ]);
    expect(goals[0].period_start).toBe("2026-05-25T00:00:00.000Z");
  });

  it("archives monthly goals at the end of their own month", async () => {
    vi.setSystemTime(new Date("2026-06-02T09:00:00.000Z"));
    const goals = [
      weeklyGoal({
        recurrence: "monthly",
        period_start: "2026-05-01T00:00:00.000Z",
        target: 40,
      }),
    ];
    const history = mockTables(goals);
    mockGithubCounts(() => 41);

    await archiveFinishedGoalPeriods("user-1", "dev", "token");

    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      period_start: "2026-05-01T00:00:00.000Z",
      period_end: "2026-05-31T23:59:59.999Z",
      achieved: 41,
      completed: true,
    });
    expect(goals[0].period_start).toBe("2026-06-01T00:00:00.000Z");
  });

  it("leaves the goal untouched when GitHub cannot be reached, so the old rollover still applies", async () => {
    const goals = [weeklyGoal()];
    const history = mockTables(goals);
    mockGithubCounts(() => "fail");

    const result = await archiveFinishedGoalPeriods("user-1", "dev", "token");

    expect(result).toEqual({ archived: 0 });
    expect(history).toEqual([]);
    expect(goals[0]).toMatchObject({
      current: 8,
      period_start: "2026-05-04T00:00:00.000Z",
      goal_reset_version: 0,
    });
  });

  it("does not recount a goal that is already in the current period", async () => {
    const goals = [weeklyGoal({ period_start: "2026-05-11T00:00:00.000Z" })];
    const history = mockTables(goals);
    mockGithubCounts(() => 5);

    const result = await archiveFinishedGoalPeriods("user-1", "dev", "token");

    expect(result).toEqual({ archived: 0 });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
    expect(history).toEqual([]);
  });

  it("keeps the old single-row archive for goals idle longer than a quarter", async () => {
    vi.setSystemTime(new Date("2027-05-11T09:00:00.000Z"));
    const goals = [weeklyGoal()];
    const history = mockTables(goals);
    mockGithubCounts(() => 1);

    const result = await archiveFinishedGoalPeriods("user-1", "dev", "token");

    expect(result).toEqual({ archived: 0 });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
    expect(history).toEqual([]);
  });

  it("does not double-archive when another request already did", async () => {
    const goals = [weeklyGoal()];
    const history = mockTables(goals);
    mockGithubCounts(() => 11);
    history.push({
      goal_id: "goal-1",
      user_id: "user-1",
      period_start: "2026-05-04T00:00:00.000Z",
      period_end: "2026-05-10T23:59:59.999Z",
      target: 10,
      achieved: 11,
      completed: true,
    });

    await archiveFinishedGoalPeriods("user-1", "dev", "token");

    expect(history).toHaveLength(1);
    expect(goals[0].period_start).toBe("2026-05-11T00:00:00.000Z");
  });
});
