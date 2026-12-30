import { beforeEach, describe, expect, it, vi } from "vitest";

const getRegistration = vi.fn();
const getGuestProfile = vi.fn();
const getRankBadgeRow = vi.fn();
const getSavedPlayerStats = vi.fn();
const getLeaderboardData = vi.fn();
const widgetsRead = vi.fn();

vi.mock("server-only", () => ({}));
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
  getRegistration: (...args: unknown[]) => getRegistration(...args),
  getGuestProfile: (...args: unknown[]) => getGuestProfile(...args),
}));
vi.mock("@/lib/gamification/queries", () => ({
  getRankBadgeRow: (...args: unknown[]) => getRankBadgeRow(...args),
}));
vi.mock("@/lib/leaderboard", () => ({
  getSavedPlayerStats: (...args: unknown[]) => getSavedPlayerStats(...args),
  getLeaderboardData: (...args: unknown[]) => getLeaderboardData(...args),
}));
vi.mock("@/lib/supabase-admin", () => {
  const query = {
    select: () => query,
    ilike: () => query,
    limit: () => widgetsRead(),
  };
  return {
    isSupabaseAdminAvailable: true,
    supabaseAdmin: { from: () => query },
  };
});

import { getDuelFighter } from "@/lib/duel-data";

const guest = {
  login: "dev",
  name: "Dev",
  calendar: [],
  yearContributions: 900,
  activeDays: 200,
  streak: { current: 4, longest: 30 },
  lifetime: { commits: 1600, prs: 200, reviews: 334 },
  topLanguages: [{ name: "TypeScript" }],
};

// The member hid their streak and contribution widgets.
const hiddenWidgets = { data: [{ public_widgets: ["prs"] }], error: null };
const readError = {
  data: null,
  error: { message: "canceling statement due to statement timeout" },
};

describe("getDuelFighter when the public widgets read fails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cache.clear();
    getRegistration.mockResolvedValue({ isPublic: true });
    getGuestProfile.mockResolvedValue(guest);
    getRankBadgeRow.mockResolvedValue(null);
  });

  it("hides the rounds a member turned off", async () => {
    widgetsRead.mockResolvedValue(hiddenWidgets);

    const fighter = await getDuelFighter("dev");

    expect(fighter?.stats.streak).toBeNull();
    expect(fighter?.stats.contributions).toBeNull();
    expect(fighter?.stats.prs).toBe(200);
    expect(fighter?.topLanguage).toBeNull();
  });

  it("keeps the default widgets for a member who never chose any", async () => {
    widgetsRead.mockResolvedValue({
      data: [{ public_widgets: null }],
      error: null,
    });

    const fighter = await getDuelFighter("dev");

    expect(fighter?.stats.streak).toBe(4);
    expect(fighter?.stats.contributions).toBe(900);
    expect(fighter?.stats.prs).toBeNull();
  });

  it("fails instead of showing the rounds the member hid", async () => {
    widgetsRead.mockResolvedValue(readError);

    await expect(getDuelFighter("dev")).rejects.toThrow();
  });

  it("doesn't cache the failure, so the next duel respects the member's choice", async () => {
    widgetsRead.mockResolvedValueOnce(readError);
    await getDuelFighter("dev").catch(() => null);

    widgetsRead.mockResolvedValueOnce(hiddenWidgets);
    const fighter = await getDuelFighter("dev");

    expect(widgetsRead).toHaveBeenCalledTimes(2);
    expect(fighter?.stats.streak).toBeNull();
    expect(fighter?.stats.contributions).toBeNull();
  });
});
