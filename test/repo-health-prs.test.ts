import { describe, it, expect } from "vitest";
import { computePrStats } from "../src/lib/repo-health-prs";

const DAY = 86400000;
const now = Date.parse("2026-12-04T00:00:00Z");
const sinceMs = now - 30 * DAY;
const at = (daysAgo: number) => new Date(now - daysAgo * DAY).toISOString();

describe("computePrStats", () => {
  it("ignores older PRs that merged during the window (#4083)", () => {
    const stats = computePrStats(
      [
        // opened before the window, merged inside it
        { createdAt: at(60), closedAt: at(10), mergedAt: at(10) },
        { createdAt: at(45), closedAt: at(5), mergedAt: at(5) },
        // opened in the window, still open
        { createdAt: at(3), closedAt: null, mergedAt: null },
      ],
      sinceMs
    );
    expect(stats.prMergeRate).toBe(0);
  });

  it("counts merges among PRs opened in the window", () => {
    const stats = computePrStats(
      [
        { createdAt: at(20), closedAt: at(18), mergedAt: at(18) },
        { createdAt: at(10), closedAt: at(9), mergedAt: null }, // closed unmerged
        { createdAt: at(5), closedAt: null, mergedAt: null },
        { createdAt: at(2), closedAt: at(1), mergedAt: at(1) },
      ],
      sinceMs
    );
    expect(stats.prMergeRate).toBe(0.5);
    // (48h + 24h + 24h) / 3 closed PRs
    expect(stats.avgPrOpenTimeHours).toBe(32);
  });

  it("never exceeds 1", () => {
    const stats = computePrStats(
      [
        { createdAt: at(4), closedAt: at(3), mergedAt: at(3) },
        { createdAt: at(2), closedAt: at(1), mergedAt: at(1) },
      ],
      sinceMs
    );
    expect(stats.prMergeRate).toBe(1);
  });

  it("has no merge rate or turnaround when no PRs were opened in the window", () => {
    expect(
      computePrStats(
        [{ createdAt: at(90), closedAt: at(1), mergedAt: at(1) }],
        sinceMs
      )
    ).toEqual({ prMergeRate: null, avgPrOpenTimeHours: null });
  });

  it("has no turnaround when the PRs opened in the window are all still open", () => {
    expect(
      computePrStats(
        [
          { createdAt: at(20), closedAt: null, mergedAt: null },
          { createdAt: at(10), closedAt: null, mergedAt: null },
        ],
        sinceMs
      ).avgPrOpenTimeHours
    ).toBeNull();
  });
});
