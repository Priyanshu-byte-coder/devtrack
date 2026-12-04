import { describe, expect, it } from "vitest";
import type { WeeklyMetrics } from "@/lib/anthropic";
import { unsupportedQuantities } from "@/lib/weekly-ai-grounding";

const metrics: WeeklyMetrics = {
  commits: { current: 12, previous: 8, delta: 4, trend: "up" },
  prs: {
    thisWeek: { opened: 3, merged: 2 },
    lastWeek: { opened: 2, merged: 1 },
  },
  issues: {
    thisWeek: { opened: 4, closed: 3 },
    lastWeek: { opened: 1, closed: 1 },
  },
  streak: 7,
  topRepo: "octocat/project2",
  activeDays: { thisWeek: 5, lastWeek: 4 },
};

describe("unsupportedQuantities", () => {
  it("accepts numerals copied from the metrics", () => {
    expect(
      unsupportedQuantities(
        "You made 12 commits, 4 more than last week's 8, and merged 2 pull requests across 5 days.",
        metrics
      )
    ).toEqual([]);
  });

  it("accepts the rounded week-over-week percentage", () => {
    expect(
      unsupportedQuantities(
        "Commit volume is up 50% on last week's 8.",
        metrics
      )
    ).toEqual([]);
  });

  it("rejects a percentage the pairs do not produce", () => {
    expect(
      unsupportedQuantities("Productivity jumped 400% this week.", metrics)
    ).toContain("400%");
  });

  it("rejects invented totals", () => {
    expect(
      unsupportedQuantities(
        "You merged 400 pull requests and gained 9,000 stars.",
        metrics
      )
    ).toEqual(expect.arrayContaining(["400", "9,000"]));
  });

  it("does not treat digits inside the repository name as quantities", () => {
    expect(
      unsupportedQuantities(
        "Most of your 12 commits landed in octocat/project2.",
        metrics
      )
    ).toEqual([]);
  });

  it("still rejects a standalone number that also appears in the repo name", () => {
    expect(
      unsupportedQuantities("You shipped 2 features and then 9 more.", metrics)
    ).toContain("9");
  });

  it("allows 7 only when it refers to the calendar week", () => {
    expect(
      unsupportedQuantities("You were active on 5 of 7 days.", metrics)
    ).toEqual([]);
    expect(
      unsupportedQuantities("You opened 7 pull requests.", {
        ...metrics,
        streak: 18,
        prs: {
          ...metrics.prs,
          thisWeek: { opened: 3, merged: 2 },
        },
      })
    ).toContain("7");
  });

  it("normalises full-width digits before checking them", () => {
    expect(
      unsupportedQuantities("You merged ４００ pull requests.", metrics)
    ).toEqual(["400"]);
  });

  it("rejects an empty or oversized summary", () => {
    expect(unsupportedQuantities("   ", metrics)).toEqual(["summary"]);
    expect(unsupportedQuantities("word ".repeat(200), metrics)).toEqual([
      "summary",
    ]);
  });
});
