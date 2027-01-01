import "./setup";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * New accounts start on the public leaderboard; returning accounts keep
 * their choice.
 */
const mocks = vi.hoisted(() => ({
  existing: null as { id: string } | null,
  update: vi.fn(),
  clearLeaderboardCache: vi.fn(),
  addPlayerToBoards: vi.fn(),
  invalidatePublicProfile: vi.fn(),
  submitToIndexNow: vi.fn(),
  syncAchievements: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => {
    mocks.afterCallbacks.push(fn);
  },
}));

vi.mock("@/lib/supabase", () => ({
  isSupabaseAdminAvailable: true,
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: mocks.existing, error: null }),
        }),
      }),
      upsert: () => ({
        select: () => ({
          single: async () => ({ data: { id: "user-1" }, error: null }),
        }),
      }),
      update: (values: unknown) => {
        mocks.update(values);
        return { eq: async () => ({ error: null }) };
      },
    }),
  },
}));
vi.mock("@/lib/github-achievements", () => ({
  syncGitHubAchievementsForUser: mocks.syncAchievements,
}));
vi.mock("@/lib/leaderboard", () => ({
  clearLeaderboardCache: mocks.clearLeaderboardCache,
  addPlayerToBoards: mocks.addPlayerToBoards,
}));
vi.mock("@/lib/public-profile-tags", () => ({
  invalidatePublicProfile: mocks.invalidatePublicProfile,
}));
vi.mock("@/lib/indexnow", () => ({
  submitToIndexNow: mocks.submitToIndexNow,
}));

let signIn: (args: unknown) => Promise<boolean>;

beforeAll(async () => {
  process.env.NEXTAUTH_SECRET = "test-secret";
  const mod = await import("../src/lib/auth");
  signIn = mod.authOptions.callbacks!.signIn as never;
});

const githubSignIn = () =>
  signIn({
    account: { provider: "github" },
    profile: { id: 4242, login: "NewDev" },
    user: {},
  });

describe("first sign-in", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.afterCallbacks.length = 0;
    mocks.addPlayerToBoards.mockResolvedValue(undefined);
  });

  it("puts a new account on the public leaderboard", async () => {
    mocks.existing = null;
    expect(await githubSignIn()).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ is_public: true, leaderboard_opt_in: true })
    );
    expect(mocks.clearLeaderboardCache).toHaveBeenCalledOnce();
    expect(mocks.submitToIndexNow).toHaveBeenCalledWith(["/u/newdev"]);
  });

  it("adds a new account to the saved boards after the response", async () => {
    mocks.existing = null;
    await githubSignIn();

    // Nothing slow runs before sign-in finishes.
    expect(mocks.addPlayerToBoards).not.toHaveBeenCalled();
    expect(mocks.afterCallbacks).toHaveLength(1);

    await mocks.afterCallbacks[0]();

    expect(mocks.addPlayerToBoards).toHaveBeenCalledWith({
      id: "user-1",
      github_login: "NewDev",
      is_sponsor: false,
    });
    // Their profile may have been cached before they had a rank.
    expect(mocks.invalidatePublicProfile).toHaveBeenCalledWith("NewDev");
  });

  it("still signs in when adding to the boards fails", async () => {
    mocks.existing = null;
    mocks.addPlayerToBoards.mockRejectedValue(new Error("redis down"));
    expect(await githubSignIn()).toBe(true);
    await expect(mocks.afterCallbacks[0]()).resolves.toBeUndefined();
    expect(mocks.invalidatePublicProfile).not.toHaveBeenCalled();
  });

  it("leaves a returning account's visibility alone", async () => {
    mocks.existing = { id: "user-1" };
    expect(await githubSignIn()).toBe(true);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.clearLeaderboardCache).not.toHaveBeenCalled();
    expect(mocks.afterCallbacks).toHaveLength(0);
  });
});

describe("GitHub achievements at sign-in", () => {
  const signInWithToken = () =>
    signIn({
      account: { provider: "github", access_token: "token" },
      profile: { id: 4242, login: "NewDev" },
      user: {},
    });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.afterCallbacks.length = 0;
    mocks.existing = { id: "user-1" };
  });

  it("sync after the response, so nobody waits for them", async () => {
    mocks.syncAchievements.mockResolvedValue({});
    expect(await signInWithToken()).toBe(true);
    expect(mocks.syncAchievements).not.toHaveBeenCalled();

    expect(mocks.afterCallbacks).toHaveLength(1);
    await mocks.afterCallbacks[0]();
    expect(mocks.syncAchievements).toHaveBeenCalledWith(
      expect.objectContaining({ githubLogin: "NewDev", force: true })
    );
  });

  it("don't break anything when they fail", async () => {
    mocks.syncAchievements.mockRejectedValue(new Error("GitHub down"));
    await signInWithToken();
    await expect(mocks.afterCallbacks[0]()).resolves.toBeUndefined();
  });
});
