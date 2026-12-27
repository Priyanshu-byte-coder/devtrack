import { describe, expect, it } from "vitest";
import { computeTrends, type DeveloperMetrics } from "@/lib/ai-mentor";

const NOW = new Date("2026-12-26T12:00:00Z");

function metrics(
  commits: { date: string; count: number }[]
): DeveloperMetrics {
  return {
    commits,
    prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
    streak: { current: 0, longest: 0, activeDays: 0 },
    repos: [],
  };
}

describe("computeTrends", () => {
  it("reports no data when the window holds no commits", () => {
    // A brand-new account used to get { direction: "up", percentage: 0 },
    // which the mentor card showed as an upward arrow.
    expect(computeTrends(metrics([]), NOW, "UTC")).toEqual({
      direction: "up",
      percentage: 0,
      noData: true,
    });
  });

  it("reports no data when both halves add up to zero", () => {
    // A day with no commits, plus one that falls outside both 45-day windows.
    const trend = computeTrends(
      metrics([
        { date: "2026-12-20", count: 0 },
        { date: "2026-09-01", count: 5 },
      ]),
      NOW,
      "UTC"
    );

    expect(trend).toEqual({ direction: "up", percentage: 0, noData: true });
  });

  it("marks a window with only recent commits as up from zero", () => {
    const trend = computeTrends(
      metrics([{ date: "2026-12-20", count: 4 }]),
      NOW,
      "UTC"
    );

    expect(trend.fromZero).toBe(true);
    expect(trend.noData).toBeUndefined();
  });

  it("compares the two 45-day halves", () => {
    const trend = computeTrends(
      metrics([
        { date: "2026-11-05", count: 2 },
        { date: "2026-12-10", count: 6 },
      ]),
      NOW,
      "UTC"
    );

    expect(trend).toEqual({ direction: "up", percentage: 200 });
  });

  it("reports a drop when the recent half is smaller", () => {
    const trend = computeTrends(
      metrics([
        { date: "2026-11-05", count: 6 },
        { date: "2026-12-10", count: 2 },
      ]),
      NOW,
      "UTC"
    );

    expect(trend.direction).toBe("down");
    expect(trend.percentage).toBe(67);
    expect(trend.noData).toBeUndefined();
  });
});
