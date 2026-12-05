import { describe, it, expect } from "vitest";
import {
  formatHourRange,
  formatTimeZoneLabel,
  getHourInTimeZone,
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

  describe("getHourInTimeZone", () => {
    it("returns 0 (not 24) for midnight in UTC", () => {
      expect(getHourInTimeZone(new Date("2026-01-01T00:15:00Z"), "UTC")).toBe(
        0
      );
    });

    it("converts UTC timestamps to the target timezone hour", () => {
      expect(
        getHourInTimeZone(new Date("2026-01-01T18:30:00Z"), "Asia/Kolkata")
      ).toBe(0);
    });

    it("returns 0 for an invalid Date", () => {
      expect(getHourInTimeZone(new Date("invalid"), "UTC")).toBe(0);
    });

    it("falls back to UTC when the timezone is invalid", () => {
      expect(
        getHourInTimeZone(new Date("2026-01-01T14:00:00Z"), "Invalid/Timezone")
      ).toBe(14);
    });
  });

  describe("summarizeCodingActivity", () => {
    it("handles empty timestamps cleanly", () => {
      const result = summarizeCodingActivity([], "UTC");

      expect(result.totalActivities).toBe(0);
      expect(result.hourlyCounts).toHaveLength(24);
      expect(result.mostActiveHour).toEqual({
        hour: 0,
        count: 0,
        label: "12 AM \u2013 1 AM",
      });
      expect(result.mostActiveDay).toBeUndefined();
      expect(result.dayCounts).toBeUndefined();
      expect(result.consistencyScore).toBe(0);
      expect(result.productivityLevel).toBe("Low");
      expect(result.weeklyTrend).toEqual({
        direction: "stable",
        percentage: 0,
      });
    });

    it("skips invalid timestamps and aggregates valid ones in the requested timezone", () => {
      // 2026-01-01T18:30:00Z is 2026-01-02 00:00 (Friday) in Asia/Kolkata (UTC+5:30)
      const result = summarizeCodingActivity(
        [
          "not-a-date",
          "2026-01-01T18:30:00Z",
          "2026-01-01T18:45:00Z",
          "2026-01-02T09:00:00Z", // 14:30 Friday in Asia/Kolkata
        ],
        "Asia/Kolkata"
      );

      expect(result.totalActivities).toBe(3);
      expect(result.hourlyCounts[0].count).toBe(2);
      expect(result.hourlyCounts[14].count).toBe(1);
      expect(result.mostActiveHour).toEqual({
        hour: 0,
        count: 2,
        label: "12 AM \u2013 1 AM",
      });
      expect(result.leastActiveHour).toEqual({
        hour: 14,
        count: 1,
        label: "2 PM \u2013 3 PM",
      });
      expect(result.mostActiveDay).toEqual({ day: "Friday", count: 3 });
      expect(result.timezone).toMatch(/UTC/);
    });

    it("does not throw when given an invalid timezone", () => {
      const result = summarizeCodingActivity(
        ["2026-01-01T00:15:00Z"],
        "Invalid/Timezone"
      );

      expect(result.totalActivities).toBe(1);
      expect(result.hourlyCounts[0].count).toBe(1);
      expect(result.mostActiveDay).toEqual({ day: "Thursday", count: 1 });
      expect(result.timezone).toBe("Invalid/Timezone");
    });
  });
});
