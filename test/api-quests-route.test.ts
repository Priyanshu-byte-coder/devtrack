import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  githubRequest: vi.fn(),
  groqChatCompletion: vi.fn(),
  checkAiQuota: vi.fn(),
  getRequestLocale: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/groq", () => ({ groqChatCompletion: mocks.groqChatCompletion }));
vi.mock("@/lib/ai-quota", () => ({ checkAiQuota: mocks.checkAiQuota }));
vi.mock("@/i18n/locale", () => ({ getRequestLocale: mocks.getRequestLocale }));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock("@/lib/metrics-cache", () => ({ getRedisClient: () => null }));

import { GET } from "@/app/api/quests/route";
import { boardKey, statsKey } from "@/lib/quests/board";
import {
  resetQuestMemoryStore,
  storeClaim,
  storeGet,
  storeSet,
} from "@/lib/quests/store";
import type { QuestBoard } from "@/lib/quests/types";

const NOW = new Date("2026-12-05T12:00:00.000Z"); // 2026-W49

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });

/** 40 commits in 4 weeks and 2 reviews waiting in octo-org/api; everything else 0. */
function github(url: string) {
  const q = new URL(url).searchParams.get("q")!;
  if (q.includes("review-requested")) {
    return json({
      total_count: 2,
      items: Array(2).fill({
        repository_url: "https://api.github.com/repos/octo-org/api",
      }),
    });
  }
  if (q.includes("author-date")) return json({ total_count: 40 });
  return json({ total_count: 0, items: [] });
}

const goodReply = {
  intro: "2 PRs in octo-org/api need a reviewer. That's you.",
  quests: [
    {
      id: "review-queue",
      title: "Review duty",
      why: "2 PRs wait for you in octo-org/api.",
    },
    {
      id: "steady-commits",
      title: "Keep the beat",
      why: "40 commits in 4 weeks. Aim for 12.",
    },
    {
      id: "report-issue",
      title: "Bug hunter",
      why: "Open 1 issue in a project you use.",
    },
  ],
};

function groqReply(content: unknown, finish_reason = "stop") {
  return json({
    model: "llama-3.3-70b-versatile",
    choices: [{ finish_reason, message: { content: JSON.stringify(content) } }],
  });
}

let goalCount = 2;
let goalRows: Array<{ id: string; current: number }> = [];

async function load() {
  const res = await GET();
  return { res, body: await res.json() };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("GROQ_API_KEY", "test-key");
  resetQuestMemoryStore();
  for (const mock of Object.values(mocks)) mock.mockReset();
  goalCount = 2;
  goalRows = [];
  mocks.getServerSession.mockResolvedValue({
    githubId: "42",
    githubLogin: "octocat",
    accessToken: "gh-token",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  mocks.getRequestLocale.mockResolvedValue("en");
  mocks.checkAiQuota.mockResolvedValue(null);
  mocks.githubRequest.mockImplementation(async (url: string) => github(url));
  mocks.groqChatCompletion.mockResolvedValue(groqReply(goodReply));
  mocks.from.mockImplementation(() => ({
    select: (_cols: string, opts?: { head?: boolean }) =>
      opts?.head
        ? { eq: async () => ({ count: goalCount, error: null }) }
        : { eq: () => ({ in: async () => ({ data: goalRows, error: null }) }) },
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("GET /api/quests", () => {
  it("requires a signed-in player", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
  });

  it("builds this week's board once and serves it from cache after", async () => {
    const first = await load();
    expect(first.res.status).toBe(200);
    expect(first.body.player).toBe("octocat");
    expect(first.body.slots).toEqual({ used: 2, max: 5 });

    const board: QuestBoard = first.body.board;
    expect(board).toMatchObject({
      week: "2026-W49",
      weekNumber: 49,
      deadline: "2026-12-06",
      source: "ai",
      model: "llama-3.3-70b-versatile",
      intro: goodReply.intro,
    });
    // Targets, units and repos come from code; the model only wrote the words.
    expect(
      board.quests.map((q) => [q.id, q.unit, q.target, q.repo, q.title])
    ).toEqual([
      ["review-queue", "reviews", 1, "octo-org/api", "Review duty"],
      ["steady-commits", "commits", 12, null, "Keep the beat"],
      ["report-issue", "issues_opened", 1, null, "Bug hunter"],
    ]);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(10);
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1);

    const second = await load();
    expect(second.body.board).toEqual(board);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(10);
    expect(mocks.groqChatCompletion).toHaveBeenCalledTimes(1);

    expect(await storeGet(statsKey("2026-W49"))).toEqual({
      boards: 1,
      offered: 3,
      ai: 1,
    });
  });

  it("sends the model facts and candidates only, in the player's language", async () => {
    mocks.getRequestLocale.mockResolvedValue("es");
    await load();
    const [request, options] = mocks.groqChatCompletion.mock.calls[0];
    const prompt = request.messages[1].content as string;
    expect(prompt).toContain("Choose 3 quests.");
    expect(prompt).toContain("Write in Spanish.");
    expect(prompt).toContain(
      "2 open PRs waiting for their review (2 in octo-org/api)"
    );
    expect(JSON.stringify(request)).not.toContain("gh-token");
    expect(request.max_tokens).toBe(4000);
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ["no-key", () => vi.stubEnv("GROQ_API_KEY", "")],
    [
      "quota",
      () =>
        mocks.checkAiQuota.mockResolvedValue(
          new Response(null, { status: 429 })
        ),
    ],
  ])(
    "uses template quests without calling the model (%s)",
    async (reason, setup) => {
      setup();
      const { body } = await load();
      expect(body.board).toMatchObject({
        source: "template",
        fallbackReason: reason,
        introKey: "reviews",
      });
      expect(body.board.intro).toBeUndefined();
      expect(body.board.quests.map((q: { id: string }) => q.id)).toEqual([
        "review-queue",
        "steady-commits",
        "report-issue",
      ]);
      expect(mocks.groqChatCompletion).not.toHaveBeenCalled();
      expect(await storeGet(statsKey("2026-W49"))).toMatchObject({
        template: 1,
        [`fallback:${reason}`]: 1,
      });
    }
  );

  it.each([
    [
      "truncated",
      () =>
        mocks.groqChatCompletion.mockResolvedValue(
          groqReply(goodReply, "length")
        ),
    ],
    [
      "invalid",
      () =>
        mocks.groqChatCompletion.mockResolvedValue(
          groqReply({ ...goodReply, intro: "You have 99 PRs to review!" })
        ),
    ],
    [
      "http",
      () =>
        mocks.groqChatCompletion.mockResolvedValue(json({}, { status: 500 })),
    ],
    [
      "timeout",
      () =>
        mocks.groqChatCompletion.mockRejectedValue(
          Object.assign(new Error("timed out"), { name: "TimeoutError" })
        ),
    ],
  ])(
    "falls back to template quests when the model's reply is %s",
    async (reason, setup) => {
      setup();
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { res, body } = await load();
      expect(res.status).toBe(200);
      expect(body.board).toMatchObject({
        source: "template",
        fallbackReason: reason,
      });
      warn.mockRestore();
    }
  );

  it("passes GitHub's rate limit through", async () => {
    mocks.githubRequest.mockResolvedValue(
      json(
        { message: "API rate limit exceeded" },
        {
          status: 403,
          headers: {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(Math.floor(NOW.getTime() / 1000) + 60),
          },
        }
      )
    );
    const res = await GET();
    expect(res.status).toBe(429);
    expect(await storeGet(boardKey("user-1", "2026-W49"))).toBeNull();
  });

  it("asks for a fresh sign-in when the token has expired", async () => {
    mocks.githubRequest.mockResolvedValue(json({}, { status: 401 }));
    const { res, body } = await load();
    expect(res.status).toBe(401);
    expect(body.error).toBe("token_expired");
  });

  it("waits for a board another tab is generating instead of generating twice", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout"] });
    vi.setSystemTime(NOW);
    await storeClaim(`${boardKey("user-1", "2026-W49")}:lock`, 60);
    const pending = GET();
    await storeSet(
      boardKey("user-1", "2026-W49"),
      { week: "2026-W49", quests: [] },
      60
    );
    await vi.advanceTimersByTimeAsync(600);
    const res = await pending;
    expect(res.status).toBe(200);
    expect((await res.json()).board).toEqual({ week: "2026-W49", quests: [] });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("answers 503 if the other tab never finishes", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout"] });
    vi.setSystemTime(NOW);
    await storeClaim(`${boardKey("user-1", "2026-W49")}:lock`, 60);
    const pending = GET();
    await vi.advanceTimersByTimeAsync(9_000);
    const res = await pending;
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("5");
  });

  it("scores last week's quests against the targets they were set", async () => {
    const lastWeek = {
      version: 1,
      week: "2026-W48",
      quests: [
        { id: "review-queue", target: 2 },
        { id: "steady-commits", target: 12 },
        { id: "report-issue", target: 1 },
      ],
      accepted: { "review-queue": "goal-a", "steady-commits": "goal-b" },
    };
    await storeSet(boardKey("user-1", "2026-W48"), lastWeek, 600);
    goalRows = [
      { id: "goal-a", current: 3 },
      { id: "goal-b", current: 7 },
    ];
    const { body } = await load();
    expect(body.board.lastWeek).toEqual({
      offered: 3,
      accepted: 2,
      completed: 1,
    });
    expect(await storeGet(statsKey("2026-W48"))).toEqual({ completed: 1 });
  });
});
