import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  archiveFinishedGoalPeriods: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock("@/lib/webhooks", () => ({ dispatchToAllWebhooks: vi.fn() }));
vi.mock("@/lib/goals-sync", () => ({
  archiveFinishedGoalPeriods: mocks.archiveFinishedGoalPeriods,
}));

import { GET } from "@/app/api/goals/route";

function emptyGoalsTable() {
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => Promise.resolve({ data: [], error: null }),
  };
  mocks.from.mockReturnValue(chain);
}

describe("GET /api/goals archives finished periods first", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.archiveFinishedGoalPeriods.mockResolvedValue({ archived: 0 });
    emptyGoalsTable();
  });

  it("recounts finished periods with the session's GitHub token before reading goals", async () => {
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "dev",
      accessToken: "gh_token",
    });

    const res = await GET();

    expect(res.status).toBe(200);
    expect(mocks.archiveFinishedGoalPeriods).toHaveBeenCalledWith(
      "user-1",
      "dev",
      "gh_token"
    );
    expect(
      mocks.archiveFinishedGoalPeriods.mock.invocationCallOrder[0]
    ).toBeLessThan(mocks.from.mock.invocationCallOrder[0]);
  });

  it("skips the recount when the session has no GitHub token", async () => {
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "dev",
    });

    const res = await GET();

    expect(res.status).toBe(200);
    expect(mocks.archiveFinishedGoalPeriods).not.toHaveBeenCalled();
  });

  it("still loads goals when the recount fails", async () => {
    mocks.getServerSession.mockResolvedValue({
      githubId: "1",
      githubLogin: "dev",
      accessToken: "gh_token",
    });
    mocks.archiveFinishedGoalPeriods.mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ goals: [] });
  });
});
