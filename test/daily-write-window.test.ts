import { describe, expect, it } from "vitest";
import { isWritableDate } from "@/lib/daily-date";

describe("isWritableDate", () => {
  const now = Date.parse("2026-12-31T23:30:00Z");

  it.each(["2026-12-24", "2026-12-31", "2027-01-01"])("allows %s", (date) => {
    expect(isWritableDate(date, now)).toBe(true);
  });

  it.each(["0001-01-01", "2026-12-23", "2027-01-02", "9999-12-31"])(
    "rejects %s",
    (date) => {
      expect(isWritableDate(date, now)).toBe(false);
    }
  );
});
