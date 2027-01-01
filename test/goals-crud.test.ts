import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/goals/route";
import { PATCH, DELETE } from "@/app/api/goals/[id]/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  githubRequest: vi.fn(),
  dispatchToAllWebhooks: vi.fn(),
}));

// after() needs a request scope; here its task just runs straight away.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => task(),
}));
vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/webhooks", () => ({
  dispatchToAllWebhooks: mocks.dispatchToAllWebhooks,
}));
vi.mock("@/lib/sanitize", () => ({
  stripHtml: vi.fn((s: string) => s),
}));

function buildGoal(overrides: Record<string, unknown> = {}) {
  return {
    id: "goal-1",
    user_id: "user-1",
    title: "Test goal",
    target: 10,
    current: 0,
    unit: "commits",
    recurrence: "none",
    deadline: null,
    period_start: null,
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makePostRequest(body: unknown): [Request] {
  return [
    new Request("http://localhost/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  ];
}

function makePatchRequest(
  body: unknown,
  goalId = "goal-1"
): [Request, { params: Promise<{ id: string }> }] {
  return [
    new Request(`http://localhost/api/goals/${goalId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: goalId }) },
  ];
}

function makeDeleteRequest(
  goalId = "goal-1"
): [Request, { params: Promise<{ id: string }> }] {
  return [
    new Request(`http://localhost/api/goals/${goalId}`, {
      method: "DELETE",
    }),
    { params: Promise.resolve({ id: goalId }) },
  ];
}

describe("GET /api/goals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-123",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  });

  it("returns 401 when there is no session", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns 404 when the user cannot be resolved", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(404);
  });

  it("returns goals for the authenticated user", async () => {
    const goals = [
      buildGoal({ id: "goal-1" }),
      buildGoal({ id: "goal-2", title: "Second goal" }),
    ];
    const limitFn = vi.fn().mockResolvedValue({ data: goals, error: null });
    const orderFn = vi.fn().mockReturnValue({ limit: limitFn });
    const eqFn = vi.fn().mockReturnValue({ order: orderFn });

    const inOrderFn = vi.fn().mockResolvedValue({ data: [], error: null });
    const inFn = vi.fn().mockReturnValue({ order: inOrderFn });
    const eqFn2 = vi.fn().mockReturnValue({ in: inFn });

    mocks.supabaseFrom.mockImplementation((table: string) => {
      if (table === "goals") {
        return {
          select: vi.fn().mockReturnValue({ eq: eqFn }),
        };
      }
      if (table === "goal_history") {
        return {
          select: vi.fn().mockReturnValue({ eq: eqFn2 }),
        };
      }
      return {};
    });

    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.goals).toHaveLength(2);
  });

  it.each([
    {
      recurrence: "weekly",
      start: "2026-11-02",
      end: "2026-11-08",
      unit: "commits",
      githubCount: 12,
      achieved: 12,
    },
    {
      recurrence: "monthly",
      start: "2026-09-01",
      end: "2026-09-30",
      unit: "prs",
      githubCount: 11,
      achieved: 11,
    },
    {
      recurrence: "weekly",
      start: "2026-11-02",
      end: "2026-11-08",
      unit: "commits",
      githubCount: null,
      achieved: 4,
    },
    {
      recurrence: "weekly",
      start: "2026-11-02",
      end: "2026-11-08",
      unit: "pages",
      githubCount: null,
      achieved: 4,
    },
  ])(
    "archives $recurrence $unit using the ended period",
    async ({ recurrence, start, end, unit, githubCount, achieved }) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-14T10:00:00Z"));
      try {
        mocks.getServerSession.mockResolvedValue({
          githubId: "gh-123",
          githubLogin: "alice",
          accessToken: "test-token",
        });
        const goal = buildGoal({
          recurrence,
          unit,
          current: 4,
          period_start: start + "T00:00:00Z",
          repo: "alice/widgets",
        });
        const goalSelect = {
          eq: () => ({
            order: () => ({
              limit: async () => ({ data: [goal], error: null }),
            }),
          }),
        };
        const insert = vi.fn().mockResolvedValue({ error: null });
        const update = vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnThis(),
          or: vi.fn().mockReturnThis(),
          select: vi.fn().mockReturnThis(),
          single: vi
            .fn()
            .mockResolvedValue({ data: { ...goal, current: 0 }, error: null }),
        });
        const historyRead = {
          eq: () => ({
            in: () => ({ order: async () => ({ data: [], error: null }) }),
          }),
        };
        mocks.supabaseFrom.mockImplementation((table: string) =>
          table === "goals"
            ? { select: () => goalSelect, update }
            : { insert, select: () => historyRead }
        );
        mocks.githubRequest.mockImplementation(async () =>
          githubCount === null
            ? new Response(null, { status: 503 })
            : Response.json({ total_count: githubCount })
        );

        expect((await GET()).status).toBe(200);
        expect(insert).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            period_start: start + "T00:00:00.000Z",
            period_end: end + "T23:59:59.999Z",
            achieved,
            completed: achieved >= 10,
          })
        );
        expect(update).toHaveBeenCalledWith(
          expect.objectContaining({ current: 0 })
        );
        if (unit === "pages") {
          expect(mocks.githubRequest).not.toHaveBeenCalled();
        } else {
          expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
          const url = new URL(mocks.githubRequest.mock.calls[0][0]);
          expect(url.pathname).toBe(
            unit === "commits" ? "/search/commits" : "/search/issues"
          );
          expect(url.searchParams.get("q")).toContain(
            start + "T00:00:00.000Z.." + end + "T23:59:59.999Z"
          );
          expect(url.searchParams.get("q")).toContain("repo:alice/widgets");
        }
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it("returns an empty array when the user has no goals", async () => {
    const limitFn = vi.fn().mockResolvedValue({ data: [], error: null });
    const orderFn = vi.fn().mockReturnValue({ limit: limitFn });
    const eqFn = vi.fn().mockReturnValue({ order: orderFn });
    mocks.supabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: eqFn }),
    });
    const res = await GET();
    const body = await res.json();
    expect(body.goals).toEqual([]);
  });
});

describe("POST /api/goals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-123",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.dispatchToAllWebhooks.mockResolvedValue(undefined);
  });

  it("returns 401 when there is no session", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const [req] = makePostRequest({ title: "Test", target: 10 });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("creates a goal and returns it with status 201", async () => {
    const createdGoal = buildGoal({
      title: "New goal",
      target: 5,
      unit: "prs",
    });
    mocks.supabaseFrom.mockReturnValue({
      select: vi
        .fn()
        .mockReturnValueOnce({
          eq: vi.fn().mockReturnValue({
            ilike: vi.fn().mockReturnValue({
              maybeSingle: vi
                .fn()
                .mockResolvedValue({ data: null, error: null }),
            }),
          }),
        })
        .mockReturnValueOnce({
          eq: vi.fn().mockResolvedValue({ count: 0, error: null }),
        }),
      insert: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: createdGoal, error: null }),
        }),
      }),
    });
    const [req] = makePostRequest({
      title: "New goal",
      target: 5,
      unit: "prs",
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.goal.title).toBe("New goal");
    expect(body.goal.target).toBe(5);
  });

  it("stores case-variant activity-derived units with their canonical value", async () => {
    const createdGoal = buildGoal({
      title: "New goal",
      target: 5,
      unit: "commits",
    });
    const insert = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: createdGoal, error: null }),
      }),
    });
    mocks.supabaseFrom.mockReturnValue({
      select: vi
        .fn()
        .mockReturnValueOnce({
          eq: vi.fn().mockReturnValue({
            ilike: vi.fn().mockReturnValue({
              maybeSingle: vi
                .fn()
                .mockResolvedValue({ data: null, error: null }),
            }),
          }),
        })
        .mockReturnValueOnce({
          eq: vi.fn().mockResolvedValue({ count: 0, error: null }),
        }),
      insert,
    });
    const [req] = makePostRequest({
      title: "New goal",
      target: 5,
      unit: " Commits ",
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ unit: "commits" })
    );
  });

  it("returns 400 when title is omitted", async () => {
    const [req] = makePostRequest({ target: 10 });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 400 when target exceeds the maximum", async () => {
    const [req] = makePostRequest({ title: "Goal", target: 10001 });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 400 when a goal with the same title already exists", async () => {
    mocks.supabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          ilike: vi.fn().mockReturnValue({
            maybeSingle: vi
              .fn()
              .mockResolvedValue({
                data: { id: "goal-existing" },
                error: null,
              }),
          }),
        }),
      }),
    });
    const [req] = makePostRequest({ title: "READ DOCS", target: 10 });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Task with this title already exists");
    expect(body.code).toBe("DUPLICATE_TASK_TITLE");
  });

  it("treats ILIKE wildcard characters in goal titles literally", async () => {
    const title = "Coverage 80%_\\done";
    const ilike = vi.fn().mockReturnValue({
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    });
    const select = vi
      .fn()
      .mockReturnValueOnce({
        eq: vi.fn().mockReturnValue({ ilike }),
      })
      .mockReturnValueOnce({
        eq: vi.fn().mockResolvedValue({ count: 0, error: null }),
      });
    const createdGoal = buildGoal({ title });

    mocks.supabaseFrom.mockReturnValue({
      select,
      insert: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: createdGoal, error: null }),
        }),
      }),
    });

    const [req] = makePostRequest({ title, target: 10 });
    const res = await POST(req);

    expect(res.status).toBe(201);
    expect(ilike).toHaveBeenCalledWith("title", "Coverage 80\\%\\_\\\\done");
  });

  it("returns 400 when the user already has the maximum number of goals", async () => {
    mocks.supabaseFrom.mockReturnValue({
      select: vi
        .fn()
        .mockReturnValueOnce({
          eq: vi.fn().mockReturnValue({
            ilike: vi.fn().mockReturnValue({
              maybeSingle: vi
                .fn()
                .mockResolvedValue({ data: null, error: null }),
            }),
          }),
        })
        .mockReturnValueOnce({
          eq: vi.fn().mockResolvedValue({ count: 5, error: null }),
        }),
    });
    const [req] = makePostRequest({ title: "Another goal", target: 10 });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });
});

describe("PATCH /api/goals/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-123",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.dispatchToAllWebhooks.mockResolvedValue(undefined);
  });

  it("returns 401 when there is no session", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const [req, ctx] = makePatchRequest({ title: "Updated" });
    const res = await PATCH(req, ctx);
    expect(res.status).toBe(401);
  });

  it("returns 404 when the goal does not exist", async () => {
    const singleFn = vi
      .fn()
      .mockResolvedValue({ data: null, error: { message: "not found" } });
    const eq2Fn = vi.fn().mockReturnValue({ single: singleFn });
    const eq1Fn = vi.fn().mockReturnValue({ eq: eq2Fn });
    mocks.supabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: eq1Fn }),
    });
    const [req, ctx] = makePatchRequest({ title: "Updated" }, "nonexistent");
    const res = await PATCH(req, ctx);
    expect(res.status).toBe(404);
  });

  it("updates the goal title and target", async () => {
    const existing = buildGoal({
      title: "Original",
      target: 10,
      unit: "hours",
    });
    const updated = { ...existing, title: "Updated", target: 20 };
    const selectSingle = vi
      .fn()
      .mockResolvedValue({ data: existing, error: null });
    const selectEq2 = vi.fn().mockReturnValue({ single: selectSingle });
    const selectEq1 = vi.fn().mockReturnValue({ eq: selectEq2 });
    const selectChain = vi.fn().mockReturnValue({ eq: selectEq1 });
    const updateSingle = vi
      .fn()
      .mockResolvedValue({ data: updated, error: null });
    const updateSelect = vi.fn().mockReturnValue({ single: updateSingle });
    const updateEq2 = vi.fn().mockReturnValue({ select: updateSelect });
    const updateEq1 = vi.fn().mockReturnValue({ eq: updateEq2 });
    const updateChain = vi.fn().mockReturnValue({ eq: updateEq1 });
    mocks.supabaseFrom.mockReturnValue({
      select: selectChain,
      update: updateChain,
    });
    const [req, ctx] = makePatchRequest({ title: "Updated", target: 20 });
    const res = await PATCH(req, ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.goal.title).toBe("Updated");
    expect(body.goal.target).toBe(20);
  });

  it("returns 400 for an invalid JSON body", async () => {
    const req = new Request("http://localhost/api/goals/goal-1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: "not-json",
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: "goal-1" }) });
    expect(res.status).toBe(400);
  });

  it("returns 400 when the body is a JSON array", async () => {
    const [req, ctx] = makePatchRequest([]);
    const res = await PATCH(req, ctx);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid request body" });
  });
});

describe("DELETE /api/goals/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-123",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  });

  it("returns 401 when there is no session", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const [req, ctx] = makeDeleteRequest();
    const res = await DELETE(req, ctx);
    expect(res.status).toBe(401);
  });

  it("deletes the goal and returns success", async () => {
    const eq2Fn = vi.fn().mockResolvedValue({ data: null, error: null });
    const eq1Fn = vi.fn().mockReturnValue({ eq: eq2Fn });
    mocks.supabaseFrom.mockReturnValue({
      delete: vi.fn().mockReturnValue({ eq: eq1Fn }),
    });
    const [req, ctx] = makeDeleteRequest();
    const res = await DELETE(req, ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  it("returns 500 when the database delete fails", async () => {
    const eq2Fn = vi
      .fn()
      .mockResolvedValue({ data: null, error: { message: "DB error" } });
    const eq1Fn = vi.fn().mockReturnValue({ eq: eq2Fn });
    mocks.supabaseFrom.mockReturnValue({
      delete: vi.fn().mockReturnValue({ eq: eq1Fn }),
    });
    const [req, ctx] = makeDeleteRequest();
    const res = await DELETE(req, ctx);
    expect(res.status).toBe(500);
  });

  it("returns 404 when the user cannot be resolved", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);
    const [req, ctx] = makeDeleteRequest();
    const res = await DELETE(req, ctx);
    expect(res.status).toBe(404);
  });
});
