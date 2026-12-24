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

    it.each([
      ["2026-12-15T18:29:59Z", 1],
      ["2026-12-15T18:30:00Z", 2],
      ["2026-12-16T18:30:00Z", 2],
    ])(
      "counts active days across Kolkata midnight at %s",
      (instant, activeDays) => {
        const metrics = createBaseMetrics();
        metrics.commits = [
          // Nov 17 is still inside the 30-day window on Dec 16.
          { date: "2026-11-17", count: 1 },
          { date: "2026-12-16", count: 1 },
          { date: "2026-12-17", count: 1 },
        ];

        const insights = analyzePatterns(
          metrics,
          new Date(instant),
          "Asia/Kolkata"
        );
        const consistency = insights.find(
          (insight) => insight.id === "low-consistency"
        );
        expect(consistency?.params).toEqual({ activeDays });
      }
    );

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

    it("describes fast-prs using the median merge time without attributing a cause", () => {
      const metrics = createBaseMetrics();
      metrics.prs = { merged: 3, open: 0, avgMergeTimeDays: 0.5 };

      const insights = analyzePatterns(metrics);
      const fastPrs = insights.find((i) => i.id === "fast-prs");
      expect(fastPrs).toBeDefined();
      expect(fastPrs?.severity).toBe("positive");
      expect(fastPrs?.description).toBe(
        "Your PRs have a median merge time under 2 days."
      );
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

    it("returns the values each insight's translation needs", () => {
      const metrics = createBaseMetrics();
      metrics.commits = [{ date: "2026-05-01", count: 19 }];
      metrics.repos = [
        { name: "devtrack", commits: 92 },
        { name: "other", commits: 8 },
      ];
      metrics.prs.avgMergeTimeDays = 1;
      metrics.streak.current = 9;

      const params = Object.fromEntries(
        analyzePatterns(metrics, new Date("2026-05-10")).map((i) => [
          i.id,
          i.params,
        ])
      );
      expect(params).toEqual({
        "large-commits": { avg: 19 },
        "low-consistency": { activeDays: 1 },
        "repo-concentration": { percent: 92, repo: "devtrack" },
        "fast-prs": {},
        "streak-milestone": { days: 9 },
      });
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
      // split is May 1: firstHalf = May 1 = 2, secondHalf = May 2 = 4
      // trendPercent = (4 - 2) / 2 * 100 = 100%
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
      // firstHalf = 5, secondHalf = 1
      // trendPercent = (1 - 5) / 5 * 100 = -80%
      const trend = computeTrends(metrics, now);
      expect(trend.direction).toBe("down");
      expect(trend.percentage).toBe(80);
    });

    it.each([
      [8, 1, 13],
      [200, 1, 1],
      [40, 23, 58], // 23 / 40 * 100 falls just short of 57.5.
    ])("rounds %i ± %i commits symmetrically", (base, delta, percentage) => {
      const trend = (count: number) =>
        computeTrends(
          {
            commits: [
              { date: "2026-05-01", count: base },
              { date: "2026-05-02", count },
            ],
            prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
            streak: { current: 0, longest: 0, activeDays: 0 },
            repos: [],
          },
          now
        );

      expect(trend(base - delta)).toEqual({ direction: "down", percentage });
      expect(trend(base + delta)).toEqual({ direction: "up", percentage });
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
      // 20 coding days in April, before the split
      for (let day = 1; day <= 20; day++) {
        commits.push({
          date: `2026-04-${String(day).padStart(2, "0")}`,
          count: 1,
        });
      }
      // and only 2 after it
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

      // 20 commits, then 2: a 90% drop. Splitting the entries in half said 0%.
      expect(computeTrends(metrics, now)).toEqual({
        direction: "down",
        percentage: 90,
      });
    });

    it("compares two 45-day periods when the source includes a 91st date", () => {
      const commits = Array.from({ length: 91 }, (_, daysAgo) => ({
        date: new Date(now.getTime() - daysAgo * 86_400_000)
          .toISOString()
          .slice(0, 10),
        count: 1,
      }));
      const metrics: DeveloperMetrics = {
        commits,
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };

      expect(computeTrends(metrics, now)).toEqual({
        direction: "up",
        percentage: 0,
      });
    });

    it("includes today's local commits when their date is ahead of UTC", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-10-20", count: 1 },
          { date: "2026-12-16", count: 1 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };

      const trend = computeTrends(
        metrics,
        new Date("2026-12-15T20:00:00Z"),
        "Asia/Kolkata"
      );

      expect(trend).toEqual({ direction: "up", percentage: 0 });
    });

    it("keeps the 45-day windows on local dates when daylight saving ends", () => {
      // 23:30 on Nov 1 in Los Angeles. Subtracting 45 full days from the
      // instant lands on Sep 18 at 00:30, but the calendar split is Sep 17.
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-08-03", count: 20 }, // outside the 90 days
          { date: "2026-08-04", count: 1 },
          { date: "2026-09-17", count: 3 },
          { date: "2026-09-18", count: 2 },
          { date: "2026-11-01", count: 4 },
          { date: "2026-11-02", count: 10 }, // tomorrow locally
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };

      const trend = computeTrends(
        metrics,
        new Date("2026-11-02T07:30:00Z"),
        "America/Los_Angeles"
      );

      // Aug 4–Sep 17 has 4 commits and Sep 18–Nov 1 has 6.
      expect(trend).toEqual({ direction: "up", percentage: 50 });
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
  });
});
