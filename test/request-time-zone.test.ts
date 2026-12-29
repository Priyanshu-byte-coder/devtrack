import { describe, expect, it } from "vitest";
import {
  customRangeSince,
  getDateInTimezone,
  hourInTimeZone,
  parseTimeZoneParam,
  shiftDateKey,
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

describe("shiftDateKey", () => {
  it("moves within the month", () => {
    expect(shiftDateKey("2026-03-10", -3)).toBe("2026-03-07");
  });

  it("rolls back into the previous year", () => {
    expect(shiftDateKey("2026-01-02", -5)).toBe("2025-12-28");
  });

  it("counts the leap day in and out", () => {
    expect(shiftDateKey("2028-02-28", 1)).toBe("2028-02-29");
    expect(shiftDateKey("2028-02-29", 1)).toBe("2028-03-01");
  });

  it("returns the same key for a zero shift", () => {
    expect(shiftDateKey("2026-06-15", 0)).toBe("2026-06-15");
  });
});

describe("getDateInTimezone", () => {
  it("moves east of UTC onto the next local date", () => {
    expect(getDateInTimezone("2026-06-15T20:00:00Z", "Asia/Kolkata")).toBe(
      "2026-06-16"
    );
  });

  it("moves west of UTC back onto the previous local date", () => {
    expect(
      getDateInTimezone("2026-06-15T02:00:00Z", "America/Los_Angeles")
    ).toBe("2026-06-14");
  });

  it("keeps the UTC date for UTC", () => {
    expect(getDateInTimezone("2026-06-15T23:00:00Z", "UTC")).toBe("2026-06-15");
  });

  it("crosses the year boundary east of UTC", () => {
    expect(getDateInTimezone("2026-12-31T20:00:00Z", "Asia/Kolkata")).toBe(
      "2027-01-01"
    );
  });
});

describe("customRangeSince", () => {
  // Rule 1: the preceding UTC day is collected only when it overlaps the first
  // requested local date. UTC and zones west of it start that local date inside
  // the requested UTC day, so there is nothing to add; zones east of UTC do
  // reach back into the day before.
  it("does not widen a UTC range", () => {
    expect(customRangeSince("2026-06-15", "UTC")).toBe("2026-06-15");
  });

  it("does not widen a range in a zone west of UTC", () => {
    expect(customRangeSince("2026-06-15", "America/Los_Angeles")).toBe(
      "2026-06-15"
    );
  });

  it("widens a range in a zone east of UTC", () => {
    expect(customRangeSince("2026-06-15", "Asia/Kolkata")).toBe("2026-06-14");
  });

  // Rule 2: when the zone's UTC offset changes inside the preceding UTC day, a
  // local day spans two offsets, so the padding is kept even though the plain
  // overlap check above would not collect that day. 2026-03-08 goes -08:00 to
  // -07:00 and 2026-11-01 goes back, both inside the day being checked.
  it("widens across the spring-forward day", () => {
    expect(customRangeSince("2026-03-09", "America/Los_Angeles")).toBe(
      "2026-03-08"
    );
  });

  it("widens across the fall-back day", () => {
    expect(customRangeSince("2026-11-02", "America/Los_Angeles")).toBe(
      "2026-11-01"
    );
  });
});
