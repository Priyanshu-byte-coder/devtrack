import { describe, expect, it } from "vitest";
import { bestDay, dayLevel, fillDays } from "@/components/profile/days";

describe("profile days", () => {
  it("fills the window up to today, days off included", () => {
    const today = new Date().toISOString().slice(0, 10);
    const days = fillDays({ [today]: 4 }, 30);
    expect(days).toHaveLength(30);
    expect(days.at(-1)).toEqual({ date: today, count: 4 });
    expect(days[0].count).toBe(0);
  });

  it("has no best day when nothing happened, and the first one on a tie", () => {
    expect(bestDay(fillDays({}, 30))).toBeNull();
    const tie = [
      { date: "2026-12-01", count: 2 },
      { date: "2026-12-02", count: 2 },
    ];
    expect(bestDay(tie)).toBe(tie[0]);
  });

  it("gives any activity at least the first level", () => {
    expect(dayLevel(0, 100)).toBe(0);
    expect(dayLevel(1, 100)).toBe(1);
    expect(dayLevel(100, 100)).toBe(4);
  });
});
