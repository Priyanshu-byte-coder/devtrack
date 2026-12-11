// @vitest-environment node
import { describe, expect, it } from "vitest";
import { analyzePatterns, computeTrends } from "../../../src/lib/ai-mentor";
import {
  NO_TOP_REPO,
  weeklyProductivityPrompt,
} from "../../../src/lib/ai-prompts";
import { buildMentorPromptParams, MENTOR_CASES, MENTOR_NOW } from "./cases";

describe("ai-insights mentor pipeline (offline)", () => {
  it.each(MENTOR_CASES)(
    "analyzes patterns, trends, and builds prompt for: $name",
    ({ metrics }) => {
      const insights = analyzePatterns(metrics, MENTOR_NOW);
      const params = buildMentorPromptParams(metrics, MENTOR_NOW);
      const prompt = weeklyProductivityPrompt(params);

      expect(Array.isArray(insights)).toBe(true);
      expect(prompt).toContain(`Total commits (90d): ${params.totalCommits}`);
      expect(prompt).toContain(
        `Active coding days (90d): ${params.activeDays}`
      );
      expect(prompt).toContain(
        `Top repository: ${params.topRepoName ?? NO_TOP_REPO}`
      );
      expect(prompt).not.toContain("Top repository: unknown");
      expect(prompt).toContain(
        `Activity trend (commits, last 45 days vs the 45 days before): ${params.trendLabel}`
      );

      if (metrics.prs.merged === 0) {
        expect(prompt).toContain("Median PR merge time (30d): no PRs merged");
      } else {
        expect(prompt).toContain(
          `Median PR merge time (30d): ${metrics.prs.avgMergeTimeDays.toFixed(1)} days`
        );
      }
    }
  );

  it("marks new activity from zero prior commits as fromZero", () => {
    const newCase = MENTOR_CASES.find(
      (c) => c.name === "new activity from zero prior commits"
    )!;
    const trend = computeTrends(newCase.metrics, MENTOR_NOW);
    expect(trend).toEqual({ direction: "up", percentage: 0, fromZero: true });
  });

  it("appends language instructions for non-English UI locales", () => {
    const prompt = weeklyProductivityPrompt({
      activeDays: 5,
      currentStreak: 3,
      totalCommits: 12,
      prsMerged: 1,
      prsOpen: 0,
      medianMergeTimeDays: 1.0,
      topRepoName: "devtrack",
      trendLabel: "+20%",
      locale: "es",
    });
    expect(prompt).toContain("Spanish");
  });
});
