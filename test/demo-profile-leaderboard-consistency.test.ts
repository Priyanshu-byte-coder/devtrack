import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
  revalidateTag: vi.fn(),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
  };
});

import { getLeaderboardData } from "@/lib/leaderboard";
import { getProfileForPage } from "@/lib/public-profile-cache";
import {
  getProgressForLogin,
  getProgressForUser,
  getRankBadgeRow,
  getScoreHistoryForLogin,
} from "@/lib/gamification/queries";
import { getRankRow } from "@/lib/gamification/live-rank";
import { getDuelFighter } from "@/lib/duel-data";

describe("Demo & Playwright fixture consistency across leaderboard, profile, and share card", () => {
  beforeEach(() => {
    vi.stubEnv("PLAYWRIGHT_TEST", "true");
    vi.stubEnv("DEVTRACK_DEMO", "true");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps rank, tier, score, and level identical across leaderboard, profile, and share card for every fixture member", async () => {
    const board = await getLeaderboardData(false, { period: "all" });
    expect(board).not.toBeNull();

    const entries = board!.leaders.streak;
    expect(entries).toHaveLength(5);

    for (const entry of entries) {
      const [
        profile,
        rankRow,
        badgeRow,
        progress,
        progressById,
        history,
        duel,
      ] = await Promise.all([
        getProfileForPage(entry.username),
        getRankRow(entry.username, "all"),
        getRankBadgeRow(entry.username, "all"),
        getProgressForLogin(entry.username),
        getProgressForUser(entry.id),
        getScoreHistoryForLogin(entry.username, "all"),
        getDuelFighter(entry.username),
      ]);

      expect(profile?.kind).toBe("member");
      if (profile?.kind === "member") {
        expect(profile.profile.username).toBe(entry.username);
      }

      expect(badgeRow).not.toBeNull();
      expect(rankRow).toEqual(badgeRow);
      expect(rankRow).toMatchObject({
        rank: entry.rank,
        total: entries.length,
        tier: entry.tier,
        scoreV2: entry.scoreV2,
        streak: entry.streak,
        commits: entry.commits,
        prs: entry.prs,
      });

      expect(progress).not.toBeNull();
      expect(progressById).toEqual(progress);
      expect(progress).toMatchObject({
        tier: entry.tier,
        level: rankRow?.level,
        xp: rankRow?.xp,
      });

      expect(history).not.toBeNull();
      expect(history!.at(-1)).toMatchObject({
        rank: entry.rank,
        score: entry.scoreV2,
        tier: entry.tier,
      });

      expect(duel).toMatchObject({
        login: entry.username,
        member: true,
        rank: entry.rank,
        rankEstimated: false,
        tier: entry.tier,
        level: progress?.level,
        stats: {
          score: entry.scoreV2,
        },
      });
    }
  });

  it("matches leaderboard, profile, and share card values for a-very-long-github-username-here", async () => {
    const login = "a-very-long-github-username-here";
    const [profile, rankRow, progress] = await Promise.all([
      getProfileForPage(login),
      getRankRow(login, "all"),
      getProgressForLogin(login),
    ]);

    expect(profile?.kind).toBe("member");
    expect(rankRow).toEqual({
      rank: 3,
      total: 5,
      tier: "platinum",
      scoreV2: 710,
      previousRank: 2,
      hasPrevious: true,
      level: 20,
      xp: 8660,
      streak: 27,
      commits: 845,
      prs: 61,
    });
    expect(progress).toMatchObject({
      tier: "platinum",
      level: 20,
      xp: 8660,
    });
  });

  it("keeps non-member demo usernames and playwright-guest as unranked guests", async () => {
    for (const guestLogin of ["playwright-guest", "unregistered-demo-user"]) {
      const [profile, rankRow, progress] = await Promise.all([
        getProfileForPage(guestLogin),
        getRankRow(guestLogin, "all"),
        getProgressForLogin(guestLogin),
      ]);

      expect(profile?.kind).toBe("guest");
      expect(rankRow).toBeNull();
      expect(progress).toBeNull();
    }
  });
});
