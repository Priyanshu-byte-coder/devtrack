import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEMO_PLAYERS,
  demoAvatar,
  demoBaseline,
  demoStats,
  isLeaderboardDemo,
} from "@/lib/leaderboard-demo";
import { parsePlaceFilter } from "@/lib/leaderboard-places";
import { parseLeaderboardLanguage } from "@/lib/leaderboard-languages";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("leaderboard demo players", () => {
  it("is on only in a fixture run with the demo flag", () => {
    vi.stubEnv("PLAYWRIGHT_TEST", "true");
    expect(isLeaderboardDemo()).toBe(false);
    vi.stubEnv("LEADERBOARD_DEMO", "true");
    expect(isLeaderboardDemo()).toBe(true);
    vi.stubEnv("PLAYWRIGHT_TEST", "false");
    expect(isLeaderboardDemo()).toBe(false);
  });

  it("uses usernames GitHub can't have, each once", () => {
    const logins = DEMO_PLAYERS.map((p) => p.login);
    expect(new Set(logins).size).toBe(logins.length);
    for (const login of logins) {
      expect(login).toMatch(/_/);
      expect(login).toBe(login.toLowerCase());
    }
  });

  it("gives every player a valid place and languages", () => {
    for (const player of DEMO_PLAYERS) {
      const filter = parsePlaceFilter({
        country: player.country,
        region: player.region,
        city: player.city,
        college: player.college,
      });
      expect(filter, player.login).not.toBeNull();
      expect(filter?.region).toBe(player.region);
      expect(filter?.city).toBe(player.city);
      for (const language of player.languages) {
        expect(parseLeaderboardLanguage(language)).toBe(language);
      }
    }
  });

  it("puts most players in Gujarat, and the most in Ahmedabad", () => {
    const gujarat = DEMO_PLAYERS.filter((p) => p.region === "Gujarat");
    expect(gujarat.length).toBeGreaterThan(DEMO_PLAYERS.length / 2);
    expect(gujarat.filter((p) => p.city === "Ahmedabad").length).toBe(20);
  });

  it("makes the same stats every time, smaller for shorter periods", () => {
    const player = DEMO_PLAYERS[0];
    expect(demoStats(player, "all")).toEqual(demoStats(player, "all"));
    expect(demoStats(player, "month").commits).toBeLessThan(
      demoStats(player, "all").commits
    );
    expect(demoStats(player, "week").commits).toBeLessThan(
      demoStats(player, "month").commits
    );
  });

  it("draws avatars locally and keeps baseline ranks positive", () => {
    expect(demoAvatar("aarav_patel")).toMatch(/^data:image\/svg\+xml,/);
    expect(demoAvatar("aarav_patel")).toBe(demoAvatar("aarav_patel"));
    for (const player of DEMO_PLAYERS) {
      const rank = demoBaseline(1, player.login);
      if (rank !== null) expect(rank).toBeGreaterThanOrEqual(1);
    }
  });
});
