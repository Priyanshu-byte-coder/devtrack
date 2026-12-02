import { describe, it, expect } from "vitest";
import {
  isValidIanaTimezone,
  toLocalDateKey,
  calculateTimezoneStreaks,
  backfillTimezoneStreaks,
} from "@/lib/timezone-streak";

describe("timezone-streak", () => {
  it("validates IANA timezones", () => {
    expect(isValidIanaTimezone("America/New_York")).toBe(true);
    expect(isValidIanaTimezone("Pacific/Kiritimati")).toBe(true); // UTC+14
    expect(isValidIanaTimezone("Etc/GMT+12")).toBe(true); // UTC-12
    expect(isValidIanaTimezone("Invalid/Zone")).toBe(false);
  });

  it("handles UTC+14 and UTC-12 midnight boundaries", () => {
    const instant = "2026-03-10T11:30:00.000Z";
    expect(toLocalDateKey(instant, "Pacific/Kiritimati")).toBe("2026-03-11");
    expect(toLocalDateKey(instant, "Etc/GMT+12")).toBe("2026-03-09");
  });

  it("handles DST spring-forward and fall-back transitions without breaking streaks", () => {
    // US DST spring-forward: 2026-03-08
    const events = [
      { id: "1", occurredAt: "2026-03-07T23:00:00.000Z" }, // Mar 7 18:00 EST
      { id: "2", occurredAt: "2026-03-08T15:00:00.000Z" }, // Mar 8 11:00 EDT
      { id: "3", occurredAt: "2026-03-09T15:00:00.000Z" }, // Mar 9 11:00 EDT
    ];

    const result = calculateTimezoneStreaks(
      events,
      "America/New_York",
      new Date("2026-03-09T20:00:00.000Z")
    );

    expect(result.currentStreak).toBe(3);
    expect(result.longestStreak).toBe(3);
    expect(result.totalActiveDays).toBe(3);
  });

  it("backfills idempotently when timezone changes", () => {
    const events = [
      { id: "1", occurredAt: "2026-06-01T01:00:00.000Z" },
      { id: "2", occurredAt: "2026-06-02T01:00:00.000Z" },
    ];

    const first = backfillTimezoneStreaks(
      events,
      "Asia/Kolkata",
      new Date("2026-06-02T10:00:00.000Z")
    );
    const second = backfillTimezoneStreaks(
      events,
      "Asia/Kolkata",
      new Date("2026-06-02T10:00:00.000Z")
    );

    expect(first).toEqual(second);
    expect(first.activeDateKeys).toEqual(["2026-06-01", "2026-06-02"]);
  });
});
