import { describe, expect, it } from "vitest";
import {
  isValidDateString,
  previousDateString,
  toLocalDateString,
} from "../src/lib/local-date";

describe("isValidDateString", () => {
  it("accepts real calendar dates", () => {
    expect(isValidDateString("2026-12-05")).toBe(true);
    expect(isValidDateString("2024-02-29")).toBe(true);
    expect(isValidDateString("2025-12-31")).toBe(true);
  });

  it("rejects impossible dates", () => {
    expect(isValidDateString("2026-02-30")).toBe(false);
    expect(isValidDateString("2023-02-29")).toBe(false);
    expect(isValidDateString("2026-13-01")).toBe(false);
    expect(isValidDateString("2026-00-10")).toBe(false);
  });

  it("rejects malformed values", () => {
    expect(isValidDateString("2026-1-05")).toBe(false);
    expect(isValidDateString("2026-12-05T00:00:00Z")).toBe(false);
    expect(isValidDateString("not-a-date")).toBe(false);
    expect(isValidDateString(null)).toBe(false);
    expect(isValidDateString(20261205)).toBe(false);
  });
});

describe("previousDateString", () => {
  it("steps back one calendar day", () => {
    expect(previousDateString("2026-12-05")).toBe("2026-12-04");
  });

  it("crosses month and year boundaries", () => {
    expect(previousDateString("2026-01-01")).toBe("2025-12-31");
    expect(previousDateString("2026-03-01")).toBe("2026-02-28");
  });

  it("handles leap days", () => {
    expect(previousDateString("2024-03-01")).toBe("2024-02-29");
  });

  it("throws for invalid input", () => {
    expect(() => previousDateString("2026-02-30")).toThrow("Invalid date");
  });
});

describe("toLocalDateString", () => {
  it("formats a Date using local calendar fields", () => {
    expect(toLocalDateString(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(toLocalDateString(new Date(2026, 11, 31, 0, 1))).toBe("2026-12-31");
  });
});
