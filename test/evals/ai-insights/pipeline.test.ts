// @vitest-environment node
import { describe, expect, it } from "vitest";
import { analyzePatterns, computeTrends } from "../../../src/lib/ai-mentor";
import { weeklyProductivityPrompt } from "../../../src/lib/ai-prompts";
import { MENTOR_CASES, MENTOR_NOW } from "./cases";

describe("ai-insights mentor pipeline (offline)", () => {
  it.each(MENTOR_CASES)(
    "analyzes patterns, trends, and builds prompt for: $name",
    ({ metrics }) => {
      const insights = analyzePatterns(metrics, MENTOR_NOW);
      const trend = computeTrends(metrics, MENTOR_NOW);
      const topRepoName = metrics.repos[0]?.name ?? "unknown";
      const totalCommits = metrics.commits.reduce((s, d) => s + d.count, 0);
      const trendLabel = trend.fromZero
        ? "up from zero commits"
        : trend.direction === "up"
          ? `+${trend.percentage}%`
          : `-${trend.percentage}%`;

      const prompt = weeklyProductivityPrompt({
        activeDays: metrics.streak.activeDays,
        currentStreak: metrics.streak.current,
        totalCommits,
        prsMerged: metrics.prs.merged,
        prsOpen: metrics.prs.open,
        medianMergeTimeDays:
          metrics.prs.merged > 0 ? metrics.prs.avgMergeTimeDays : null,
        topRepoName,
        trendLabel,
      });

      expect(Array.isArray(insights)).toBe(true);
      expect(prompt).toContain(`Total commits (90d): ${totalCommits}`);
      expect(prompt).toContain(`Top repository: ${topRepoName}`);
      expect(prompt).toContain(`Activity trend: ${trendLabel}`);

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
