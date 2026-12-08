import { describe, it, expect } from "vitest";
import {
  formatHourRange,
  formatTimeZoneLabel,
  summarizeCodingActivity,
} from "../src/lib/coding-activity-insights";

describe("coding-activity-insights", () => {
  describe("formatHourRange", () => {
    it("formats 0 as 12 AM - 1 AM", () => {
      expect(formatHourRange(0)).toBe("12 AM \u2013 1 AM");
    });

    it("formats 12 as 12 PM - 1 PM", () => {
      expect(formatHourRange(12)).toBe("12 PM \u2013 1 PM");
    });

    it("formats 23 as 11 PM - 12 AM", () => {
      expect(formatHourRange(23)).toBe("11 PM \u2013 12 AM");
    });

    it("formats 6 as 6 AM - 7 AM", () => {
      expect(formatHourRange(6)).toBe("6 AM \u2013 7 AM");
    });

    it("formats 18 as 6 PM - 7 PM", () => {
      expect(formatHourRange(18)).toBe("6 PM \u2013 7 PM");
    });
  });

  describe("formatTimeZoneLabel", () => {
    it("returns UTC offset for valid timezone", () => {
      const result = formatTimeZoneLabel("America/New_York");
      expect(result).toMatch(/UTC/);
    });

    it("returns raw timezone for invalid timezone", () => {
      const result = formatTimeZoneLabel("Invalid/Timezone");
      expect(result).toBe("Invalid/Timezone");
    });

    it("handles UTC timezone", () => {
      const result = formatTimeZoneLabel("UTC");
      expect(result).toMatch(/UTC/);
    });
  });
});

describe("summarizeCodingActivity", () => {
  it("counts a midnight commit in hour 0 instead of throwing", () => {
    const insights = summarizeCodingActivity(["2024-01-01T00:30:00Z"], "UTC");

    expect(insights.totalActivities).toBe(1);
    expect(insights.hourlyCounts[0].count).toBe(1);
    expect(insights.hourlyCounts).toHaveLength(24);
  });

  it("counts a midnight commit in hour 0 for a non-UTC timezone", () => {
    // 18:30 UTC is 00:00 IST the next day.
    const insights = summarizeCodingActivity(
      ["2024-01-01T18:30:00Z"],
      "Asia/Kolkata"
    );

    expect(insights.hourlyCounts[0].count).toBe(1);
    expect(insights.mostActiveHour.hour).toBe(0);
  });

  it("reports every bucket within 0-23 for a full day of commits", () => {
    const timestamps = Array.from({ length: 24 }, (_, h) =>
      new Date(Date.UTC(2024, 0, 1, h, 15, 0)).toISOString()
    );

    const insights = summarizeCodingActivity(timestamps, "UTC");

    expect(insights.totalActivities).toBe(24);
    expect(insights.hourlyCounts.map((bucket) => bucket.count)).toEqual(
      Array(24).fill(1)
    );
  });
});

describe("summarizeCodingActivity metrics", () => {
  const NOW = new Date("2026-12-05T12:00:00Z");

  function timestampsForDays(dayOffsets: number[], hour = 10): string[] {
    return dayOffsets.map(
      (offset) =>
        new Date(NOW.getTime() - offset * 86400000)
          .toISOString()
          .replace(/T\d{2}/, `T${String(hour).padStart(2, "0")}`)
    );
  }

  it("averages over the observed day span, not a fixed 7 days", () => {
    // 14 commits over the last 14 days: span is 14 days, so average is 1.
    const timestamps = timestampsForDays(
      Array.from({ length: 14 }, (_, i) => i)
    );
    const insight = summarizeCodingActivity(timestamps, "UTC", NOW);
    expect(insight.averageDailyCommits).toBe(1);
  });

  it("does not inflate the average for a 90-day window", () => {
    // 9 commits spread over the last 89 days (one every 10 days).
    const timestamps = timestampsForDays([0, 10, 20, 30, 40, 50, 60, 70, 80]);
    const insight = summarizeCodingActivity(timestamps, "UTC", NOW);
    // span = 81 days (day 0 through day 80 inclusive), 9 / 81 = 0.1
    expect(insight.averageDailyCommits).toBe(0.1);
  });

  it("counts a single active day as a 1-day span", () => {
    const timestamps = [
      ...timestampsForDays([0], 9),
      ...timestampsForDays([0], 10),
      ...timestampsForDays([0], 11),
    ];
    const insight = summarizeCodingActivity(timestamps, "UTC", NOW);
    expect(insight.averageDailyCommits).toBe(3);
  });

  it("reports an up trend when recent 7 days beat the previous 7", () => {
    const timestamps = [
      ...timestampsForDays([0, 1, 2, 3, 4, 5, 6]),
      ...timestampsForDays([8, 9]),
    ];
    const insight = summarizeCodingActivity(timestamps, "UTC", NOW);
    expect(insight.weeklyTrend?.direction).toBe("up");
  });

  it("reports a down trend when previous 7 days beat the recent 7", () => {
    const timestamps = [
      ...timestampsForDays([0]),
      ...timestampsForDays([7, 8, 9, 10, 11, 12, 13]),
    ];
    const insight = summarizeCodingActivity(timestamps, "UTC", NOW);
    expect(insight.weeklyTrend?.direction).toBe("down");
  });

  it("reports a stable trend for equal 7-day totals", () => {
    const timestamps = [
      ...timestampsForDays([0, 1, 2]),
      ...timestampsForDays([7, 8, 9]),
    ];
    const insight = summarizeCodingActivity(timestamps, "UTC", NOW);
    expect(insight.weeklyTrend).toEqual({ direction: "stable", percentage: 0 });
  });

  it("returns zero average and stable trend with no timestamps", () => {
    const insight = summarizeCodingActivity([], "UTC", NOW);
    expect(insight.averageDailyCommits).toBe(0);
    expect(insight.weeklyTrend).toEqual({ direction: "stable", percentage: 0 });
  });
});
