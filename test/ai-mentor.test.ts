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

    it("should detect repo-concentration even when repos array is unsorted", () => {
      const metrics = createBaseMetrics();
      metrics.repos = [
        { name: "repo-small", commits: 5 },
        { name: "repo-dominant", commits: 95 },
      ];

      const insights = analyzePatterns(metrics);
      const concentrationInsight = insights.find(
        (i) => i.id === "repo-concentration"
      );
      expect(concentrationInsight).toBeDefined();
      expect(concentrationInsight?.description).toContain("repo-dominant");
      expect(concentrationInsight?.description).toContain("95%");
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

    it("should trigger fast-prs when PRs merge in under 30 minutes (median rounds to 0)", () => {
      const metrics = createBaseMetrics();
      metrics.prs.avgMergeTimeDays = 0;

      const insights = analyzePatterns(metrics);
      expect(insights.some((i) => i.id === "fast-prs")).toBe(true);
    });

    it("should not trigger fast-prs when no PRs were merged", () => {
      const metrics = createBaseMetrics();
      metrics.prs.merged = 0;
      metrics.prs.avgMergeTimeDays = 0;

      const insights = analyzePatterns(metrics);
      expect(insights.some((i) => i.id === "fast-prs")).toBe(false);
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
    // 45 days after May 1, so the trend splits at May 1
    const now = new Date("2026-06-15T12:00:00Z");

    it("should return upward trend with zero percentage for empty commits list", () => {
      const metrics: DeveloperMetrics = {
        commits: [],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      const trend = computeTrends(metrics, now);
      expect(trend.direction).toBe("up");
      expect(trend.percentage).toBe(0);
    });

    it("should return 0% upward trend when both halves have zero commits", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-05-01", count: 0 },
          { date: "2026-05-02", count: 0 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      const trend = computeTrends(metrics, now);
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
      const trend = computeTrends(metrics, now);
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
      const trend = computeTrends(metrics, now);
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
      expect(computeTrends(metrics, now)).toEqual({
        direction: "up",
        percentage: 0,
        fromZero: true,
      });
    });

    it("splits the 90 days by date, not by entries", () => {
      const commits: { date: string; count: number }[] = [];
      for (let day = 1; day <= 20; day++) {
        commits.push({
          date: `2026-04-${String(day).padStart(2, "0")}`,
          count: 1,
        });
      }
      commits.push(
        { date: "2026-06-10", count: 1 },
        { date: "2026-06-14", count: 1 }
      );
      const metrics: DeveloperMetrics = {
        commits,
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };

      expect(computeTrends(metrics, now)).toEqual({
        direction: "down",
        percentage: 90,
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
      expect(computeTrends(metrics, now).fromZero).toBeUndefined();
    });
  });
});
