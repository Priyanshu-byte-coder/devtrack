import { describe, expect, it } from "vitest";
import {
  hourInTimeZone,
  parseTimeZoneParam,
  weekdayInTimeZone,
} from "../src/lib/request-time-zone";

describe("parseTimeZoneParam", () => {
  it("falls back to UTC when the parameter is missing or blank", () => {
    expect(parseTimeZoneParam(null)).toBe("UTC");
    expect(parseTimeZoneParam(undefined)).toBe("UTC");
    expect(parseTimeZoneParam("   ")).toBe("UTC");
  });

  it("accepts a valid IANA name and trims whitespace", () => {
    expect(parseTimeZoneParam("Asia/Kolkata")).toBe("Asia/Kolkata");
    expect(parseTimeZoneParam(" America/New_York ")).toBe("America/New_York");
  });

  it("falls back to UTC for an unknown or malicious value", () => {
    expect(parseTimeZoneParam("Mars/Olympus_Mons")).toBe("UTC");
    expect(parseTimeZoneParam("<script>")).toBe("UTC");
  });
});

describe("hourInTimeZone", () => {
  // 2026-11-30T14:10:00Z is a Monday.
  const monday = new Date("2026-11-30T14:10:00.000Z");

  it("returns the UTC hour for UTC", () => {
    expect(hourInTimeZone(monday, "UTC")).toBe(14);
  });

  it("shifts into the requested zone, including half-hour offsets", () => {
    expect(hourInTimeZone(monday, "Asia/Kolkata")).toBe(19); // +05:30
    expect(hourInTimeZone(monday, "America/Los_Angeles")).toBe(6); // -08:00
  });

  it("returns 0, not 24, at midnight", () => {
    expect(hourInTimeZone(new Date("2026-11-30T00:00:00.000Z"), "UTC")).toBe(0);
    expect(
      hourInTimeZone(new Date("2026-11-30T18:30:00.000Z"), "Asia/Kolkata")
    ).toBe(0);
  });

  it("returns 0 for an invalid date", () => {
    expect(hourInTimeZone(new Date("not a date"), "UTC")).toBe(0);
  });
});

describe("weekdayInTimeZone", () => {
  it("uses 0=Sunday … 6=Saturday like Date#getDay", () => {
    expect(weekdayInTimeZone(new Date("2026-11-29T12:00:00.000Z"), "UTC")).toBe(
      0
    );
    expect(weekdayInTimeZone(new Date("2026-11-30T12:00:00.000Z"), "UTC")).toBe(
      1
    );
    expect(weekdayInTimeZone(new Date("2026-12-05T12:00:00.000Z"), "UTC")).toBe(
      6
    );
  });

  it("rolls the weekday over when the zone crosses midnight", () => {
    // Monday 23:30 UTC is already Tuesday in Kolkata and still Monday in LA.
    const lateMonday = new Date("2026-11-30T23:30:00.000Z");
    expect(weekdayInTimeZone(lateMonday, "Asia/Kolkata")).toBe(2);
    expect(weekdayInTimeZone(lateMonday, "America/Los_Angeles")).toBe(1);
  });

  it("returns 0 for an invalid date", () => {
    expect(weekdayInTimeZone(new Date(NaN), "UTC")).toBe(0);
  });
});
