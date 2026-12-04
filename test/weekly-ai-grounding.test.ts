import { describe, expect, it } from "vitest";
import type { WeeklyMetrics } from "@/lib/anthropic";
import {
  acceptWeeklySummary,
  unsupportedQuantities,
} from "@/lib/weekly-ai-grounding";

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

  it("rejects a decimal that merely rounds to a real count", () => {
    expect(unsupportedQuantities("You made 12.4 commits.", metrics)).toContain(
      "12.4"
    );
  });

  it("rejects a percentage that merely rounds to the real change", () => {
    expect(
      unsupportedQuantities("Commits rose 49.6% this week.", metrics)
    ).toContain("49.6%");
  });

  it("rejects scientific notation instead of reading its digits separately", () => {
    expect(unsupportedQuantities("You made 4e3 commits.", metrics)).toContain(
      "4e3"
    );
  });

  it("rejects a negative total that is not one of the metrics", () => {
    expect(unsupportedQuantities("You lost -400 commits.", metrics)).toContain(
      "-400"
    );
  });

  it("rejects a week-over-week direction the pairs do not have", () => {
    expect(
      unsupportedQuantities(
        "Commit volume is down 50% from last week.",
        metrics
      )
    ).toContain("50% down");
  });

  it("rejects magnitude words when no metric is that large", () => {
    expect(
      unsupportedQuantities("You landed four hundred pull requests.", metrics)
    ).toContain("hundred");
  });

  it("does not treat the number 7 as a week unless it is followed by days", () => {
    expect(
      unsupportedQuantities("Your focus score is 7.", {
        ...metrics,
        streak: 18,
      })
    ).toContain("7");
  });

  it("accepts a quiet week that really had no activity", () => {
    const quiet: WeeklyMetrics = {
      commits: { current: 0, previous: 0, delta: 0, trend: "same" },
      prs: {
        thisWeek: { opened: 0, merged: 0 },
        lastWeek: { opened: 0, merged: 0 },
      },
      issues: {
        thisWeek: { opened: 0, closed: 0 },
        lastWeek: { opened: 0, closed: 0 },
      },
      streak: 0,
      topRepo: null,
      activeDays: { thisWeek: 0, lastWeek: 0 },
    };
    expect(
      unsupportedQuantities(
        "You made 0 commits and merged 0 pull requests.",
        quiet
      )
    ).toEqual([]);
  });
});

describe("acceptWeeklySummary", () => {
  it("unwraps a structured reply whose claims match the server", () => {
    const raw = JSON.stringify({
      summary: "You made 12 commits, up 50% from 8.",
      claims: [
        { metric: "commits_this_week", value: 12 },
        { metric: "commits_last_week", value: 8 },
      ],
    });
    expect(acceptWeeklySummary(raw, metrics)).toBe(
      "You made 12 commits, up 50% from 8."
    );
  });

  it("rejects a structured claim that invents a pull-request total", () => {
    const raw = JSON.stringify({
      summary: "Quiet week.",
      claims: [{ metric: "prs_merged_this_week", value: 400 }],
    });
    expect(acceptWeeklySummary(raw, metrics)).toBeNull();
  });

  it("rejects a repository name that was not measured", () => {
    const raw = JSON.stringify({
      summary: "Most of the work was in octocat/project2.",
      claims: [{ metric: "top_repository", value: "evil/other" }],
    });
    expect(acceptWeeklySummary(raw, metrics)).toBeNull();
  });

  it("rejects a trailing decimal even when it equals an integer metric", () => {
    expect(unsupportedQuantities("You made 12.0 commits.", metrics)).toContain(
      "12.0"
    );
  });

  it("rejects a leading minus that is not a signed week-over-week difference", () => {
    expect(unsupportedQuantities("The change is -4.", metrics)).toContain("-4");
  });

  it("accepts a leading minus that equals the signed commit delta", () => {
    const down: WeeklyMetrics = {
      ...metrics,
      commits: { current: 8, previous: 12, delta: -4, trend: "down" },
    };
    expect(unsupportedQuantities("Commits changed by -4.", down)).toEqual([]);
  });

  it("rejects digits from other numbering systems", () => {
    expect(unsupportedQuantities("You made ١٢ commits.", metrics)).toContain(
      "numeral"
    );
  });

  it("rejects a spelled-out total that is not a metric", () => {
    expect(
      acceptWeeklySummary("You merged ninety pull requests.", metrics)
    ).toBeNull();
  });

  it("drops a truncated JSON object instead of showing it", () => {
    expect(acceptWeeklySummary('{"summary": "You made 12', metrics)).toBeNull();
  });

  it("rejects a real commit count attached to pull requests", () => {
    expect(
      acceptWeeklySummary("You merged twelve pull requests.", metrics)
    ).toBeNull();
    expect(acceptWeeklySummary("You closed 12 issues.", metrics)).toBeNull();
  });
});
