import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  getYearRange,
  calculateLongestStreak,
  getMostProductiveMonth,
  getMostContributedRepo,
  getPeakCodingHour,
  getCommitLocalHour,
  calculatePersonality,
  getMonthlyContributions,
  getWeekdayContributions,
  getHourCounts,
  getDailyLevels,
} from "@/lib/wrapped";
import { calculateStreak } from "@/lib/streak";

vi.mock("@/lib/streak", () => ({
  calculateStreak: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("wrapped", () => {
  describe("getYearRange", () => {
    it("returns full year range for a year in the past", () => {
      const now = new Date("2025-06-15T12:00:00Z");
      const result = getYearRange(2024, now);
      expect(result.startDate).toBe("2024-01-01");
      expect(result.endDate).toBe("2024-12-31");
      expect(result.partial).toBe(false);
    });

    it("returns partial range for current year", () => {
      const now = new Date("2025-06-15T12:00:00Z");
      const result = getYearRange(2025, now);
      expect(result.startDate).toBe("2025-01-01");
      expect(result.endDate).toBe("2025-06-15");
      expect(result.partial).toBe(true);
    });

    it("returns non-partial for future year when now is past year end", () => {
      const now = new Date("2026-01-15T12:00:00Z");
      const result = getYearRange(2025, now);
      expect(result.endDate).toBe("2025-12-31");
      expect(result.partial).toBe(false);
    });

    it("handles leap year boundaries", () => {
      const now = new Date("2026-01-15T12:00:00Z");
      const result = getYearRange(2024, now);
      expect(result.startDate).toBe("2024-01-01");
      expect(result.endDate).toBe("2024-12-31");
    });

    it("returns start and end as Date objects", () => {
      const now = new Date("2025-06-15T12:00:00Z");
      const result = getYearRange(2024, now);
      expect(result.start).toBeInstanceOf(Date);
      expect(result.end).toBeInstanceOf(Date);
    });
  });

  describe("calculateLongestStreak", () => {
    it("returns 0 for empty contributions map", () => {
      vi.mocked(calculateStreak).mockReturnValue({
        currentStreak: 0,
        longestStreak: 0,
      });
      expect(calculateLongestStreak({})).toBe(0);
    });

    it("returns streak from calculateStreak for single active day", () => {
      vi.mocked(calculateStreak).mockReturnValue({
        currentStreak: 1,
        longestStreak: 1,
      });
      expect(calculateLongestStreak({ "2024-01-15": 5 })).toBe(1);
    });

    it("returns longest streak for multiple days", () => {
      vi.mocked(calculateStreak).mockReturnValue({
        currentStreak: 10,
        longestStreak: 30,
      });
      expect(calculateLongestStreak({ "2024-01-15": 3, "2024-02-10": 5 })).toBe(
        30
      );
    });

    it("filters out dates with zero contributions", () => {
      vi.mocked(calculateStreak).mockReturnValue({
        currentStreak: 1,
        longestStreak: 1,
      });
      calculateLongestStreak({ "2024-01-15": 0, "2024-01-16": 5 });
      const calledDates = vi.mocked(calculateStreak).mock.calls[0][0];
      expect(
        calledDates.map((d: Date) => d.toISOString().slice(0, 10))
      ).not.toContain("2024-01-15");
    });
  });

  describe("getMostProductiveMonth", () => {
    it("returns correct month for uniform contributions", () => {
      const contributions: Record<string, number> = {};
      for (let m = 0; m < 12; m++) {
        const month = String(m + 1).padStart(2, "0");
        contributions[`2024-${month}-15`] = 10;
      }
      // All equal — first month (January) wins
      const result = getMostProductiveMonth(contributions);
      expect(result.name).toBe("January");
      expect(result.commits).toBe(10);
    });

    it("returns the month with highest commits", () => {
      const contributions: Record<string, number> = {
        "2024-01-10": 1,
        "2024-02-10": 2,
        "2024-03-10": 50,
        "2024-04-10": 3,
      };
      const result = getMostProductiveMonth(contributions);
      expect(result.name).toBe("March");
      expect(result.commits).toBe(50);
    });

    it("ignores dates outside valid month range", () => {
      const contributions: Record<string, number> = {
        "2024-00-10": 100,
        "2024-13-10": 200,
        "2024-06-15": 5,
      };
      const result = getMostProductiveMonth(contributions);
      // Invalid months are ignored, so June wins
      expect(result.name).toBe("June");
      expect(result.commits).toBe(5);
    });

    it("handles empty contributions map", () => {
      const result = getMostProductiveMonth({});
      expect(result.name).toBe("January");
      expect(result.commits).toBe(0);
    });
  });

  describe("getMostContributedRepo", () => {
    it("returns No repository data for empty commits array", () => {
      const result = getMostContributedRepo([]);
      expect(result.name).toBe("No repository data");
      expect(result.commits).toBe(0);
    });

    it("returns correct repo for single repo", () => {
      const result = getMostContributedRepo([
        { date: "2024-01-01", repo: "my-repo" },
        { date: "2024-01-02", repo: "my-repo" },
      ]);
      expect(result.name).toBe("my-repo");
      expect(result.commits).toBe(2);
    });

    it("returns repo with highest commit count", () => {
      const result = getMostContributedRepo([
        { date: "2024-01-01", repo: "repo-a" },
        { date: "2024-01-02", repo: "repo-b" },
        { date: "2024-01-03", repo: "repo-b" },
        { date: "2024-01-04", repo: "repo-a" },
        { date: "2024-01-05", repo: "repo-b" },
      ]);
      expect(result.name).toBe("repo-b");
      expect(result.commits).toBe(3);
    });
  });

  describe("getPeakCodingHour", () => {
    it("returns Not enough data yet for empty hours array", () => {
      const result = getPeakCodingHour([]);
      expect(result.hour).toBeNull();
      expect(result.label).toBe("Not enough data yet");
      expect(result.commits).toBe(0);
    });

    it("returns correct hour for single hour", () => {
      const result = getPeakCodingHour([14]);
      expect(result.hour).toBe(14);
      expect(result.label).toBe("2pm");
      expect(result.commits).toBe(1);
    });

    it("ignores invalid hours (out of range)", () => {
      const result = getPeakCodingHour([25, -1, 14]);
      expect(result.hour).toBe(14);
    });

    it("ignores non-integer hours", () => {
      const result = getPeakCodingHour([3.5, 14]);
      expect(result.hour).toBe(14);
    });

    it("resolves ties by lower hour index", () => {
      const result = getPeakCodingHour([10, 14, 10, 14]);
      // Both 10 and 14 have 2 commits — lower index (10) wins
      expect(result.hour).toBe(10);
    });

    it("formats 12am correctly", () => {
      const result = getPeakCodingHour([0]);
      expect(result.label).toBe("12am");
    });

    it("formats 12pm correctly", () => {
      const result = getPeakCodingHour([12]);
      expect(result.label).toBe("12pm");
    });

    it("formats hours correctly", () => {
      expect(getPeakCodingHour([1]).label).toBe("1am");
      expect(getPeakCodingHour([11]).label).toBe("11am");
      expect(getPeakCodingHour([13]).label).toBe("1pm");
      expect(getPeakCodingHour([23]).label).toBe("11pm");
    });
  });

  describe("getCommitLocalHour", () => {
    it("reads the hour on the author's clock, not the server's", () => {
      expect(getCommitLocalHour("2024-12-31T14:31:54.000-08:00")).toBe(14);
      expect(getCommitLocalHour("2024-06-01T23:10:00.000+05:30")).toBe(23);
      expect(getCommitLocalHour("2024-06-01T00:05:00+09:00")).toBe(0);
    });

    it("reads UTC timestamps as written", () => {
      expect(getCommitLocalHour("2024-11-02T17:21:25.000Z")).toBe(17);
    });

    it("counts the same wall-clock hour in different timezones together", () => {
      const hours = [
        "2024-03-04T14:00:00-08:00",
        "2024-03-05T14:15:00+05:30",
        "2024-03-06T14:45:00+09:00",
      ].map(getCommitLocalHour) as number[];
      expect(getPeakCodingHour(hours)).toEqual({
        hour: 14,
        label: "2pm",
        commits: 3,
      });
    });

    it("returns null when there is no valid time of day", () => {
      expect(getCommitLocalHour("")).toBeNull();
      expect(getCommitLocalHour("2024-03-04")).toBeNull();
      expect(getCommitLocalHour("not a date")).toBeNull();
      expect(getCommitLocalHour("2024-03-04T24:00:00Z")).toBeNull();
    });
  });

  describe("calculatePersonality", () => {
    it("returns Weekend Warrior when >40% of contributions are on weekends", () => {
      const contributions: Record<string, number> = {};
      // Set up enough weekend days with high counts
      for (let i = 0; i < 10; i++) {
        // 10 Saturdays
        contributions[`2024-06-${String(1 + i * 7).padStart(2, "0")}`] = 10;
        // 10 Sundays
        contributions[`2024-06-${String(2 + i * 7).padStart(2, "0")}`] = 10;
      }
      // Add 5 weekday days with 1 commit each
      contributions["2024-06-03"] = 1;
      contributions["2024-06-04"] = 1;
      contributions["2024-06-05"] = 1;
      contributions["2024-06-06"] = 1;
      contributions["2024-06-07"] = 1;

      const peakHour = { hour: 10 };
      const result = calculatePersonality(
        contributions,
        210,
        10,
        peakHour,
        5,
        25
      );
      expect(result.id).toBe("weekend_warrior");
      expect(result.name).toBe("Weekend Warrior");
      expect(result.icon).toBeTruthy();
      expect(result.description).toBeTruthy();
      expect(result.reason).toContain("%");
    });

    it("never reports a weekend share above 100% (calendar vs commits mismatch)", () => {
      // contributionsByDate is the contribution calendar (all activity), which
      // can exceed the commit count. The weekend share must stay within 0-100%.
      const contributions: Record<string, number> = {
        "2024-06-01": 30, // Saturday
        "2024-06-02": 30, // Sunday
        "2024-06-03": 10, // Monday
      };
      // totalCommits (commits only) is far below the calendar total of 70.
      const result = calculatePersonality(
        contributions,
        20,
        5,
        { hour: 10 },
        5,
        3
      );
      expect(result.id).toBe("weekend_warrior");
      const percent = Number(result.reason.match(/(\d+)%/)?.[1]);
      expect(percent).toBeLessThanOrEqual(100);
      expect(percent).toBe(86); // 60 of 70 contributions
      expect(result.reason).toContain("contributions");
    });

    it("does not label Weekend Warrior when weekends are a minority of total activity", () => {
      // 30 of 100 weekend contributions (30%) is below the 40% bar, even though
      // it would clear 40% of a smaller commit-only denominator (the old bug).
      const contributions: Record<string, number> = {
        "2024-06-01": 15, // Saturday
        "2024-06-02": 15, // Sunday
        "2024-06-04": 35, // Tuesday
        "2024-06-05": 35, // Wednesday
      };
      const result = calculatePersonality(
        contributions,
        50,
        5,
        { hour: 10 },
        5,
        4
      );
      expect(result.id).not.toBe("weekend_warrior");
    });

    it("returns Night Architect when peak hour is >=22 or <=4", () => {
      const result = getPeakCodingHour([23]);
      const personality = calculatePersonality(
        {},
        100,
        10,
        { hour: 23 },
        5,
        10
      );
      expect(personality.id).toBe("night_architect");
      expect(personality.name).toBe("Night Architect");
    });

    it("returns Night Architect for hour <=4", () => {
      const personality = calculatePersonality({}, 100, 10, { hour: 3 }, 5, 10);
      expect(personality.id).toBe("night_architect");
    });

    it("returns Sprint Builder when commits per active day > 8", () => {
      const personality = calculatePersonality(
        { "2024-01-01": 10, "2024-01-02": 10 },
        20,
        10,
        { hour: 10 },
        2,
        2
      );
      expect(personality.id).toBe("sprint_builder");
    });

    it("returns Silent Architect when >500 commits and <5 PRs", () => {
      // Use enough days so commitsPerActiveDay <= 8 (Sprint Builder threshold)
      const personality = calculatePersonality(
        { "2024-01-01": 1 },
        600,
        3,
        { hour: 10 },
        10,
        100
      );
      expect(personality.id).toBe("silent_architect");
    });

    it("isn't Silent Architect when many PRs were opened, even if few merged", () => {
      // 40 PRs opened, whatever share of them merged: they don't rarely open PRs.
      const personality = calculatePersonality(
        { "2024-01-01": 1 },
        600,
        40,
        { hour: 10 },
        10,
        100
      );
      expect(personality.id).not.toBe("silent_architect");
    });

    it("returns Consistency Monk as fallback", () => {
      const personality = calculatePersonality(
        { "2024-01-01": 1 },
        50,
        10,
        { hour: 10 },
        10,
        30
      );
      expect(personality.id).toBe("consistency_monk");
    });

    it("Consistency Monk reason includes streak when >21 days", () => {
      const personality = calculatePersonality(
        { "2024-01-01": 1 },
        50,
        10,
        { hour: 10 },
        30,
        30
      );
      expect(personality.reason).toContain("30-day");
    });

    it("returned object has all required fields", () => {
      const result = calculatePersonality({}, 10, 5, { hour: null }, 5, 10);
      expect(typeof result.id).toBe("string");
      expect(typeof result.name).toBe("string");
      expect(typeof result.icon).toBe("string");
      expect(typeof result.description).toBe("string");
      expect(typeof result.reason).toBe("string");
    });
  });
});

describe("story series", () => {
  const byDate = {
    "2024-01-01": 3, // Monday
    "2024-01-07": 2, // Sunday
    "2024-02-29": 5, // Thursday
    "2024-12-31": 1, // Tuesday
    "2024-06-15": 0, // Saturday, no work
  };

  it("totals contributions per month, January first", () => {
    const months = getMonthlyContributions(byDate);
    expect(months).toHaveLength(12);
    expect(months[0]).toBe(5);
    expect(months[1]).toBe(5);
    expect(months[5]).toBe(0);
    expect(months[11]).toBe(1);
  });

  it("totals contributions per weekday in UTC, Sunday first", () => {
    expect(getWeekdayContributions(byDate)).toEqual([2, 3, 1, 0, 5, 0, 0]);
  });

  it("counts commit hours and ignores out-of-range values", () => {
    const counts = getHourCounts([0, 23, 23, 14, -1, 24, 3.5]);
    expect(counts).toHaveLength(24);
    expect(counts[0]).toBe(1);
    expect(counts[23]).toBe(2);
    expect(counts[14]).toBe(1);
    expect(counts.reduce((sum, value) => sum + value, 0)).toBe(4);
  });

  it("encodes one level per day from start to end, scaled to the busiest day", () => {
    const levels = getDailyLevels(
      { "2024-01-01": 8, "2024-01-02": 1, "2024-01-04": 4, "2024-01-05": 7 },
      "2024-01-01",
      "2024-01-05"
    );
    expect(levels).toBe("41024");
  });

  it("covers a leap year and returns nothing for a bad range", () => {
    expect(getDailyLevels({}, "2024-01-01", "2024-12-31")).toHaveLength(366);
    expect(getDailyLevels({}, "2024-01-01", "2024-12-31")).toMatch(/^0+$/);
    expect(getDailyLevels({}, "2024-02-01", "2024-01-01")).toBe("");
    expect(getDailyLevels({}, "nope", "2024-01-01")).toBe("");
  });
});
