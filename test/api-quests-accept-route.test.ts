import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  createGoal: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/app/api/goals/route", () => ({ POST: mocks.createGoal }));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock("@/lib/metrics-cache", () => ({ getRedisClient: () => null }));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: vi.fn() }));
vi.mock("@/lib/ai-quota", () => ({ checkAiQuota: vi.fn() }));

import { POST } from "@/app/api/quests/accept/route";
import { boardKey, statsKey } from "@/lib/quests/board";
import {
  resetQuestMemoryStore,
  storeClaim,
  storeGet,
  storeSet,
} from "@/lib/quests/store";
import type { Quest, QuestBoard } from "@/lib/quests/types";

const NOW = new Date("2026-12-05T12:00:00.000Z");
const KEY = boardKey("user-1", "2026-W49");

const quests: Quest[] = [
  {
    id: "review-queue",
    unit: "reviews",
    target: 3,
    repo: "octo-org/api",
    difficulty: "normal",
    xp: 45,
    facts: [],
    title: "Review duty",
    why: "3 PRs wait for you in octo-org/api.",
  },
  {
    id: "steady-commits",
    unit: "commits",
    target: 12,
    repo: null,
    difficulty: "normal",
    xp: 120,
    facts: [],
  },
  {
    id: "oss-merge",
    unit: "open_source_prs",
    target: 1,
    repo: null,
    difficulty: "stretch",
    xp: 40,
    facts: [],
  },
];

const board: QuestBoard = {
  version: 1,
  week: "2026-W49",
  weekNumber: 49,
  deadline: "2026-12-06",
  generatedAt: NOW.toISOString(),
  source: "ai",
  introKey: "reviews",
  quests,
  accepted: {},
};

function accept(body: unknown, raw?: string) {
  return POST(
    new Request("http://localhost/api/quests/accept", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "next-auth.session-token=abc",
      },
      body: raw ?? JSON.stringify(body),
    })
  );
}

let goalCount = 2;
let nextGoal = 1;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  resetQuestMemoryStore();
  for (const mock of Object.values(mocks)) mock.mockReset();
  goalCount = 2;
  nextGoal = 1;
  mocks.getServerSession.mockResolvedValue({
    githubId: "42",
    githubLogin: "octocat",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  mocks.from.mockImplementation(() => ({
    select: () => ({ eq: async () => ({ count: goalCount, error: null }) }),
  }));
  mocks.createGoal.mockImplementation(async () =>
    Response.json({ goal: { id: `goal-${nextGoal++}` } }, { status: 201 })
  );
  await storeSet(KEY, board, 600);
});

afterEach(() => {
  vi.useRealTimers();
});

async function sentGoal(call = 0) {
  const request = mocks.createGoal.mock.calls[call][0] as Request;
  return { request, body: await request.json() };
}

describe("POST /api/quests/accept", () => {
  it("requires a signed-in player", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    expect((await accept({ questId: "review-queue" })).status).toBe(401);
  });

  it("rejects bad bodies", async () => {
    expect((await accept(null, "{nope")).status).toBe(400);
    expect((await accept({ title: "x" })).status).toBe(400);
    expect(
      (await accept(null, JSON.stringify({ questId: "x".repeat(4000) }))).status
    ).toBe(413);
  });

  it("turns a quest into a goal using only the board's numbers", async () => {
    const res = await accept({
      questId: "review-queue",
      title: "ignored for AI quests",
      target: 1,
      unit: "commits",
      repo: "evil/repo",
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ goalId: "goal-1" });

    const { request, body } = await sentGoal();
    expect(body).toEqual({
      title: "Review duty",
      target: 3,
      unit: "reviews",
      repo: "octo-org/api",
      recurrence: "none",
      deadline: "2026-12-06",
    });
    // The goal is created as the same player, through the goals endpoint itself.
    expect(request.headers.get("cookie")).toBe("next-auth.session-token=abc");
    expect(new URL(request.url).pathname).toBe("/api/goals");

    const saved = await storeGet<QuestBoard>(KEY);
    expect(saved!.accepted).toEqual({ "review-queue": "goal-1" });
    expect(await storeGet(statsKey("2026-W49"))).toEqual({ accepted: 1 });
  });

  it("names template quests with the player's own-language title", async () => {
    await accept({ questId: "steady-commits", title: "  Mantén el ritmo  " });
    expect((await sentGoal()).body.title).toBe("Mantén el ritmo");
  });

  it("still names a template quest when the client sends no title", async () => {
    await accept({ questId: "steady-commits" });
    expect((await sentGoal()).body.title).toBe("Quest: 12 commits");
  });

  it("files open-source quests under the open-source category", async () => {
    await accept({ questId: "oss-merge", title: "Merge elsewhere" });
    expect((await sentGoal()).body).toMatchObject({
      unit: "open_source_prs",
      category: "open-source",
    });
  });

  it("is idempotent", async () => {
    await accept({ questId: "review-queue" });
    const again = await accept({ questId: "review-queue" });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({
      goalId: "goal-1",
      alreadyAccepted: true,
    });
    expect(mocks.createGoal).toHaveBeenCalledTimes(1);
  });

  it("only accepts quests on this week's board", async () => {
    expect((await accept({ questId: "land-pr" })).status).toBe(404);
    vi.setSystemTime(new Date("2026-12-07T00:00:01Z"));
    expect((await accept({ questId: "review-queue" })).status).toBe(404);
    expect(mocks.createGoal).not.toHaveBeenCalled();
  });

  it("refuses when the Quest log is full", async () => {
    goalCount = 5;
    const res = await accept({ questId: "review-queue" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "quest_log_full" });
    expect(mocks.createGoal).not.toHaveBeenCalled();
  });

  it("adds the week to the title when a goal already has that name", async () => {
    mocks.createGoal
      .mockResolvedValueOnce(
        Response.json(
          { error: "duplicate", code: "DUPLICATE_TASK_TITLE" },
          { status: 400 }
        )
      )
      .mockResolvedValueOnce(
        Response.json({ goal: { id: "goal-9" } }, { status: 201 })
      );
    const res = await accept({ questId: "review-queue" });
    expect(res.status).toBe(201);
    expect((await sentGoal(1)).body.title).toBe("Review duty · W49");
  });

  it("passes other goal errors through and remembers nothing", async () => {
    mocks.createGoal.mockResolvedValue(
      Response.json({ error: "Deadline is in the past" }, { status: 400 })
    );
    const res = await accept({ questId: "review-queue" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Deadline is in the past" });
    expect((await storeGet<QuestBoard>(KEY))!.accepted).toEqual({});
  });

  it("handles one accept at a time per player", async () => {
    await storeClaim(`${KEY}:accept`, 15);
    expect((await accept({ questId: "review-queue" })).status).toBe(409);
    expect(mocks.createGoal).not.toHaveBeenCalled();
  });

  it("releases the lock afterwards, even on failure", async () => {
    mocks.createGoal.mockRejectedValueOnce(new Error("boom"));
    await expect(accept({ questId: "review-queue" })).rejects.toThrow("boom");
    expect((await accept({ questId: "review-queue" })).status).toBe(201);
  });
});
