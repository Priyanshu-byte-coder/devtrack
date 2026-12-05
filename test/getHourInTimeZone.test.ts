import { describe, test, expect } from "vitest";
import { getHourInTimeZone } from "../src/lib/coding-activity-insights";

describe("getHourInTimeZone", () => {
  test("UTC noon -> hour 12 in UTC", () => {
    const result = getHourInTimeZone(new Date("2024-01-01T12:00:00Z"), "UTC");

    expect(result).toBe(12);
  });

  test("UTC noon -> hour 17 in Asia/Kolkata", () => {
    const result = getHourInTimeZone(
      new Date("2024-01-01T12:00:00Z"),
      "Asia/Kolkata"
    );

    expect(result).toBe(17);
  });

  test("UTC midnight -> hour 19 in America/New_York", () => {
    const result = getHourInTimeZone(
      new Date("2024-01-01T00:00:00Z"),
      "America/New_York"
    );

    expect(result).toBe(19);
  });

  test("DST handling for America/New_York", () => {
    const result = getHourInTimeZone(
      new Date("2024-07-01T00:00:00Z"),
      "America/New_York"
    );

    expect(result).toBe(20);
  });

  test("invalid date returns 0", () => {
    expect(() =>
      getHourInTimeZone(new Date("invalid-date"), "UTC")
    ).not.toThrow();

    expect(getHourInTimeZone(new Date("invalid-date"), "UTC")).toBe(0);
  });
});

describe("getHourInTimeZone at local midnight", () => {
  test("returns 0 for midnight in UTC", () => {
    expect(getHourInTimeZone(new Date("2024-01-01T00:00:00Z"), "UTC")).toBe(0);
  });

  test("returns 0 for midnight in Asia/Kolkata", () => {
    // 18:30 UTC is 00:00 IST the next day.
    expect(
      getHourInTimeZone(new Date("2024-01-01T18:30:00Z"), "Asia/Kolkata")
    ).toBe(0);
  });

  test("returns 0 for midnight in America/New_York", () => {
    // 05:00 UTC is 00:00 EST.
    expect(
      getHourInTimeZone(new Date("2024-01-01T05:00:00Z"), "America/New_York")
    ).toBe(0);
  });

  test("returns 0 for midnight in Europe/London during BST", () => {
    // 23:00 UTC is 00:00 BST the next day.
    expect(
      getHourInTimeZone(new Date("2024-07-01T23:00:00Z"), "Europe/London")
    ).toBe(0);
  });

  test("stays within 0-23 for every hour of the day", () => {
    for (let h = 0; h < 24; h++) {
      const date = new Date(Date.UTC(2024, 0, 1, h, 0, 0));
      const hour = getHourInTimeZone(date, "UTC");
      expect(hour).toBeGreaterThanOrEqual(0);
      expect(hour).toBeLessThanOrEqual(23);
      expect(hour).toBe(h);
    }
  });
});
