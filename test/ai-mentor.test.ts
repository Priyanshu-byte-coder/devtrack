import { describe, it, expect } from "vitest";
import {
  analyzePatterns,
  computeTrends,
  DeveloperMetrics,
} from "../src/lib/ai-mentor";

describe("ai-mentor utility functions", () => {
  describe("analyzePatterns", () => {
    const createBaseMetrics = (): DeveloperMetrics => ({
      commits: [
        { date: "2026-05-01", count: 2 },
        { date: "2026-05-02", count: 3 },
      ],
      prs: {
        merged: 5,
        open: 1,
        avgMergeTimeDays: 5,
      },
      streak: {
        current: 3,
        longest: 5,
        activeDays: 2,
      },
      repos: [{ name: "repo-a", commits: 5 }],
    });

    it("should return empty insights with default base metrics", () => {
      const metrics = createBaseMetrics();
      const insights = analyzePatterns(metrics);
      // Average commits = 5 / 2 = 2.5 (<= 8)
      // Active days last 30 = 2 (< 10) -> warning: low-consistency
      // Top repo concentration = 100% -> repo-concentration
      // avgMergeTimeDays = 5 (>= 2)
      // streak.current = 3 (< 7)
      expect(insights.some((i) => i.id === "low-consistency")).toBe(true);
      expect(insights.some((i) => i.id === "repo-concentration")).toBe(true);
      expect(insights.some((i) => i.id === "large-commits")).toBe(false);
      expect(insights.some((i) => i.id === "fast-prs")).toBe(false);
      expect(insights.some((i) => i.id === "streak-milestone")).toBe(false);
    });

    it("reports commit frequency using days with commits in the same series", () => {
      const metrics = createBaseMetrics();
      metrics.commits = [
        { date: "2026-05-01", count: 18 },
        { date: "2026-05-02", count: 0 },
      ];
      metrics.streak.activeDays = 45;

      const insights = analyzePatterns(metrics);
      const largeCommits = insights.find((i) => i.id === "large-commits");
      expect(largeCommits?.description).toBe(
        "On days you commit, you average 18.0 commits."
      );
      expect(largeCommits?.severity).toBe("neutral");
      expect(largeCommits?.type).toBe("recommendation");
    });

    it("should trigger high-consistency insight when active days last 30 >= 20", () => {
      const metrics = createBaseMetrics();
      const commits: { date: string; count: number }[] = [];
      for (let i = 1; i <= 30; i++) {
        const day = String(i).padStart(2, "0");
        commits.push({ date: `2026-05-${day}`, count: i <= 22 ? 1 : 0 });
      }
      metrics.commits = commits;
      metrics.streak.activeDays = 22;

      const insights = analyzePatterns(
        metrics,
        new Date("2026-05-30T12:00:00Z")
      );
      expect(insights.some((i) => i.id === "high-consistency")).toBe(true);
      expect(insights.some((i) => i.id === "low-consistency")).toBe(false);
    });

    it("counts active days in the last 30 calendar days, not the last 30 entries", () => {
      // The contributions API only returns days that had commits. 30 active
      // days spread every third day over 90 days is ~10 in the last 30.
      const metrics = createBaseMetrics();
      const now = new Date("2026-05-30T12:00:00Z");
      metrics.commits = Array.from({ length: 30 }, (_, i) => ({
        date: new Date(now.getTime() - (87 - i * 3) * 86_400_000)
          .toISOString()
          .slice(0, 10),
        count: 1,
      }));
      metrics.streak.activeDays = 30;

      const insights = analyzePatterns(metrics, now);
      expect(insights.some((i) => i.id === "high-consistency")).toBe(false);
      expect(insights.find((i) => i.id === "low-consistency")).toBeUndefined();
    });

    it("warns about low consistency when the user hasn't committed in the last 30 days", () => {
      const metrics = createBaseMetrics();
      metrics.commits = Array.from({ length: 25 }, (_, i) => ({
        date: `2026-03-${String(i + 1).padStart(2, "0")}`,
        count: 1,
      }));
      metrics.streak.activeDays = 25;

      const insights = analyzePatterns(
        metrics,
        new Date("2026-05-30T12:00:00Z")
      );
      const low = insights.find((i) => i.id === "low-consistency");
      expect(low?.description).toContain("Only 0 active days");
      expect(insights.some((i) => i.id === "high-consistency")).toBe(false);
    });

    it("should trigger repo-concentration when concentration is > 80%", () => {
      const metrics = createBaseMetrics();
      metrics.repos = [
        { name: "repo-a", commits: 90 },
        { name: "repo-b", commits: 10 },
      ];

      const insights = analyzePatterns(metrics);
      expect(insights.some((i) => i.id === "repo-concentration")).toBe(true);
    });

    it("should not trigger repo-concentration when concentration <= 80%", () => {
      const metrics = createBaseMetrics();
      metrics.repos = [
        { name: "repo-a", commits: 50 },
        { name: "repo-b", commits: 50 },
      ];

      const insights = analyzePatterns(metrics);
      expect(insights.some((i) => i.id === "repo-concentration")).toBe(false);
    });

    it("should trigger fast-prs when avgMergeTimeDays < 2", () => {
      const metrics = createBaseMetrics();
      metrics.prs.avgMergeTimeDays = 1.5;

      const insights = analyzePatterns(metrics);
      const fastPrs = insights.find((i) => i.id === "fast-prs");
      expect(fastPrs).toBeDefined();
      expect(fastPrs?.severity).toBe("positive");
    });

    it("should trigger streak-milestone when current streak >= 7", () => {
      const metrics = createBaseMetrics();
      metrics.streak.current = 10;

      const insights = analyzePatterns(metrics);
      const streak = insights.find((i) => i.id === "streak-milestone");
      expect(streak).toBeDefined();
      expect(streak?.title).toContain("10-day coding streak");
    });
  });

  describe("computeTrends", () => {
    it("should return upward trend with zero percentage for empty commits list", () => {
      const metrics: DeveloperMetrics = {
        commits: [],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      const trend = computeTrends(metrics);
      expect(trend.direction).toBe("up");
      expect(trend.percentage).toBe(0);
    });

    it("should compute upward trend percentage correctly", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-05-01", count: 2 },
          { date: "2026-05-02", count: 4 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      // mid = 1, firstHalf = commits[0].count = 2, secondHalf = commits[1].count = 4
      // trendPercent = (4 - 2) / 2 * 100 = 100%
      const trend = computeTrends(metrics, new Date("2026-05-02T12:00:00Z"), 2);
      expect(trend.direction).toBe("up");
      expect(trend.percentage).toBe(100);
    });

    it("should compute downward trend percentage correctly", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-05-01", count: 5 },
          { date: "2026-05-02", count: 1 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      // firstHalf = 5, secondHalf = 1
      // trendPercent = (1 - 5) / 5 * 100 = -80%
      const trend = computeTrends(metrics, new Date("2026-05-02T12:00:00Z"), 2);
      expect(trend.direction).toBe("down");
      expect(trend.percentage).toBe(80);
    });
    it("flags a trend that starts from zero instead of reporting +0%", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-05-01", count: 0 },
          { date: "2026-05-02", count: 0 },
          { date: "2026-05-03", count: 4 },
          { date: "2026-05-04", count: 6 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(
        computeTrends(metrics, new Date("2026-05-04T12:00:00Z"), 4)
      ).toEqual({
        direction: "up",
        percentage: 0,
        fromZero: true,
      });
    });

    it("does not flag fromZero when both periods are empty", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-05-01", count: 0 },
          { date: "2026-05-02", count: 0 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(computeTrends(metrics).fromZero).toBeUndefined();
    });

    it("splits sparse commits by calendar date halves rather than array length", () => {
      const now = new Date("2026-06-30T12:00:00Z");
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-04-20", count: 5 }, // prior 45-day half
          { date: "2026-06-25", count: 2 }, // recent 45-day half
          { date: "2026-06-26", count: 2 },
          { date: "2026-06-27", count: 2 },
          { date: "2026-06-28", count: 2 },
          { date: "2026-06-29", count: 2 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      // Prior 45d = 5, recent 45d = 10 -> +100% up (array midpoint would have miscounted)
      expect(computeTrends(metrics, now)).toEqual({
        direction: "up",
        percentage: 100,
      });
    });

    it("flags fromZero when prior 45 calendar days had zero commits", () => {
      const now = new Date("2026-06-30T12:00:00Z");
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-06-28", count: 3 },
          { date: "2026-06-29", count: 4 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(computeTrends(metrics, now)).toEqual({
        direction: "up",
        percentage: 0,
        fromZero: true,
      });
    });
  });
});
