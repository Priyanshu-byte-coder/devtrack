import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: (callback: () => unknown) => callback,
}));
vi.mock("@/lib/github-app", () => ({
  resolveServerGitHubToken: vi.fn(),
}));
vi.mock("@/lib/supabase-admin", () => ({
  isSupabaseAdminAvailable: false,
  supabaseAdmin: {},
}));

import { getGuestProfile } from "../src/lib/guest-profile";

describe("demo guest profile repositories", () => {
  beforeEach(() => {
    vi.stubEnv("PLAYWRIGHT_TEST", "true");
    vi.stubEnv("DEVTRACK_DEMO", "true");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(["octocat", "another-demo-player"])(
    "does not attribute playwright-guest repositories to %s",
    async (login) => {
      const profile = await getGuestProfile(login);

      expect(profile?.login).toBe(login);
      expect(profile?.topRepos).toEqual([]);
    }
  );

  it("keeps the named playwright-guest fixture repositories", async () => {
    const profile = await getGuestProfile("playwright-guest");

    expect(profile?.topRepos).toHaveLength(2);
    expect(
      profile?.topRepos.every((repo) => repo.url.includes("playwright-guest"))
    ).toBe(true);
  });

  it("does not synthesize profiles outside demo mode", async () => {
    vi.stubEnv("DEVTRACK_DEMO", "false");

    await expect(getGuestProfile("another-demo-player")).resolves.toBeNull();
  });
});
