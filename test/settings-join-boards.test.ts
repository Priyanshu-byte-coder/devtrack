/**
 * Turning the leaderboard on in settings puts the member on the saved boards
 * after the response, instead of leaving them off until the refresh job runs
 * (up to ~10 hours overnight).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  clearLeaderboardCache: vi.fn(),
  addPlayerToBoards: vi.fn(),
  invalidatePublicProfile: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => {
    mocks.afterCallbacks.push(fn);
  },
}));
vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/crypto", () => ({ encryptToken: vi.fn() }));
vi.mock("@/lib/indexnow", () => ({ submitToIndexNow: vi.fn() }));
vi.mock("@/lib/leaderboard", () => ({
  clearLeaderboardCache: mocks.clearLeaderboardCache,
  addPlayerToBoards: mocks.addPlayerToBoards,
}));
vi.mock("@/lib/public-profile-tags", () => ({
  invalidatePublicProfile: mocks.invalidatePublicProfile,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));

type Visibility = { is_public: boolean; leaderboard_opt_in: boolean };

function setupSupabase(before: Visibility, after: Partial<Visibility>) {
  const row = {
    id: "user-uuid",
    github_login: "alice",
    bio: "",
    pinned_repos: [],
    weekly_digest_opt_in: false,
    timezone: "UTC",
    ...before,
  };
  const single = vi.fn().mockResolvedValue({ data: row, error: null });
  const updateSingle = vi
    .fn()
    .mockResolvedValue({ data: { ...row, ...after }, error: null });
  mocks.supabaseFrom.mockReturnValue({
    select: () => ({ eq: () => ({ single }) }),
    update: () => ({
      eq: () => ({ select: () => ({ single: updateSingle }) }),
    }),
  });
}

async function patch(body: Record<string, unknown>) {
  const { PATCH } = await import("@/app/api/user/settings/route");
  const res = await PATCH(
    new NextRequest("http://localhost/api/user/settings", {
      method: "PATCH",
      body: JSON.stringify(body),
    })
  );
  // Run what the route left for after the response.
  for (const fn of mocks.afterCallbacks) await fn();
  return res;
}

describe("PATCH /api/user/settings adds a member who joins to the boards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.afterCallbacks.length = 0;
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid" });
    mocks.clearLeaderboardCache.mockResolvedValue(undefined);
    mocks.addPlayerToBoards.mockResolvedValue(undefined);
  });

  it("adds a member who opts in", async () => {
    setupSupabase(
      { is_public: true, leaderboard_opt_in: false },
      { leaderboard_opt_in: true }
    );

    const res = await patch({ leaderboard_opt_in: true });

    expect(res.status).toBe(200);
    expect(mocks.addPlayerToBoards).toHaveBeenCalledExactlyOnceWith({
      id: "user-uuid",
      github_login: "alice",
      is_sponsor: false,
    });
    // Once for the settings change itself, once more after their rank exists.
    expect(mocks.invalidatePublicProfile).toHaveBeenCalledTimes(2);
    expect(mocks.invalidatePublicProfile).toHaveBeenLastCalledWith("alice");
  });

  it("adds an opted-in member who makes their profile public", async () => {
    setupSupabase(
      { is_public: false, leaderboard_opt_in: true },
      { is_public: true }
    );

    await patch({ is_public: true });

    expect(mocks.addPlayerToBoards).toHaveBeenCalledOnce();
  });

  it("doesn't add a member who makes their profile public but isn't opted in", async () => {
    setupSupabase(
      { is_public: false, leaderboard_opt_in: false },
      { is_public: true }
    );

    await patch({ is_public: true });

    expect(mocks.addPlayerToBoards).not.toHaveBeenCalled();
  });

  it("doesn't add a member who was already listed", async () => {
    setupSupabase(
      { is_public: true, leaderboard_opt_in: true },
      { leaderboard_opt_in: true }
    );

    await patch({ leaderboard_opt_in: true });

    expect(mocks.addPlayerToBoards).not.toHaveBeenCalled();
  });

  it("doesn't add a member who leaves", async () => {
    setupSupabase(
      { is_public: true, leaderboard_opt_in: true },
      { leaderboard_opt_in: false }
    );

    await patch({ leaderboard_opt_in: false });

    expect(mocks.addPlayerToBoards).not.toHaveBeenCalled();
  });

  it("still answers 200 when adding to the boards fails", async () => {
    setupSupabase(
      { is_public: true, leaderboard_opt_in: false },
      { leaderboard_opt_in: true }
    );
    mocks.addPlayerToBoards.mockRejectedValue(new Error("redis down"));

    const res = await patch({ leaderboard_opt_in: true });

    expect(res.status).toBe(200);
    // Only the settings change's own purge; nothing after the failed add.
    expect(mocks.invalidatePublicProfile).toHaveBeenCalledTimes(1);
  });

  it("refuses a member an admin took off the leaderboard", async () => {
    setupSupabase({ is_public: true, leaderboard_opt_in: false }, {});
    const users = mocks.supabaseFrom();
    const update = vi.fn();
    mocks.supabaseFrom.mockImplementation((table: string) =>
      table === "leaderboard_blocks"
        ? {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { user_id: "user-uuid" },
                  error: null,
                }),
              }),
            }),
          }
        : { ...users, update }
    );

    const res = await patch({ leaderboard_opt_in: true });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("leaderboard_blocked");
    expect(update).not.toHaveBeenCalled();
    expect(mocks.addPlayerToBoards).not.toHaveBeenCalled();
  });
});
