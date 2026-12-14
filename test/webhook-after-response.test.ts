/**
 * Serverless hosts may freeze a function once its response is sent, so webhook
 * dispatches have to be handed to after(), which keeps the function alive.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  tasks: [] as (() => unknown)[],
  dispatchToAllWebhooks: vi.fn(async () => {}),
  dispatchActivityAlert: vi.fn(async () => {}),
  milestone: vi.fn(async () => {}),
  from: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => {
    mocks.tasks.push(task);
  },
}));
vi.mock("@/lib/webhooks", () => ({
  ACTIVITY_ALERT_EVENTS: ["goal.completed"],
  isActivityAlertEvent: () => true,
  dispatchActivityAlert: mocks.dispatchActivityAlert,
  dispatchToAllWebhooks: mocks.dispatchToAllWebhooks,
}));
vi.mock("@/lib/streak-milestone", () => ({
  checkAndRecordMilestone: mocks.milestone,
}));
vi.mock("@/lib/streak-data", () => ({
  loadStreakSettings: async () => ({ freezeDates: [], timeZone: "UTC" }),
  fetchCommitStreakDates: async () =>
    Object.assign(new Set<string>(), { complete: true }),
}));
vi.mock("@/lib/streak", () => ({
  calculateStreakFromDates: () => ({ current: 7 }),
}));
vi.mock("@/lib/server-session", () => ({
  getServerSession: async () => ({
    githubId: "1",
    githubLogin: "octocat",
    accessToken: "token",
  }),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: async () => ({ id: "u1" }),
}));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: mocks.from } }));

import { POST as createGoal } from "@/app/api/goals/route";
import { PATCH as updateGoal } from "@/app/api/goals/[id]/route";
import { POST as sendAlert } from "@/app/api/webhooks/activity-alerts/route";
import { GET as getStreak } from "@/app/api/metrics/streak/route";

const goal = {
  id: "g1",
  title: "Ship it",
  target: 5,
  current: 5,
  unit: "tasks",
  recurrence: "none",
};

// Every query resolves to the same row; counts and duplicate checks find none.
function chain(row: Record<string, unknown>) {
  const query: any = {
    then: (done: (r: unknown) => unknown) =>
      done({ data: [], count: 0, error: null }),
    single: async () => ({ data: row, error: null }),
    maybeSingle: async () => ({ data: null, error: null }),
  };
  for (const name of ["select", "eq", "ilike", "insert", "update"])
    query[name] = () => query;
  return query;
}

const json = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, body: JSON.stringify(body) });

/** The dispatch must wait for after(), and run when the platform calls it. */
async function expectDeferred(dispatch: ReturnType<typeof vi.fn>) {
  expect(dispatch).not.toHaveBeenCalled();
  await Promise.all(mocks.tasks.map((task) => task()));
  expect(dispatch).toHaveBeenCalled();
}

beforeEach(() => {
  mocks.tasks.length = 0;
  vi.clearAllMocks();
});

describe("webhooks sent after the response", () => {
  it("goal.created", async () => {
    mocks.from.mockImplementation(() => chain(goal));
    const res = await createGoal(
      json("http://localhost/api/goals", "POST", { title: "a", target: 5 })
    );

    expect(res.status).toBe(201);
    await expectDeferred(mocks.dispatchToAllWebhooks);
  });

  it("goal.completed from a manual update", async () => {
    let reads = 0;
    mocks.from.mockImplementation(() =>
      chain(reads++ === 0 ? { ...goal, current: 0 } : goal)
    );
    const res = await updateGoal(
      json("http://localhost/api/goals/g1", "PATCH", { current: 5 }),
      { params: Promise.resolve({ id: "g1" }) }
    );

    expect(res.status).toBe(200);
    await expectDeferred(mocks.dispatchToAllWebhooks);
  });

  it("activity alerts", async () => {
    const res = await sendAlert(
      json("http://localhost/api/webhooks/activity-alerts", "POST", {
        event: "goal.completed",
        data: {},
      })
    );

    expect(res.status).toBe(200);
    await expectDeferred(mocks.dispatchActivityAlert);
  });

  it("streak milestones", async () => {
    const res = await getStreak(
      new NextRequest("http://localhost/api/metrics/streak")
    );

    expect(res.status).toBe(200);
    await expectDeferred(mocks.milestone);
  });
});
