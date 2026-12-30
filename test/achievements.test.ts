import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENT_TRACKS,
  evaluateCoreTracks,
  evaluateHallOfFame,
  evaluateTrack,
  maxMedals,
  medalCount,
  type HallOfFameStats,
} from "@/lib/gamification/achievements";
import { pixelTextWidth } from "@/lib/gamification/pixel-font";

const track = (id: string) => {
  const found = ACHIEVEMENT_TRACKS.find((t) => t.id === id);
  if (!found) throw new Error(id);
  return found;
};

const zero: HallOfFameStats = {
  commits: 0,
  prs: 0,
  reviews: 0,
  bestStreak: 0,
  openSourcePrs: 0,
  bestRank: null,
};

describe("achievement catalog", () => {
  it("has six strictly ordered steps per track", () => {
    for (const t of ACHIEVEMENT_TRACKS) {
      expect(t.thresholds).toHaveLength(6);
      for (let i = 1; i < 6; i++) {
        if (t.better === "max") {
          expect(t.thresholds[i]).toBeGreaterThan(t.thresholds[i - 1]);
        } else {
          expect(t.thresholds[i]).toBeLessThan(t.thresholds[i - 1]);
        }
      }
    }
  });

  it("keeps plaque labels narrow enough for the trophy card", () => {
    for (const t of ACHIEVEMENT_TRACKS) {
      expect(pixelTextWidth(t.short, 2)).toBeLessThanOrEqual(124 - 6);
      expect(t.short).toMatch(/^[A-Z0-9 ]+$/);
    }
  });
});

describe("track names", () => {
  it("say what the numbers cover", () => {
    expect(track("reviews").title).toBe("Code reviews, all time");
    expect(track("rank").title).toBe("Best rank on the season board");
  });
});

describe("evaluateTrack", () => {
  const commits = track("commits");

  it("unlocks a tier exactly at its threshold", () => {
    expect(evaluateTrack(commits, 99).tier).toBeNull();
    const atBronze = evaluateTrack(commits, 100);
    expect(atBronze.tier).toBe("bronze");
    expect(atBronze.unlocked).toBe(1);
    expect(atBronze.next).toEqual({ tier: "silver", target: 500 });
    expect(atBronze.progress).toBe(0);
  });

  it("measures progress from the last step to the next", () => {
    // Silver at 500, gold at 1000: 750 is half way.
    const r = evaluateTrack(commits, 750);
    expect(r.tier).toBe("silver");
    expect(r.progress).toBeCloseTo(0.5);
  });

  it("measures progress from zero before bronze", () => {
    expect(evaluateTrack(commits, 25).progress).toBeCloseTo(0.25);
  });

  it("stops at legend", () => {
    const r = evaluateTrack(commits, 1_000_000);
    expect(r.tier).toBe("legend");
    expect(r.unlocked).toBe(6);
    expect(r.next).toBeNull();
    expect(r.progress).toBe(1);
  });

  it("treats rank as smaller-is-better", () => {
    const rank = track("rank");
    expect(evaluateTrack(rank, 101).tier).toBeNull();
    expect(evaluateTrack(rank, 100).tier).toBe("bronze");
    expect(evaluateTrack(rank, 12).tier).toBe("gold");
    expect(evaluateTrack(rank, 3).tier).toBe("diamond");
    const first = evaluateTrack(rank, 1);
    expect(first.tier).toBe("legend");
    expect(first.next).toBeNull();
  });

  it("gives rank progress towards the next cut-off", () => {
    // Gold is top 25, platinum top 10: rank 17.5 would be half way.
    const r = evaluateTrack(track("rank"), 16);
    expect(r.tier).toBe("gold");
    expect(r.next).toEqual({ tier: "platinum", target: 10 });
    expect(r.progress).toBeCloseTo(0.6);
  });

  it("locks everything for a missing or nonsense value", () => {
    for (const value of [null, Number.NaN, -5]) {
      const r = evaluateTrack(commits, value);
      expect(r.tier).toBeNull();
      expect(r.progress).toBe(0);
    }
    expect(evaluateTrack(track("rank"), 0).tier).toBeNull();
    expect(evaluateTrack(track("rank"), null).next).toEqual({
      tier: "bronze",
      target: 100,
    });
  });
});

describe("evaluateHallOfFame", () => {
  it("maps each stat to its own track", () => {
    const results = evaluateHallOfFame({
      commits: 1284,
      prs: 61,
      reviews: 4,
      bestStreak: 21,
      openSourcePrs: 3,
      bestRank: 12,
    });
    expect(
      Object.fromEntries(results.map((r) => [r.track.id, r.tier]))
    ).toEqual({
      commits: "gold",
      prs: "gold",
      reviews: "bronze",
      streak: "silver",
      opensource: "silver",
      rank: "gold",
    });
    expect(medalCount(results)).toBe(3 + 3 + 1 + 2 + 2 + 3);
  });

  it("starts a new member at zero of the maximum", () => {
    const results = evaluateHallOfFame(zero);
    expect(medalCount(results)).toBe(0);
    expect(maxMedals(results)).toBe(36);
  });

  it("leaves out the tracks a member hides, and their medals", () => {
    const { commits: _c, bestStreak: _s, ...shown } = zero;
    const results = evaluateHallOfFame(shown);
    expect(results.map((r) => r.track.id)).toEqual([
      "prs",
      "reviews",
      "opensource",
      "rank",
    ]);
    expect(maxMedals(results)).toBe(24);
  });

  it("keeps the README cards to six tracks", () => {
    const results = evaluateCoreTracks(zero);
    expect(results.every((r) => r.track.core)).toBe(true);
    expect(results).toHaveLength(6);
  });
});
