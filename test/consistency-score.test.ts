import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import {
  calculateConsistencyScore,
  isRecentlyActiveFromScore,
  type ConsistencyScoreResult,
} from "../src/lib/consistency-score";

// Helper: manually compute expected withoutRecent from the same formula
// used by isRecentlyActiveFromScore so tests are grounded in the actual logic.
function withoutRecent(data: ConsistencyScoreResult): number {
  const weeklyPoints = (data.weeklyConsistency / 100) * 40;
  const streakPoints = data.streakQuality * 30;
  const gapPoints = 20 - Math.min(20, data.longestGap / 7);
  return Math.round(
    Math.min(100, Math.max(0, weeklyPoints + streakPoints + gapPoints))
  );
}

function makeResult(
  overrides: Partial<ConsistencyScoreResult>
): ConsistencyScoreResult {
  return {
    score: 50,
    grade: "C",
    weeklyConsistency: 50,
    monthlyTrend: [],
    longestGap: 0,
    avgDailyCommits: 1,
    streakQuality: 0.5,
    improvementTip: "start",
    ...overrides,
  };
}

describe("isRecentlyActiveFromScore", () => {
  // The function: recentPoints are embedded in score. withoutRecent is computed
  // from weeklyConsistency, streakQuality, and longestGap (all embedded).
  // Returns true when score - withoutRecent >= 10.

  it("returns true when score is well above withoutRecent", () => {
    // weekly=50→20pts, streak=0.5→15pts, gap=0→20pts → withoutRecent=55
    // score=80 → recent=25 ≥ 10 → true
    const result = makeResult({
      score: 80,
      weeklyConsistency: 50,
      streakQuality: 0.5,
      longestGap: 0,
    });
    expect(withoutRecent(result)).toBe(55);
    expect(isRecentlyActiveFromScore(result)).toBe(true);
  });

  it("returns true when score - withoutRecent equals exactly 10", () => {
    // weekly=50→20pts, streak=0.5→15pts, gap=0→20pts → withoutRecent=55
    // score=65 → recent=10 ≥ 10 → true
    const result = makeResult({
      score: 65,
      weeklyConsistency: 50,
      streakQuality: 0.5,
      longestGap: 0,
    });
    expect(withoutRecent(result)).toBe(55);
    expect(isRecentlyActiveFromScore(result)).toBe(true);
  });

  it("returns false when score - withoutRecent is 9 (just below threshold)", () => {
    // withoutRecent=55, score=64 → recent=9 < 10 → false
    const result = makeResult({
      score: 64,
      weeklyConsistency: 50,
      streakQuality: 0.5,
      longestGap: 0,
    });
    expect(isRecentlyActiveFromScore(result)).toBe(false);
  });

  it("returns false when score - withoutRecent is 0 (no recent activity)", () => {
    // withoutRecent=55, score=55 → recent=0 < 10 → false
    const result = makeResult({
      score: 55,
      weeklyConsistency: 50,
      streakQuality: 0.5,
      longestGap: 0,
    });
    expect(isRecentlyActiveFromScore(result)).toBe(false);
  });

  it("returns false when recent activity points are negative (score below withoutRecent)", () => {
    // withoutRecent=55, score=40 → recent=-15 < 10 → false
    const result = makeResult({
      score: 40,
      weeklyConsistency: 50,
      streakQuality: 0.5,
      longestGap: 0,
    });
    expect(isRecentlyActiveFromScore(result)).toBe(false);
  });

  it("returns true when recent activity adds points at boundary with full weekly score", () => {
    // weekly=100→40pts, streak=0.667→20pts, gap=0→20pts → withoutRecent=80
    // score=100 → recent=20 ≥ 10 → true
    const result = makeResult({
      score: 100,
      weeklyConsistency: 100,
      streakQuality: 0.667,
      longestGap: 0,
    });
    expect(withoutRecent(result)).toBe(80);
    expect(isRecentlyActiveFromScore(result)).toBe(true);
  });

  it("returns false when all metrics are maxed (no room for recent points)", () => {
    // weekly=100→40pts, streak=1.0→30pts, gap=0→20pts → withoutRecent=90
    // score=90 → recent=0 < 10 → false
    const result = makeResult({
      score: 90,
      weeklyConsistency: 100,
      streakQuality: 1.0,
      longestGap: 0,
    });
    expect(withoutRecent(result)).toBe(90);
    expect(isRecentlyActiveFromScore(result)).toBe(false);
  });

  it("returns true when long gap reduces withoutRecent enough to make recent >= 10", () => {
    // weekly=0→0pts, streak=0→0pts, gap=140→20-20=0pts → withoutRecent=0
    // score=15 → recent=15 ≥ 10 → true
    const result = makeResult({
      score: 15,
      weeklyConsistency: 0,
      streakQuality: 0,
      longestGap: 140,
    });
    expect(withoutRecent(result)).toBe(0);
    expect(isRecentlyActiveFromScore(result)).toBe(true);
  });
});

describe("calculateConsistencyScore time zone handling", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["UTC", "2026-06-15", "2026-06-16"],
    ["Pacific/Kiritimati", "2026-07-01", "2026-07-02"],
    ["Pacific/Pago_Pago", "2026-06-30", "2026-07-01"],
  ])("ignores dates after the local day in %s", (zone, today, tomorrow) => {
    vi.useFakeTimers();
    vi.setSystemTime(
      new Date(zone === "UTC" ? "2026-06-15T12:00Z" : "2026-06-30T20:00Z")
    );
    const score = (dates: Set<string>) =>
      calculateConsistencyScore(dates, zone);
    expect(score(new Set([tomorrow]))).toEqual(score(new Set()));
    const history = ["2026-06-01", today];
    const mixed = new Set([tomorrow, ...history, "2027-01-01"]);
    const original = new Set(mixed);
    expect(score(mixed)).toEqual(score(new Set(history)));
    expect(mixed).toEqual(original);
  });

  // 2024-06-16T22:00Z is Monday 12:00 in Pacific/Kiritimati (UTC+14) and
  // Sunday 11:00 in Pacific/Pago_Pago (UTC-11). The server's own zone matches
  // at most one of them, so one case fails whenever "this week" is taken from
  // the server clock instead of the user's time zone.
  it("counts today's activity in the current week for a user ahead of the server", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-06-16T22:00:00Z"));
    const result = calculateConsistencyScore(
      new Set(["2024-06-17"]),
      "Pacific/Kiritimati"
    );
    expect(result.weeklyConsistency).toBe(8);
  });

  it("counts today's activity in the current week for a user behind the server", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-06-16T22:00:00Z"));
    const result = calculateConsistencyScore(
      new Set(["2024-06-16"]),
      "Pacific/Pago_Pago"
    );
    expect(result.weeklyConsistency).toBe(8);
  });

  it("builds the monthly trend from the user's current month", () => {
    vi.useFakeTimers();
    // 2024-06-30T20:00Z is already July 1 in Kiritimati.
    vi.setSystemTime(new Date("2024-06-30T20:00:00Z"));
    const kiritimati = calculateConsistencyScore(
      new Set(["2024-07-01"]),
      "Pacific/Kiritimati"
    );
    expect(kiritimati.monthlyTrend[5]).toEqual({
      month: "2024-07",
      activeDays: 1,
    });
    const pago = calculateConsistencyScore(
      new Set(["2024-06-30"]),
      "Pacific/Pago_Pago"
    );
    expect(pago.monthlyTrend[5]).toEqual({ month: "2024-06", activeDays: 1 });
  });
});

describe("calculateConsistencyScore gap since the last commit", () => {
  // Monday 2026-06-15 in UTC.
  const now = new Date("2026-06-15T12:00:00Z");
  const daysAgo = (...offsets: number[]) =>
    new Set(
      offsets.map((n) =>
        new Date(now.getTime() - n * 86_400_000).toISOString().slice(0, 10)
      )
    );
  const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives no points when there is no activity", () => {
    expect(calculateConsistencyScore(new Set()).score).toBe(0);
  });

  it("returns the tip as a tier the widget translates, not English text", () => {
    expect(calculateConsistencyScore(new Set()).improvementTip).toBe("start");
    const daily = calculateConsistencyScore(daysAgo(...range(0, 364)));
    expect(daily.score).toBeGreaterThanOrEqual(90);
    expect(daily.improvementTip).toBe("top");
  });

  it("sends months as yyyy-MM keys, oldest first", () => {
    expect(
      calculateConsistencyScore(new Set()).monthlyTrend.map((m) => m.month)
    ).toEqual([
      "2026-01",
      "2026-02",
      "2026-03",
      "2026-04",
      "2026-05",
      "2026-06",
    ]);
  });

  it("counts the days since a single commit", () => {
    expect(calculateConsistencyScore(daysAgo(60)).longestGap).toBe(59);
  });

  it("counts the days since the last commit after a run of activity", () => {
    const result = calculateConsistencyScore(daysAgo(...range(100, 364)));
    expect(result.longestGap).toBe(99);
  });

  it("keeps a daily committer at 100", () => {
    const result = calculateConsistencyScore(daysAgo(...range(0, 364)));
    expect(result.score).toBe(100);
    expect(result.longestGap).toBe(0);
  });

  it("does not count a commit yesterday as a gap", () => {
    const result = calculateConsistencyScore(daysAgo(...range(1, 364)));
    expect(result.longestGap).toBe(0);
  });

  it("measures the gap up to today in the user's time zone", () => {
    // 2026-06-15T12:00Z is already 2026-06-16 in Kiritimati (UTC+14).
    const result = calculateConsistencyScore(
      new Set(["2026-06-15"]),
      "Pacific/Kiritimati"
    );
    expect(result.longestGap).toBe(0);
  });
});
