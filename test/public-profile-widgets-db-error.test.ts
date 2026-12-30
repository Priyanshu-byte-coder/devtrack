import { beforeEach, describe, expect, it, vi } from "vitest";

const getUserByUsername = vi.fn();
const widgetsRead = vi.fn();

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
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    limit: () =>
      Promise.resolve({
        data: [{ streak_count: 100, achieved_at: "2026-10-01T00:00:00Z" }],
        error: null,
      }),
    single: () => widgetsRead(),
  };
  return {
    getUserByUsername: (...args: unknown[]) => getUserByUsername(...args),
    supabaseAdmin: { from: () => query },
  };
});

import { getPublicProfileForPage } from "@/lib/public-profile-cache";

// The member hid their streak and contribution widgets.
const hiddenWidgets = { data: { public_widgets: ["prs"] }, error: null };
const readError = {
  data: null,
  error: { message: "canceling statement due to statement timeout" },
};

describe("public profile when the public widgets read fails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cache.clear();
    getUserByUsername.mockResolvedValue({
      id: "dev-id",
      github_login: "dev",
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

  it("hides the widgets a member turned off", async () => {
    widgetsRead.mockResolvedValue(hiddenWidgets);

    const profile = await getPublicProfileForPage("dev");

    expect(profile?.publicWidgets).toEqual(["prs"]);
    expect(profile).not.toHaveProperty("streak");
    expect(profile).not.toHaveProperty("contributionMilestones");
    expect(profile).not.toHaveProperty("contributions");
    expect(profile).toHaveProperty("pullRequests");
  });

  it("fails instead of showing the widgets the member hid", async () => {
    widgetsRead.mockResolvedValue(readError);

    await expect(getPublicProfileForPage("dev")).rejects.toThrow();
  });

  it("doesn't cache the failure, so the next view respects the member's choice", async () => {
    widgetsRead.mockResolvedValueOnce(readError);
    await getPublicProfileForPage("dev").catch(() => null);

    widgetsRead.mockResolvedValueOnce(hiddenWidgets);
    const profile = await getPublicProfileForPage("dev");

    expect(widgetsRead).toHaveBeenCalledTimes(2);
    expect(profile?.publicWidgets).toEqual(["prs"]);
    expect(profile).not.toHaveProperty("streak");
    expect(profile).not.toHaveProperty("contributions");
  });
});
