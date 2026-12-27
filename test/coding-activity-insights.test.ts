import { describe, it, expect, vi, afterEach } from "vitest";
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
});

describe("getHourInTimeZone midnight", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps an ICU hour of 24 back to midnight", () => {
    const RealDateTimeFormat = Intl.DateTimeFormat;
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions
    ) {
      const formatter = new RealDateTimeFormat(locales, options);
      return new Proxy(formatter, {
        get(target, property, receiver) {
          if (property === "format") return () => "24";
          return Reflect.get(target, property, receiver);
        },
      });
    });

    expect(getHourInTimeZone(new Date("2024-01-01T00:00:00Z"), "UTC")).toBe(0);
  });
});

describe("summarizeCodingActivity over a 90-day window", () => {
  // Sunday 30 June 2024, 15:00 UTC. The window is this day plus the 89 before it.
  const now = new Date("2024-06-30T15:00:00Z");
  const windowDays = 90;

  function timestampDaysBefore(days: number, hourUtc = 15): string {
    const date = new Date(now);
    date.setUTCDate(date.getUTCDate() - days);
    date.setUTCHours(hourUtc, 0, 0, 0);
    return date.toISOString();
  }

  function summarize(timestamps: string[]) {
    return summarizeCodingActivity(timestamps, "UTC", { windowDays, now });
  }

  it("treats one commit on each of the last 90 days as 1 commit/day, not 12.9", () => {
    const timestamps = Array.from({ length: windowDays }, (_, day) =>
      timestampDaysBefore(day)
    );

    const result = summarize(timestamps);

    expect(result.totalActivities).toBe(90);
    expect(result.averageDailyCommits).toBe(1);
    expect(result.consistencyScore).toBe(100);
    expect(result.productivityLevel).toBe("Excellent");
    expect(result.weeklyTrend).toEqual({ direction: "stable", percentage: 0 });
    // 1 commit/day is 7/week; the target sits 20% above that, not at the cap.
    expect(result.suggestedWeeklyTarget).toBe(8);
    expect(result.summary).toContain("Your weekly consistency score is 100%.");
  });

  it("does not score one commit on each weekday as a perfect week", () => {
    const timestamps = Array.from({ length: 7 }, (_, day) =>
      timestampDaysBefore(day)
    );

    const result = summarize(timestamps);

    expect(result.consistencyScore).toBe(8);
    expect(result.averageDailyCommits).toBe(0.1);
    expect(result.weeklyTrend).toEqual({ direction: "up", percentage: 100 });
    expect(result.recommendations).toContain(
      "Try contributing more consistently throughout the week."
    );
    expect(result.summary?.[0]).toMatch(/commits in this period/);
  });

  it("compares older and newer days, not Sunday–Tuesday against Wednesday–Saturday", () => {
    let fridayOffset = -1;
    for (let offset = 45; offset < windowDays; offset += 1) {
      const date = new Date(now);
      date.setUTCDate(date.getUTCDate() - offset);
      if (date.getUTCDay() === 5) {
        fridayOffset = offset;
        break;
      }
    }
    expect(fridayOffset).toBeGreaterThanOrEqual(45);

    const timestamps = [
      ...Array.from({ length: 40 }, () => timestampDaysBefore(fridayOffset)),
      ...Array.from({ length: 4 }, () => timestampDaysBefore(0)),
    ];

    const result = summarize(timestamps);

    expect(result.mostActiveDay).toEqual({ day: "Friday", count: 40 });
    expect(result.weeklyTrend).toEqual({ direction: "down", percentage: 90 });
    expect(result.summary?.[0]).toBe(
      "Your busiest weekday was Friday, with 40 commits in this period."
    );
  });

  it("ignores commits outside the window and timestamps that are not dates", () => {
    const result = summarize([
      timestampDaysBefore(0),
      timestampDaysBefore(windowDays),
      "not-a-date",
    ]);

    expect(result.totalActivities).toBe(1);
    expect(result.hourlyCounts.reduce((sum, hour) => sum + hour.count, 0)).toBe(
      1
    );
  });

  it("excludes future timestamps on the current UTC day", () => {
    const result = summarizeCodingActivity(
      ["2024-06-30T14:00:00Z", "2024-06-30T16:00:00Z"],
      "UTC",
      { windowDays, now }
    );

    expect(result.totalActivities).toBe(1);
    expect(result.hourlyCounts[14].count).toBe(1);
    expect(result.hourlyCounts[16].count).toBe(0);
  });

  it("excludes future timestamps on the current local day in Asia/Kolkata", () => {
    const result = summarizeCodingActivity(
      ["2024-06-29T20:00:00Z", "2024-06-30T12:00:00Z"],
      "Asia/Kolkata",
      { windowDays, now: new Date("2024-06-30T00:15:00Z") }
    );

    expect(result.totalActivities).toBe(1);
    expect(result.hourlyCounts[1].count).toBe(1);
    expect(result.hourlyCounts[17].count).toBe(0);
  });

  it("includes a timestamp exactly at the observation time", () => {
    expect(summarize([now.toISOString()]).totalActivities).toBe(1);
  });

  it("keeps an empty window at zero instead of inventing a trend", () => {
    const result = summarize([]);

    expect(result.totalActivities).toBe(0);
    expect(result.averageDailyCommits).toBe(0);
    expect(result.consistencyScore).toBe(0);
    expect(result.mostActiveDay).toBeUndefined();
    expect(result.weeklyTrend).toEqual({ direction: "stable", percentage: 0 });
    expect(result.suggestedWeeklyTarget).toBe(5);
  });

  it("drops a boundary commit when the local window has already moved past it", () => {
    const later = new Date("2024-06-30T20:00:00Z");
    const commit = "2024-04-02T12:00:00Z";

    const utc = summarizeCodingActivity([commit], "UTC", {
      windowDays,
      now: later,
    });
    const kolkata = summarizeCodingActivity([commit], "Asia/Kolkata", {
      windowDays,
      now: later,
    });

    expect(utc.totalActivities).toBe(1);
    expect(kolkata.totalActivities).toBe(0);
  });
});

describe("summarizeCodingActivity hour buckets", () => {
  it("counts a midnight commit in hour 0 instead of throwing", () => {
    const insights = summarizeCodingActivity(["2024-01-01T00:30:00Z"], "UTC", {
      now: new Date("2024-01-01T12:00:00Z"),
    });

    expect(insights.totalActivities).toBe(1);
    expect(insights.hourlyCounts[0].count).toBe(1);
    expect(insights.hourlyCounts).toHaveLength(24);
  });

  it("counts a midnight commit in hour 0 for a non-UTC timezone", () => {
    // 18:30 UTC is 00:00 IST the next day. `now` keeps that local day inside the window.
    const insights = summarizeCodingActivity(
      ["2024-01-01T18:30:00Z"],
      "Asia/Kolkata",
      { now: new Date("2024-01-02T06:00:00Z") }
    );

    expect(insights.hourlyCounts[0].count).toBe(1);
    expect(insights.mostActiveHour.hour).toBe(0);
  });

  it("reports every bucket within 0-23 for a full day of commits", () => {
    const timestamps = Array.from({ length: 24 }, (_, h) =>
      new Date(Date.UTC(2024, 0, 1, h, 15, 0)).toISOString()
    );

    const insights = summarizeCodingActivity(timestamps, "UTC", {
      now: new Date("2024-01-01T23:30:00Z"),
    });

    expect(insights.totalActivities).toBe(24);
    expect(insights.hourlyCounts.map((bucket) => bucket.count)).toEqual(
      Array(24).fill(1)
    );
  });
});
