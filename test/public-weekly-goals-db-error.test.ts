import { beforeEach, describe, expect, it, vi } from "vitest";

const getUserByUsername = vi.fn();
const goalsRead = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));
// Like Next's: a resolved value is kept per key, a rejection is not.
const cache = new Map<string, unknown>();
vi.mock("next/cache", () => ({
  unstable_cache:
    (fn: () => Promise<unknown>, keyParts: string[]) => async () => {
      const key = keyParts.join("|");
      if (cache.has(key)) return cache.get(key);
      const value = await fn();
      cache.set(key, value);
      return value;
    },
}));
vi.mock("@/lib/guest-profile", () => ({
  getRegistration: vi.fn(),
  getGuestProfile: vi.fn(),
}));
vi.mock("@/lib/github-app", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/github-app")>()),
  resolveServerGitHubToken: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/github-achievements", () => ({
  syncGitHubAchievementsForUser: vi
    .fn()
    .mockResolvedValue({ achievements: [], syncedAt: null, error: null }),
}));
vi.mock("@/lib/supabase", () => {
  const query = (table: string) => {
    const builder = {
      select: () => builder,
      eq: () => builder,
      order: () => builder,
      limit: () => Promise.resolve({ data: [], error: null }),
      single: () =>
        Promise.resolve({ data: { public_widgets: null }, error: null }),
      // The goals read is awaited straight after its filters.
      then: (
        resolve: (value: unknown) => unknown,
        reject: (error: unknown) => unknown
      ) =>
        (table === "goals"
          ? goalsRead()
          : Promise.resolve({ data: [], error: null })
        ).then(resolve, reject),
    };
    return builder;
  };
  return {
    getUserByUsername: (...args: unknown[]) => getUserByUsername(...args),
    supabaseAdmin: { from: query },
  };
});

import { getPublicProfileForPage } from "@/lib/public-profile-cache";

const weeklyGoals = {
  data: [
    { current: 5, target: 5 },
    { current: 1, target: 4 },
  ],
  error: null,
};
const readError = {
  data: null,
  error: { message: "canceling statement due to statement timeout" },
};

describe("public profile when the weekly goals read fails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    goalsRead.mockReset();
    cache.clear();
    // The member chose to show their weekly goal progress.
    getUserByUsername.mockResolvedValue({
      id: "dev-id",
      github_login: "dev",
      show_weekly_goals: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        Response.json(
          String(input).includes("/repos?") ? [] : { total_count: 0, items: [] }
        )
      )
    );
  });

  it("shows the weekly goal progress the member opted into", async () => {
    goalsRead.mockResolvedValue(weeklyGoals);

    const profile = await getPublicProfileForPage("dev");

    expect(profile?.weeklyGoalProgress).toEqual({
      completed: 1,
      total: 2,
      percentage: 50,
    });
  });

  it("fails instead of hiding the card the member chose to show", async () => {
    goalsRead.mockResolvedValue(readError);

    await expect(getPublicProfileForPage("dev")).rejects.toThrow();
  });

  it("doesn't cache the failure, so the next view shows the card", async () => {
    goalsRead.mockResolvedValueOnce(readError);
    await getPublicProfileForPage("dev").catch(() => null);

    goalsRead.mockResolvedValueOnce(weeklyGoals);
    const profile = await getPublicProfileForPage("dev");

    expect(goalsRead).toHaveBeenCalledTimes(2);
    expect(profile?.weeklyGoalProgress).toEqual({
      completed: 1,
      total: 2,
      percentage: 50,
    });
  });

  it("still hides the card for a member with no weekly goals", async () => {
    goalsRead.mockResolvedValue({ data: [], error: null });

    const profile = await getPublicProfileForPage("dev");

    expect(profile?.weeklyGoalProgress).toBeNull();
  });
});
