import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/goals/history/route";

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

describe("GET /api/goals/history", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 Unauthorized when session is absent", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const res = await GET();
    expect(res.status).toBe(401);

    const body = await res.json();
    expect(body).toEqual({ error: "Unauthorized" });

    expect(mocks.resolveAppUser).not.toHaveBeenCalled();
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
  });

  it("returns 401 Unauthorized when session has no githubId", async () => {
    mocks.getServerSession.mockResolvedValue({
      user: { name: "User Without GithubId" },
      githubLogin: "testuser",
    });

    const res = await GET();
    expect(res.status).toBe(401);

    const body = await res.json();
    expect(body).toEqual({ error: "Unauthorized" });

    expect(mocks.resolveAppUser).not.toHaveBeenCalled();
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
  });

  it("returns 404 User not found when resolveAppUser returns null", async () => {
    mocks.getServerSession.mockResolvedValue({
      githubId: "12345",
      githubLogin: "testuser",
    });
    mocks.resolveAppUser.mockResolvedValue(null);

    const res = await GET();
    expect(res.status).toBe(404);

    const body = await res.json();
    expect(body).toEqual({ error: "User not found" });

    expect(mocks.resolveAppUser).toHaveBeenCalledWith("12345", "testuser");
    expect(mocks.supabaseFrom).not.toHaveBeenCalled();
  });

  it("returns 500 when Supabase query returns an error", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    mocks.getServerSession.mockResolvedValue({
      githubId: "12345",
      githubLogin: "testuser",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

    const limitMock = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "Database connection failed" },
    });
    const orderMock = vi.fn().mockReturnValue({ limit: limitMock });
    const eqMock = vi.fn().mockReturnValue({ order: orderMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    mocks.supabaseFrom.mockReturnValue({ select: selectMock });

    const res = await GET();
    expect(res.status).toBe(500);

    const body = await res.json();
    expect(body).toEqual({ error: "Failed to fetch goal history" });

    expect(mocks.supabaseFrom).toHaveBeenCalledWith("goal_history");
    expect(selectMock).toHaveBeenCalled();
    expect(eqMock).toHaveBeenCalledWith("user_id", "user-123");
    expect(orderMock).toHaveBeenCalledWith("period_end", { ascending: false });
    expect(limitMock).toHaveBeenCalledWith(50);

    consoleErrorSpy.mockRestore();
  });

  it("returns empty history array when no history records exist", async () => {
    mocks.getServerSession.mockResolvedValue({
      githubId: "12345",
      githubLogin: "testuser",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

    const limitMock = vi.fn().mockResolvedValue({
      data: [],
      error: null,
    });
    const orderMock = vi.fn().mockReturnValue({ limit: limitMock });
    const eqMock = vi.fn().mockReturnValue({ order: orderMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    mocks.supabaseFrom.mockReturnValue({ select: selectMock });

    const res = await GET();
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toEqual({ history: [] });
  });

  it("returns empty history array when Supabase returns null data with no error", async () => {
    mocks.getServerSession.mockResolvedValue({
      githubId: "12345",
      githubLogin: "testuser",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

    const limitMock = vi.fn().mockResolvedValue({
      data: null,
      error: null,
    });
    const orderMock = vi.fn().mockReturnValue({ limit: limitMock });
    const eqMock = vi.fn().mockReturnValue({ order: orderMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    mocks.supabaseFrom.mockReturnValue({ select: selectMock });

    const res = await GET();
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toEqual({ history: [] });
  });

  it("returns mapped goal history with flattened goals relation", async () => {
    mocks.getServerSession.mockResolvedValue({
      githubId: "12345",
      githubLogin: "testuser",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-123" });

    const mockHistoryData = [
      {
        id: "hist-1",
        goal_id: "goal-1",
        period_start: "2026-01-01T00:00:00Z",
        period_end: "2026-01-07T23:59:59Z",
        target: 10,
        achieved: 12,
        completed: true,
        goals: {
          title: "Weekly Commits",
          unit: "commits",
        },
      },
      {
        id: "hist-2",
        goal_id: "goal-2",
        period_start: "2026-01-01T00:00:00Z",
        period_end: "2026-01-07T23:59:59Z",
        target: 5,
        achieved: 3,
        completed: false,
        goals: [
          {
            title: "PR Reviews",
            unit: "prs",
          },
        ],
      },
      {
        id: "hist-3",
        goal_id: "goal-deleted",
        period_start: "2025-12-01T00:00:00Z",
        period_end: "2025-12-07T23:59:59Z",
        target: 20,
        achieved: 20,
        completed: true,
        goals: null,
      },
    ];

    const limitMock = vi.fn().mockResolvedValue({
      data: mockHistoryData,
      error: null,
    });
    const orderMock = vi.fn().mockReturnValue({ limit: limitMock });
    const eqMock = vi.fn().mockReturnValue({ order: orderMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    mocks.supabaseFrom.mockReturnValue({ select: selectMock });

    const res = await GET();
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toEqual({
      history: [
        {
          id: "hist-1",
          goal_id: "goal-1",
          goal_title: "Weekly Commits",
          goal_unit: "commits",
          period_start: "2026-01-01T00:00:00Z",
          period_end: "2026-01-07T23:59:59Z",
          target: 10,
          achieved: 12,
          completed: true,
        },
        {
          id: "hist-2",
          goal_id: "goal-2",
          goal_title: "PR Reviews",
          goal_unit: "prs",
          period_start: "2026-01-01T00:00:00Z",
          period_end: "2026-01-07T23:59:59Z",
          target: 5,
          achieved: 3,
          completed: false,
        },
        {
          id: "hist-3",
          goal_id: "goal-deleted",
          goal_title: "Deleted goal",
          goal_unit: "",
          period_start: "2025-12-01T00:00:00Z",
          period_end: "2025-12-07T23:59:59Z",
          target: 20,
          achieved: 20,
          completed: true,
        },
      ],
    });

    expect(mocks.supabaseFrom).toHaveBeenCalledWith("goal_history");
    expect(eqMock).toHaveBeenCalledWith("user_id", "user-123");
    expect(orderMock).toHaveBeenCalledWith("period_end", { ascending: false });
    expect(limitMock).toHaveBeenCalledWith(50);
  });
});
