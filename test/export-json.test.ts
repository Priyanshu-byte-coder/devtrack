import { describe, expect, it } from "vitest";
import { buildJson } from "../src/lib/export/json";
import { EMPTY, SAMPLE } from "./export-fixture";

describe("buildJson", () => {
  it("writes the report and the database records", () => {
    const records = { settings: { theme: "dark" } };
    const json = buildJson(SAMPLE, records);
    const parsed = JSON.parse(json);

    expect(json.startsWith('{\n  "generatedAt": "Feb 6, 2026')).toBe(true);
    expect(Object.keys(parsed)).toEqual([
      "generatedAt",
      "githubUser",
      "summary",
      "prMetrics",
      "insights",
      "goals",
      "monthlySummary",
      "commitActivity",
      "goalStatusOverview",
      "databaseRecords",
    ]);
    expect(parsed.githubUser).toBe("alice");
    expect(parsed.summary).toEqual({
      totalCommits: 20,
      activeCodingDays: 3,
      bestCommitDay: "2026-01-11",
      highestCommitsInOneDay: 12,
      totalGoals: 3,
      averageGoalProgress: 140 / 3,
    });
    expect(parsed.prMetrics).toEqual(SAMPLE.prData);
    expect(parsed.goals).toEqual(SAMPLE.goalsData);
    expect(parsed.commitActivity).toEqual(SAMPLE.contribData);
    expect(parsed.databaseRecords).toEqual(records);
  });

  it("uses null and unknown where there is no data", () => {
    const parsed = JSON.parse(buildJson(EMPTY, null));

    expect(parsed.githubUser).toBe("unknown");
    expect(parsed.summary.bestCommitDay).toBeNull();
    expect(parsed.prMetrics).toBeNull();
    expect(parsed.databaseRecords).toBeNull();
  });
});
