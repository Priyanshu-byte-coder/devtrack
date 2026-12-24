import { afterEach, describe, expect, it, vi } from "vitest";
import { calculateStreakFromDates } from "@/lib/streak";
import { calculateLongestStreak as wrapped } from "@/lib/wrapped";
import { getContributionInsights } from "@/lib/contribution-insights";
import { summarizeActivity } from "@/lib/developer-persona";

describe("streak parity across reports", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["America/Los_Angeles", 1],
    ["Asia/Kolkata", 2],
  ] as const)("uses the local calendar in %s", (zone, expected) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-01-02T01:00:00Z"));
    const counts = { "2024-01-01": 1, "2024-01-02": 2 };
    const keys = Object.keys(counts);
    const days = Object.entries(counts).map(([dateKey, count]) => ({
      dateKey,
      date: new Date(dateKey),
      count,
    }));

    const dashboard = calculateStreakFromDates(new Set(keys), new Set(), zone);
    expect(dashboard.longest).toBe(expected);
    expect(wrapped(counts, zone)).toBe(dashboard.longest);
    expect(getContributionInsights(days, zone).longestStreak).toBe(expected);
    expect(summarizeActivity(counts, zone).longestStreak).toBe(expected);
  });
});
