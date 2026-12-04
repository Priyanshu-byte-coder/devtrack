import { describe, it, expect } from "vitest";
import {
  weeklyProductivityPrompt,
  personalityReportPrompt,
  WEEKLY_INSIGHT_SYSTEM_PROMPT,
  PERSONALITY_SYSTEM_PROMPT,
} from "@/lib/ai-prompts";

describe("weeklyProductivityPrompt", () => {
  const base = {
    activeDays: 5,
    currentStreak: 7,
    totalCommits: 42,
    prsMerged: 3,
    prsOpen: 1,
    avgMergeTimeDays: 2.5,
    topRepoName: "devtrack",
    trendLabel: "+15%",
  };

  it("returns a fixed system instruction and a JSON data message", () => {
    const { system, data } = weeklyProductivityPrompt(base);

    // Instructions are trusted and constant — never built from user input.
    expect(system).toBe(WEEKLY_INSIGHT_SYSTEM_PROMPT);
    expect(system).toContain("3-sentence weekly summary");

    // Metrics travel as valid JSON in a separate message.
    const parsed = JSON.parse(data);
    expect(parsed).toMatchObject({
      activeCodingDays: 5,
      currentStreakDays: 7,
      totalCommits90d: 42,
      prsMerged: 3,
      prsOpen: 1,
      avgPrMergeTimeDays: 2.5,
      topRepository: "devtrack",
      activityTrendVsPriorPeriod: "+15%",
    });
  });

  it("handles zero values", () => {
    const { data } = weeklyProductivityPrompt({
      ...base,
      activeDays: 0,
      currentStreak: 0,
      totalCommits: 0,
      prsMerged: 0,
      prsOpen: 0,
    });
    const parsed = JSON.parse(data);
    expect(parsed.activeCodingDays).toBe(0);
    expect(parsed.totalCommits90d).toBe(0);
  });

  it("rounds the average merge time to one decimal", () => {
    const { data } = weeklyProductivityPrompt({ ...base, avgMergeTimeDays: 2.456 });
    expect(JSON.parse(data).avgPrMergeTimeDays).toBe(2.5);
  });
});

describe("personalityReportPrompt", () => {
  const base = {
    workingStyle: "balanced",
    commitPattern: "steady",
    collaborationStyle: "team player",
    perfectionismScore: 50,
    nightCommitPct: 20,
    morningCommitPct: 30,
    totalCommits: 100,
    activeDays: 40,
    longestStreak: 10,
    prsMerged: 5,
    avgMergeTimeDays: 1.5,
    topRepoName: "devtrack",
    repoCount: 3,
  };

  it("returns a fixed system instruction and a JSON data message", () => {
    const { system, data } = personalityReportPrompt(base);

    expect(system).toBe(PERSONALITY_SYSTEM_PROMPT);
    expect(system).toContain("Respond with ONLY valid JSON");

    const parsed = JSON.parse(data);
    expect(parsed).toMatchObject({
      workingStyle: "balanced",
      commitPattern: "steady",
      collaborationStyle: "team player",
      perfectionismScore: 50,
      topRepository: "devtrack",
      repoCount: 3,
    });
  });
});
