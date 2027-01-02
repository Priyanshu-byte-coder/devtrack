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
  supabaseRpc: vi.fn(),
  cacheGet: vi.fn(),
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
  supabaseAdmin: { from: mocks.supabaseFrom, rpc: mocks.supabaseRpc },
}));
vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: mocks.cacheGet,
  cacheSet: vi.fn(),
  cacheDelete: vi.fn(),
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
});

/**
 * A small users row and leaderboard_blocks row. Like the database trigger, a
 * blocked player's leaderboard_opt_in is always stored as false.
 */
function hiddenPlayer(
  row: Visibility,
  { block = true, checkFails = false } = {}
) {
  const user: Record<string, unknown> = {
    id: "user-uuid",
    github_login: "alice",
    bio: "",
    public_since: null,
    ...row,
  };
  const blocks: Record<string, unknown>[] = block
    ? [{ github_id: "gh-1", was_opted_in: true }]
    : [];
  const matching = (column: string, value: unknown) =>
    blocks.filter((entry) => entry[column] === value);

  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "leaderboard_blocks")
      return {
        select: () => ({
          eq: (column: string, value: unknown) => ({
            maybeSingle: async () =>
              checkFails
                ? { data: null, error: { message: "timeout" } }
                : { data: matching(column, value)[0] ?? null, error: null },
          }),
        }),
        update: (change: object) => ({
          eq: async (column: string, value: unknown) => {
            for (const entry of matching(column, value))
              Object.assign(entry, change);
            return { error: checkFails ? { message: "timeout" } : null };
          },
        }),
      };
    return {
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { ...user }, error: null }),
        }),
      }),
      update: (change: object) => {
        Object.assign(user, change);
        if (block) user.leaderboard_opt_in = false;
        return {
          eq: () => ({
            error: null,
            select: () => ({
              single: async () => ({ data: { ...user }, error: null }),
            }),
          }),
        };
      },
    };
  });
  return { user, blocks };
}

describe("PATCH /api/user/settings for a player an admin hid", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.afterCallbacks.length = 0;
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid" });
    mocks.clearLeaderboardCache.mockResolvedValue(undefined);
  });

  it("refuses to put them back and saves nothing", async () => {
    const { user } = hiddenPlayer({
      is_public: false,
      leaderboard_opt_in: false,
    });
    const res = await patch({ leaderboard_opt_in: true, bio: "hi" });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("leaderboard_blocked");
    expect(user).toMatchObject({ is_public: false, bio: "" });
    expect(mocks.addPlayerToBoards).not.toHaveBeenCalled();
  });

  it("refuses too when the check fails, going by what was stored", async () => {
    const { user } = hiddenPlayer(
      { is_public: false, leaderboard_opt_in: false },
      { checkFails: true }
    );
    const res = await patch({ leaderboard_opt_in: true, bio: "hi" });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("leaderboard_blocked");
    expect(mocks.addPlayerToBoards).not.toHaveBeenCalled();
    // The rest was saved, but a refused request publishes no profile.
    expect(user).toMatchObject({
      is_public: false,
      public_since: null,
      bio: "hi",
    });
    expect(mocks.invalidatePublicProfile).toHaveBeenCalledWith("alice");
  });

  it("still lets everyone else join when the check fails", async () => {
    hiddenPlayer(
      { is_public: true, leaderboard_opt_in: false },
      { block: false, checkFails: true }
    );
    expect((await patch({ leaderboard_opt_in: true })).status).toBe(200);
    expect(mocks.addPlayerToBoards).toHaveBeenCalledOnce();
  });

  it("remembers an opt-out, so restoring doesn't undo it", async () => {
    const { blocks } = hiddenPlayer({
      is_public: true,
      leaderboard_opt_in: false,
    });
    expect((await patch({ bio: "hi" })).status).toBe(200);
    expect(blocks[0].was_opted_in).toBe(true);
    expect((await patch({ leaderboard_opt_in: false })).status).toBe(200);
    expect(blocks[0].was_opted_in).toBe(false);
  });

  it("saves an opt-out when the block can't be updated", async () => {
    const { user } = hiddenPlayer(
      { is_public: true, leaderboard_opt_in: true },
      { block: false, checkFails: true }
    );
    expect((await patch({ leaderboard_opt_in: false })).status).toBe(200);
    expect(user.leaderboard_opt_in).toBe(false);
  });
});

describe("GET /api/user/settings records the visit", () => {
  const load = async () => {
    const { GET } = await import("@/app/api/user/settings/route");
    return GET(new NextRequest("http://localhost/api/user/settings"));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.afterCallbacks.length = 0;
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid" });
    mocks.cacheGet.mockResolvedValue(null);
    mocks.supabaseRpc.mockResolvedValue({ data: null, error: null });
    setupSupabase({ is_public: true, leaderboard_opt_in: true }, {});
  });

  it("after the response, for the signed-in member", async () => {
    expect((await load()).status).toBe(200);
    expect(mocks.supabaseRpc).not.toHaveBeenCalled();
    for (const fn of mocks.afterCallbacks) await fn();
    expect(mocks.supabaseRpc).toHaveBeenCalledExactlyOnceWith(
      "record_activity_day",
      { p_user_id: "user-uuid" }
    );
  });

  it("not again while the settings are cached", async () => {
    mocks.cacheGet.mockResolvedValue({ id: "user-uuid" });
    expect((await load()).status).toBe(200);
    expect(mocks.afterCallbacks).toHaveLength(0);
  });

  it("without failing before the migration or during an outage", async () => {
    mocks.supabaseRpc.mockResolvedValueOnce({
      data: null,
      error: { message: "function not found" },
    });
    mocks.supabaseRpc.mockRejectedValueOnce(new Error("down"));
    for (let i = 0; i < 2; i++) {
      expect((await load()).status).toBe(200);
      await expect(mocks.afterCallbacks[i]()).resolves.toBeUndefined();
    }
  });
});
