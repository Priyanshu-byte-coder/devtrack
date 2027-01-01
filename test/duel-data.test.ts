import { beforeEach, describe, expect, it, vi } from "vitest";

const getRegistration = vi.fn();
const getGuestProfile = vi.fn();
const getRankBadgeRow = vi.fn();
const getSavedPlayerStats = vi.fn();
const getLeaderboardData = vi.fn();
const fetchPublicStreak = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => unknown) => fn,
}));
vi.mock("@/lib/guest-profile", () => ({
  getRegistration: (...args: unknown[]) => getRegistration(...args),
  getGuestProfile: (...args: unknown[]) => getGuestProfile(...args),
}));
vi.mock("@/lib/public-profile-data", () => ({
  fetchPublicStreak: (...args: unknown[]) => fetchPublicStreak(...args),
}));
vi.mock("@/lib/gamification/queries", () => ({
  getRankBadgeRow: (...args: unknown[]) => getRankBadgeRow(...args),
}));
vi.mock("@/lib/leaderboard", () => ({
  getSavedPlayerStats: (...args: unknown[]) => getSavedPlayerStats(...args),
  getLeaderboardData: (...args: unknown[]) => getLeaderboardData(...args),
}));
// The member shows every widget, so no round is hidden.
vi.mock("@/lib/supabase-admin", () => {
  const query = {
    select: () => query,
    ilike: () => query,
    limit: async () => ({
      data: [{ public_widgets: ["streak", "contributions", "prs"] }],
    }),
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
  // What a public lookup sees: private-repo work is missing.
  lifetime: { commits: 1600, prs: 200, reviews: 334 },
  topLanguages: [],
};

const rankRow = {
  rank: 2,
  total: 218,
  tier: "legend",
  scoreV2: 967,
  previousRank: 2,
  hasPrevious: true,
  level: 58,
  xp: 100,
  streak: 4,
  commits: 2548,
  prs: 326,
};

describe("getDuelFighter lifetime totals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getGuestProfile.mockResolvedValue(guest);
    fetchPublicStreak.mockResolvedValue({ ...guest.streak, complete: true });
  });

  it("uses the leaderboard's totals for ranked members", async () => {
    getRegistration.mockResolvedValue({ isPublic: true });
    getRankBadgeRow.mockResolvedValue(rankRow);
    getSavedPlayerStats.mockResolvedValue({
      streak: 4,
      commits: 2548,
      prs: 326,
      activeDays: 220,
      reviews: 330,
      repos: 72,
    });

    const fighter = await getDuelFighter("dev");

    expect(getSavedPlayerStats).toHaveBeenCalledWith("dev", "all");
    expect(fighter?.stats.commits).toBe(2548);
    expect(fighter?.stats.prs).toBe(326);
    // The public count is fresher here, so it wins.
    expect(fighter?.stats.reviews).toBe(334);
  });

  it("keeps public totals when the leaderboard has nothing saved", async () => {
    getRegistration.mockResolvedValue({ isPublic: true });
    getRankBadgeRow.mockResolvedValue(rankRow);
    getSavedPlayerStats.mockResolvedValue(null);

    const fighter = await getDuelFighter("dev");

    expect(fighter?.stats.commits).toBe(1600);
    expect(fighter?.stats.prs).toBe(200);
  });

  it("uses public data for people who aren't on DevTrack", async () => {
    getRegistration.mockResolvedValue(null);
    getLeaderboardData.mockResolvedValue({ leaders: {} });

    const fighter = await getDuelFighter("dev");

    expect(getSavedPlayerStats).not.toHaveBeenCalled();
    expect(fighter?.stats.commits).toBe(1600);
  });

  it("shows a guest's score and tier but locks the rank until they sign up", async () => {
    getRegistration.mockResolvedValue(null);
    getLeaderboardData.mockResolvedValue({ leaders: {} });

    const fighter = await getDuelFighter("dev");

    expect(fighter?.member).toBe(false);
    expect(fighter?.rank).toBeNull();
    expect(fighter?.stats.score).toEqual(expect.any(Number));
    expect(fighter?.tier).not.toBeNull();
  });

  it("keeps the board rank for ranked members", async () => {
    getRegistration.mockResolvedValue({ isPublic: true });
    getRankBadgeRow.mockResolvedValue(rankRow);
    getSavedPlayerStats.mockResolvedValue(null);

    const fighter = await getDuelFighter("dev");

    expect(fighter?.rank).toBe(2);
    expect(fighter?.rankEstimated).toBe(false);
  });

  it("ranks a member who joined after the last snapshot by the live board", async () => {
    getRegistration.mockResolvedValue({ isPublic: true });
    getRankBadgeRow.mockResolvedValue(null);
    getSavedPlayerStats.mockResolvedValue(null);
    getLeaderboardData.mockResolvedValue({
      leaders: {
        streak: [{ id: "a", username: "Dev", scoreV2: 700, tier: "platinum" }],
      },
    });

    const fighter = await getDuelFighter("dev");

    expect(fighter?.rank).toBe(1);
    expect(fighter?.stats.score).toBe(700);
  });

  it("shows the streak their profile shows", async () => {
    getRegistration.mockResolvedValue({ isPublic: true });
    getRankBadgeRow.mockResolvedValue(rankRow);
    getSavedPlayerStats.mockResolvedValue(null);
    fetchPublicStreak.mockResolvedValue({
      current: 45,
      longest: 45,
      complete: true,
    });

    const fighter = await getDuelFighter("dev");

    expect(fighter?.stats.streak).toBe(45);
    expect(fighter?.stats.longestStreak).toBe(45);
  });
});
