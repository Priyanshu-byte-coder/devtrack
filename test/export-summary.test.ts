import { describe, expect, it } from "vitest";
import { formatDateLabel, formatProgressValue } from "../src/lib/export/format";
import {
  getAverageGoalProgress,
  getBestCommitDay,
  getExportInsights,
  getGoalProgress,
  getGoalStatus,
  getGoalStatusSummary,
  getMonthlySummary,
} from "../src/lib/export/summary";
import { EMPTY, SAMPLE } from "./export-fixture";

const goal = (current: number, target: number) => ({
  id: "g",
  title: "Goal",
  current,
  target,
});

describe("export formatting", () => {
  it("formats dates and leaves an unreadable one as it is", () => {
    expect(formatDateLabel("2026-01-11")).toBe("Jan 11, 2026");
    expect(formatDateLabel("not a date")).toBe("not a date");
  });

  it("shows progress with one decimal", () => {
    expect(formatProgressValue(33.333)).toBe("33.3%");
  });
});

describe("export summary", () => {
  it("caps goal progress at 100 and treats a target of zero as no progress", () => {
    expect(getGoalProgress(goal(30, 20))).toBe(100);
    expect(getGoalProgress(goal(3, 0))).toBe(0);
    expect(getGoalStatus(goal(3, 0))).toBe("In Progress");
  });

  it("averages progress and counts goals by status", () => {
    expect(getAverageGoalProgress(SAMPLE.goalsData)).toBeCloseTo(140 / 3);
    expect(getAverageGoalProgress([])).toBe(0);
    expect(getGoalStatusSummary(SAMPLE.goalsData)).toEqual({
      completed: 1,
      inProgress: 1,
      notStarted: 1,
    });
  });

  it("picks the earliest day when two days tie for the most commits", () => {
    expect(
      getBestCommitDay([
        { day: "2026-01-12", commits: 4 },
        { day: "2026-01-10", commits: 4 },
      ])
    ).toEqual({ day: "2026-01-10", commits: 4 });
    expect(getBestCommitDay([])).toBeNull();
  });

  it("groups commits by month in date order", () => {
    expect(getMonthlySummary([...SAMPLE.contribData].reverse())).toEqual([
      {
        month: "Jan 2026",
        totalCommits: 17,
        activeDays: 2,
        bestDay: "Jan 11, 2026",
      },
      {
        month: "Feb 2026",
        totalCommits: 3,
        activeDays: 1,
        bestDay: "Feb 5, 2026",
      },
    ]);
  });

  it("writes insights for a full and an empty report", () => {
    expect(getExportInsights(SAMPLE.goalsData, SAMPLE.contribData)).toEqual([
      "Most productive day: Jan 11, 2026 with 12 commits.",
      "You were active on 3 different days in this report.",
      "1 goals are currently not started.",
    ]);
    expect(getExportInsights(EMPTY.goalsData, EMPTY.contribData)).toEqual([
      "No active commit days were captured in this report.",
      "No goals were included in this export.",
    ]);
  });
});
