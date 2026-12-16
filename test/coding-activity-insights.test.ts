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

  it("averages daily commits over the observation window, not 7 days", () => {
    // 90 commits fetched over a 90-day window is 1/day, not 90/7.
    const timestamps = Array.from({ length: 90 }, (_, i) =>
      new Date(Date.UTC(2024, 0, 1 + i, 12, 0, 0)).toISOString()
    );

    const insights = summarizeCodingActivity(timestamps, "UTC", {
      windowDays: 90,
    });

    expect(insights.totalActivities).toBe(90);
    expect(insights.averageDailyCommits).toBe(1);
  });

  it("compares the last 7 days with the previous 7 for the weekly trend", () => {
    const now = new Date("2024-01-15T12:00:00Z");
    const timestamps = [
      // Previous week: 2 commits.
      "2024-01-03T12:00:00Z",
      "2024-01-04T12:00:00Z",
      // Most recent week: 4 commits.
      "2024-01-10T12:00:00Z",
      "2024-01-11T12:00:00Z",
      "2024-01-12T12:00:00Z",
      "2024-01-13T12:00:00Z",
    ];

    const insights = summarizeCodingActivity(timestamps, "UTC", { now });

    expect(insights.weeklyTrend).toEqual({ direction: "up", percentage: 100 });
  });

  it("reports a stable trend when all activity is older than two weeks", () => {
    const now = new Date("2024-02-01T12:00:00Z");
    const timestamps = [
      "2023-12-28T12:00:00Z",
      "2024-01-07T12:00:00Z",
      "2024-01-08T12:00:00Z",
      "2024-01-09T12:00:00Z",
      "2024-01-10T12:00:00Z",
    ];

    const insights = summarizeCodingActivity(timestamps, "UTC", { now });

    expect(insights.weeklyTrend).toEqual({
      direction: "stable",
      percentage: 0,
    });
  });

  it("reports a stable trend and zero average with no activity", () => {
    const insights = summarizeCodingActivity([], "UTC", { windowDays: 90 });

    expect(insights.averageDailyCommits).toBe(0);
    expect(insights.weeklyTrend).toEqual({
      direction: "stable",
      percentage: 0,
    });
  });
});
