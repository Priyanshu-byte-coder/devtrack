import { describe, it, expect } from "vitest";
import {
  analyzePatterns,
  computeTrends,
  formatTrendLabel,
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

    it("counts consistency days in the user's local calendar", () => {
      const metrics = createBaseMetrics();
      metrics.commits = [
        { date: "2026-11-16", count: 1 },
        { date: "2026-11-17", count: 1 },
        { date: "2026-12-16", count: 1 },
        { date: "2026-12-17", count: 1 },
      ];

      const insights = analyzePatterns(
        metrics,
        new Date("2026-12-15T20:00:00Z"),
        "Asia/Kolkata"
      );

      const consistency = insights.find((insight) => insight.id === "low-consistency");
      expect(consistency?.params).toEqual({ activeDays: 2 });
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
    // Span ends yesterday (Jun 15); Jun 16 is the partial local day.
    const now = new Date("2026-06-16T12:00:00Z");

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
          { date: "2026-06-14", count: 2 },
          { date: "2026-06-15", count: 4 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      // 2-day span: firstHalf = Jun 14 = 2, secondHalf = Jun 15 = 4
      // trendPercent = (4 - 2) / 2 * 100 = 100%
      const trend = computeTrends(metrics, now);
      expect(trend.direction).toBe("up");
      expect(trend.percentage).toBe(100);
    });

    it("should compute downward trend percentage correctly", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-06-14", count: 5 },
          { date: "2026-06-15", count: 1 },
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
              { date: "2026-06-14", count: base },
              { date: "2026-06-15", count },
            ],
            prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
            streak: { current: 0, longest: 0, activeDays: 0 },
            repos: [],
          },
          now
        );

      expect(trend(base - delta)).toEqual({ direction: "down", percentage, spanDays: 2 });
      expect(trend(base + delta)).toEqual({ direction: "up", percentage, spanDays: 2 });
    });

    it("flags a trend that starts from zero instead of reporting +0%", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-06-12", count: 0 },
          { date: "2026-06-13", count: 0 },
          { date: "2026-06-14", count: 4 },
          { date: "2026-06-15", count: 6 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(computeTrends(metrics, now)).toEqual({
        direction: "up",
        percentage: 0,
        fromZero: true,
        spanDays: 4,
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
        spanDays: 76,
      });
    });

    it("caps at 90 complete days when the source includes a 91st date", () => {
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
        spanDays: 90,
      });
    });

    it("includes represented local today when its date is ahead of UTC", () => {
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

      expect(trend).toEqual({ direction: "up", percentage: 0, spanDays: 58 });
    });

    it("reports steady activity over an odd number of days as stable", () => {
      const commits = Array.from({ length: 31 }, (_, index) => ({
        date: new Date(Date.UTC(2026, 4, 16 + index))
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
        spanDays: 31,
      });
    });

    it("reports a single day of activity as no trend", () => {
      const metrics: DeveloperMetrics = {
        commits: [{ date: "2026-06-15", count: 3 }],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };

      expect(computeTrends(metrics, now)).toEqual({
        direction: "up",
        percentage: 0,
        spanDays: 1,
      });
    });

    it("normalizes genuine increases and decreases by calendar days", () => {
      const makeMetrics = (firstCount: number, secondCount: number) => ({
        commits: Array.from({ length: 30 }, (_, index) => ({
          date: new Date(Date.UTC(2026, 4, 17 + index))
            .toISOString()
            .slice(0, 10),
          count: index < 15 ? firstCount : secondCount,
        })),
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      });

      expect(computeTrends(makeMetrics(1, 2), now)).toEqual({
        direction: "up",
        percentage: 100,
        spanDays: 30,
      });
      expect(computeTrends(makeMetrics(2, 1), now)).toEqual({
        direction: "down",
        percentage: 50,
        spanDays: 30,
      });
    });


    it.each([
      // Sparse equal activity must not phantom-decline on odd spans.
      [11, "2026-06-05"],
      [3, "2026-06-13"],
    ])("reports sparse equal activity over %i days as stable", (_days, start) => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: start, count: 1 },
          { date: "2026-06-15", count: 1 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(computeTrends(metrics, now)).toEqual({
        direction: "up",
        percentage: 0,
        spanDays: _days,
      });
    });

    it("counts trailing inactivity instead of hiding dormancy", () => {
      // 30 steady days ending May 6, then 40 silent days to Jun 15.
      const commits = Array.from({ length: 30 }, (_, index) => ({
        date: new Date(Date.UTC(2026, 3, 7 + index)).toISOString().slice(0, 10),
        count: 1,
      }));
      const metrics: DeveloperMetrics = {
        commits,
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(computeTrends(metrics, now)).toEqual({
        direction: "down",
        percentage: 100,
        spanDays: 70,
      });
    });

    it("caps the span at 90 days so old history cannot dilute recent change", () => {
      const commits = [
        { date: "2025-01-01", count: 1000 },
        ...Array.from({ length: 90 }, (_, index) => ({
          date: new Date(Date.UTC(2026, 2, 18 + index))
            .toISOString()
            .slice(0, 10),
          count: 1,
        })),
      ];
      const metrics: DeveloperMetrics = {
        commits,
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(computeTrends(metrics, now)).toEqual({
        direction: "up",
        percentage: 0,
        spanDays: 90,
      });
    });

    it("reports toZero as a 100% drop", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-06-12", count: 4 },
          { date: "2026-06-13", count: 6 },
          { date: "2026-06-14", count: 0 },
          { date: "2026-06-15", count: 0 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(computeTrends(metrics, now)).toEqual({
        direction: "down",
        percentage: 100,
        spanDays: 4,
      });
    });

    it("ignores future, invalid, and non-finite entries and handles unsorted duplicates", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-06-15", count: 2 },
          { date: "2026-06-17", count: 100 },
          { date: "2026-02-31", count: 100 },
          { date: "2026-06-14", count: Number.NaN },
          { date: "2026-06-14", count: -5 },
          { date: "2026-06-14", count: 1 },
          { date: "2026-06-14", count: 1 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(computeTrends(metrics, now)).toEqual({
        direction: "up",
        percentage: 0,
        spanDays: 2,
      });
      expect(
        computeTrends(
          { ...metrics, commits: [{ date: "2026-06-17", count: 5 }] },
          now
        )
      ).toEqual({ direction: "up", percentage: 0, spanDays: 0 });
    });

    it("does not phantom-decline in the morning before today's activity", () => {
      // Steady through yesterday; partial today (Jun 16) has no entry yet.
      const commits = Array.from({ length: 14 }, (_, index) => ({
        date: new Date(Date.UTC(2026, 5, 2 + index)).toISOString().slice(0, 10),
        count: 1,
      }));
      const metrics: DeveloperMetrics = {
        commits,
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(
        computeTrends(metrics, new Date("2026-06-16T01:00:00Z"))
      ).toEqual({ direction: "up", percentage: 0, spanDays: 14 });
    });

    it("zero-padded represented days can report fromZero, sparse cannot", () => {
      const base = {
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      // Explicit zero padding represents Mar 18-Jun 15; activity only recent.
      const padded = Array.from({ length: 90 }, (_, index) => ({
        date: new Date(Date.UTC(2026, 2, 18 + index)).toISOString().slice(0, 10),
        count: index >= 80 ? 1 : 0,
      }));
      expect(computeTrends({ ...base, commits: padded }, now)).toEqual({
        direction: "up",
        percentage: 0,
        fromZero: true,
        spanDays: 90,
      });
      // Same activity sparse: span starts at first active day, no fromZero.
      expect(
        computeTrends({ ...base, commits: padded.filter((d) => d.count > 0) }, now)
      ).toEqual({ direction: "up", percentage: 0, spanDays: 10 });
    });

    it("does not flag fromZero when both periods are empty", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-06-14", count: 0 },
          { date: "2026-06-15", count: 0 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(computeTrends(metrics, now)).toEqual({
        direction: "up",
        percentage: 0,
        spanDays: 2,
      });
    });
    it("does not let a zero-padded partial today phantom-decline", () => {
      const base = {
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      const steady = Array.from({ length: 14 }, (_, index) => ({
        date: new Date(Date.UTC(2026, 5, 2 + index)).toISOString().slice(0, 10),
        count: 1,
      }));
      // Today (Jun 16) zero-padded count 0 must not extend the span.
      expect(
        computeTrends(
          { ...base, commits: [...steady, { date: "2026-06-16", count: 0 }] },
          now
        )
      ).toEqual({ direction: "up", percentage: 0, spanDays: 14 });
      // Only a zero today: nothing represented in window.
      expect(
        computeTrends({ ...base, commits: [{ date: "2026-06-16", count: 0 }] }, now)
      ).toEqual({ direction: "up", percentage: 0, spanDays: 0 });
    });

    it("returns spanDays 0 when all activity is older than the 90-day cap", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-01-01", count: 5 },
          { date: "2026-01-02", count: 5 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(computeTrends(metrics, now)).toEqual({
        direction: "up",
        percentage: 0,
        spanDays: 0,
      });
    });

    it("guards invalid now and falls back on invalid timeZone", () => {
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-06-14", count: 2 },
          { date: "2026-06-15", count: 2 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(computeTrends(metrics, new Date(Number.NaN))).toEqual({
        direction: "up",
        percentage: 0,
        spanDays: 0,
      });
      expect(computeTrends(metrics, now, "Not/AZone")).toEqual({
        direction: "up",
        percentage: 0,
        spanDays: 2,
      });
    });

    it("keeps calendar spans integral across a DST transition", () => {
      // America/New_York springs forward 2026-03-08; local today Mar 9,
      // span Mar 7-8 is exactly 2 calendar days despite the 23-hour day.
      const metrics: DeveloperMetrics = {
        commits: [
          { date: "2026-03-07", count: 2 },
          { date: "2026-03-08", count: 2 },
        ],
        prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
        streak: { current: 0, longest: 0, activeDays: 0 },
        repos: [],
      };
      expect(
        computeTrends(
          metrics,
          new Date("2026-03-09T16:00:00Z"),
          "America/New_York"
        )
      ).toEqual({ direction: "up", percentage: 0, spanDays: 2 });
    });

    it("formats labels without -0% or over 0/1 days", () => {
      expect(formatTrendLabel({ direction: "up", percentage: 0, spanDays: 0 })).toBe(
        "no trend yet"
      );
      expect(formatTrendLabel({ direction: "up", percentage: 0, spanDays: 1 })).toBe(
        "no trend yet"
      );
      expect(
        formatTrendLabel({ direction: "down", percentage: 0, spanDays: 14 })
      ).toBe("+0% over 14 days");
      expect(
        formatTrendLabel({ direction: "down", percentage: 20, spanDays: 14 })
      ).toBe("-20% over 14 days");
      expect(
        formatTrendLabel({
          direction: "up",
          percentage: 0,
          fromZero: true,
          spanDays: 14,
        })
      ).toBe("up from zero commits over 14 days");
    });

  });
});
