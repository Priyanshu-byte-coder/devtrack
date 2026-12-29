import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/milestones/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: mocks.supabaseFrom,
  },
}));

function buildMilestone(overrides: Record<string, unknown> = {}) {
  return {
    id: "milestone-1",
    user_id: "user-1",
    title: "100 Commits",
    description: "Ship 100 commits this quarter",
    target_value: 100,
    current_value: 25,
    unit: "commits",
    target_date: "2026-12-31",
    category: "commits",
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makePostRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/milestones", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function makeRawPostRequest(rawBody: string): NextRequest {
  return new NextRequest("http://localhost/api/milestones", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: rawBody,
  });
}

describe("GET /api/milestones", () => {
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
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("returns 401 when session has no githubId", async () => {
    mocks.getServerSession.mockResolvedValue({ githubLogin: "alice" });

    const res = await GET();

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("returns 404 when the user cannot be resolved", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);

    const res = await GET();

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "User not found" });
  });

  it("returns 500 when the Supabase query fails", async () => {
    const limitFn = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "Database error" },
    });
    const orderFn = vi.fn().mockReturnValue({ limit: limitFn });
    const eqFn = vi.fn().mockReturnValue({ order: orderFn });
    mocks.supabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: eqFn }),
    });

    const res = await GET();

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Failed to fetch milestones" });
  });

  it("returns milestones for the authenticated user", async () => {
    const milestones = [
      buildMilestone({ id: "milestone-1" }),
      buildMilestone({
        id: "milestone-2",
        title: "30-day Streak",
        category: "streak",
      }),
    ];
    const limitFn = vi
      .fn()
      .mockResolvedValue({ data: milestones, error: null });
    const orderFn = vi.fn().mockReturnValue({ limit: limitFn });
    const eqFn = vi.fn().mockReturnValue({ order: orderFn });
    const selectFn = vi.fn().mockReturnValue({ eq: eqFn });
    mocks.supabaseFrom.mockReturnValue({ select: selectFn });

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ milestones });
    expect(mocks.supabaseFrom).toHaveBeenCalledWith("milestones");
    expect(selectFn).toHaveBeenCalledWith("*");
    expect(eqFn).toHaveBeenCalledWith("user_id", "user-1");
    expect(orderFn).toHaveBeenCalledWith("created_at", { ascending: false });
    expect(limitFn).toHaveBeenCalledWith(20);
  });

  it("returns an empty array when Supabase returns null data without error", async () => {
    const limitFn = vi.fn().mockResolvedValue({ data: null, error: null });
    const orderFn = vi.fn().mockReturnValue({ limit: limitFn });
    const eqFn = vi.fn().mockReturnValue({ order: orderFn });
    mocks.supabaseFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: eqFn }),
    });

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ milestones: [] });
  });
});

describe("POST /api/milestones", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-123",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  });

  function setupPostSupabase({
    count = 0,
    inserted = buildMilestone(),
    insertError = null as { message: string } | null,
  } = {}) {
    const insertSingle = vi.fn().mockResolvedValue({
      data: insertError ? null : inserted,
      error: insertError,
    });
    const insertSelect = vi.fn().mockReturnValue({ single: insertSingle });
    const insertFn = vi.fn().mockReturnValue({ select: insertSelect });
    const countEq = vi.fn().mockResolvedValue({ count, error: null });
    const countSelect = vi.fn().mockReturnValue({ eq: countEq });

    mocks.supabaseFrom.mockReturnValue({
      select: countSelect,
      insert: insertFn,
    });

    return { insertFn, countSelect, countEq };
  }

  it("returns 401 when there is no session", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const res = await POST(
      makePostRequest({
        title: "100 Commits",
        targetValue: 100,
        targetDate: "2026-12-31",
      })
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("returns 400 for malformed JSON body", async () => {
    const res = await POST(makeRawPostRequest("{not-valid-json"));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid JSON" });
  });

  it("returns 400 when body is null or not an object", async () => {
    const nullRes = await POST(makePostRequest(null));
    expect(nullRes.status).toBe(400);
    expect(await nullRes.json()).toEqual({ error: "Invalid request body" });

    const primitiveRes = await POST(makePostRequest("hello"));
    expect(primitiveRes.status).toBe(400);
    expect(await primitiveRes.json()).toEqual({
      error: "Invalid request body",
    });
  });

  it("returns 400 when title is missing or blank", async () => {
    const missingRes = await POST(
      makePostRequest({ targetValue: 10, targetDate: "2026-12-31" })
    );
    expect(missingRes.status).toBe(400);
    expect(await missingRes.json()).toEqual({
      error: "title must be a non-empty string",
    });

    const blankRes = await POST(
      makePostRequest({
        title: "   ",
        targetValue: 10,
        targetDate: "2026-12-31",
      })
    );
    expect(blankRes.status).toBe(400);
    expect(await blankRes.json()).toEqual({
      error: "title must be a non-empty string",
    });
  });

  it("returns 400 when title contains only HTML tags", async () => {
    const res = await POST(
      makePostRequest({
        title: "<script>   </script>",
        targetValue: 10,
        targetDate: "2026-12-31",
      })
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "title must not be empty" });
  });

  it.each([
    ["missing", undefined],
    ["a string", "100"],
    ["a float", 10.5],
    ["zero", 0],
    ["negative", -5],
    ["above 1,000,000", 1_000_001],
  ])("returns 400 when targetValue is %s", async (_label, targetValue) => {
    const res = await POST(
      makePostRequest({
        title: "Valid title",
        targetValue,
        targetDate: "2026-12-31",
      })
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "targetValue must be an integer between 1 and 1,000,000",
    });
  });

  it.each([
    ["missing", undefined],
    ["non-string", 123456],
    ["invalid date string", "not-a-date"],
  ])("returns 400 when targetDate is %s", async (_label, targetDate) => {
    const res = await POST(
      makePostRequest({
        title: "Valid title",
        targetValue: 10,
        targetDate,
      })
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "targetDate must be a valid date string",
    });
  });

  it("returns 404 when the user cannot be resolved", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);

    const res = await POST(
      makePostRequest({
        title: "100 Commits",
        targetValue: 100,
        targetDate: "2026-12-31",
      })
    );

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "User not found" });
  });

  it("returns 400 when the user has reached the maximum of 20 milestones", async () => {
    setupPostSupabase({ count: 20 });

    const res = await POST(
      makePostRequest({
        title: "21st Milestone",
        targetValue: 10,
        targetDate: "2026-12-31",
      })
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "You can have at most 20 milestones.",
    });
  });

  it("returns 500 when the Supabase insert fails", async () => {
    setupPostSupabase({
      count: 2,
      insertError: { message: "Insert failed" },
    });

    const res = await POST(
      makePostRequest({
        title: "100 Commits",
        targetValue: 100,
        targetDate: "2026-12-31",
      })
    );

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Failed to create milestone" });
  });

  it("creates a milestone and returns 201 with sanitized fields and defaults", async () => {
    const created = buildMilestone({
      title: "Ship v2",
      description: "Clean description",
      target_value: 50,
      current_value: 50,
      unit: "units",
      category: "custom",
    });
    const { insertFn } = setupPostSupabase({ count: 1, inserted: created });

    const res = await POST(
      makePostRequest({
        title: "<b>Ship v2</b>",
        description: "<i>Clean description</i>",
        targetValue: 50,
        currentValue: 999,
        unit: "   ",
        targetDate: "2026-12-31",
        category: "unknown-category",
      })
    );

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ milestone: created });
    expect(insertFn).toHaveBeenCalledWith({
      user_id: "user-1",
      title: "Ship v2",
      description: "Clean description",
      target_value: 50,
      current_value: 50,
      unit: "units",
      target_date: "2026-12-31",
      category: "custom",
      auto_sync: false,
    });
  });

  it("stores auto_sync true for a non-custom category when requested", async () => {
    const created = buildMilestone({ category: "commits", auto_sync: true });
    const { insertFn } = setupPostSupabase({ inserted: created });

    const res = await POST(
      makePostRequest({
        title: "100 Commits",
        targetValue: 100,
        targetDate: "2026-12-31",
        category: "commits",
        autoSync: true,
      })
    );

    expect(res.status).toBe(201);
    expect(insertFn).toHaveBeenCalledWith(
      expect.objectContaining({ category: "commits", auto_sync: true })
    );
  });

  it("defaults auto_sync to false when autoSync is missing", async () => {
    const created = buildMilestone({ category: "streak" });
    const { insertFn } = setupPostSupabase({ inserted: created });

    const res = await POST(
      makePostRequest({
        title: "30-day streak",
        targetValue: 30,
        targetDate: "2026-12-31",
        category: "streak",
      })
    );

    expect(res.status).toBe(201);
    expect(insertFn).toHaveBeenCalledWith(
      expect.objectContaining({ auto_sync: false })
    );
  });

  it("returns 400 when autoSync is present but not a boolean", async () => {
    const res = await POST(
      makePostRequest({
        title: "100 Commits",
        targetValue: 100,
        targetDate: "2026-12-31",
        category: "commits",
        autoSync: "true",
      })
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "autoSync must be a boolean" });
  });

  it("forces auto_sync false for custom milestones even when autoSync is true", async () => {
    const created = buildMilestone({ category: "custom", auto_sync: false });
    const { insertFn } = setupPostSupabase({ inserted: created });

    const res = await POST(
      makePostRequest({
        title: "Custom goal",
        targetValue: 10,
        targetDate: "2026-12-31",
        category: "custom",
        autoSync: true,
      })
    );

    expect(res.status).toBe(201);
    expect(insertFn).toHaveBeenCalledWith(
      expect.objectContaining({ category: "custom", auto_sync: false })
    );
  });

  it("creates a milestone with explicit valid category, unit, and currentValue", async () => {
    const created = buildMilestone({
      title: "30-Day Streak",
      description: "",
      target_value: 30,
      current_value: 12,
      unit: "days",
      target_date: "2026-06-30",
      category: "streak",
    });
    const { insertFn } = setupPostSupabase({ count: 0, inserted: created });

    const res = await POST(
      makePostRequest({
        title: "30-Day Streak",
        targetValue: 30,
        currentValue: 12,
        unit: "  days  ",
        targetDate: "2026-06-30",
        category: "streak",
      })
    );

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ milestone: created });
    expect(insertFn).toHaveBeenCalledWith({
      user_id: "user-1",
      title: "30-Day Streak",
      description: "",
      target_value: 30,
      current_value: 12,
      unit: "days",
      target_date: "2026-06-30",
      category: "streak",
      auto_sync: false,
    });
  });
});
