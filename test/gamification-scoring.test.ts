import { describe, expect, it } from "vitest";
import {
  absoluteProgress,
  levelFromXp,
  percentile,
  relativeWeight,
  scoreCohort,
  scoreInCohort,
  SELF_MERGED_PR_CREDIT,
  TIER_THRESHOLDS,
  TIERS,
  tierForScore,
  xpForLevel,
  xpFromTotals,
  type ActivityStats,
} from "@/lib/gamification/scoring";

const idle: ActivityStats = {
  activeDays: 0,
  streak: 0,
  commits: 0,
  prs: 0,
  reviews: 0,
  repos: 0,
};
const steady: ActivityStats = {
  activeDays: 6,
  streak: 6,
  commits: 30,
  prs: 6,
  reviews: 4,
  repos: 4,
};
const maxed: ActivityStats = {
  activeDays: 7,
  streak: 30,
  commits: 500,
  prs: 50,
  reviews: 50,
  repos: 20,
};

describe("scoreCohort", () => {
  it("keeps every score within 0..1000", () => {
    const scores = scoreCohort([idle, steady, maxed], "week");
    for (const s of scores) {
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(1000);
    }
  });

  it("gives an idle user 0 and a saturated lone user 1000", () => {
    expect(scoreCohort([idle], "week")).toEqual([0]);
    expect(scoreCohort([maxed], "week")).toEqual([1000]);
  });

  it("orders more active users higher", () => {
    const [a, b, c] = scoreCohort([idle, steady, maxed], "week");
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  });

  it("returns scores in input order", () => {
    const forward = scoreCohort([idle, maxed], "week");
    const reversed = scoreCohort([maxed, idle], "week");
    expect(forward).toEqual([...reversed].reverse());
  });

  it("makes commit spam pay less and less", () => {
    const withCommits = (commits: number) =>
      scoreCohort([{ ...idle, commits }], "month")[0];
    const first10 = withCommits(10) - withCommits(0);
    const next10 = withCommits(20) - withCommits(10);
    const after100 = withCommits(110) - withCommits(100);
    expect(first10).toBeGreaterThan(next10);
    expect(next10).toBeGreaterThan(after100);
  });

  it("caps any single signal: 10,000 commits alone stays far from the top", () => {
    const spammer = { ...idle, commits: 10_000 };
    // Volume is a quarter of the score; nothing else is earned.
    expect(scoreCohort([spammer], "week")[0]).toBe(250);
  });

  it("rewards a balanced contributor over a commit-only one with more commits", () => {
    const balanced = {
      activeDays: 5,
      streak: 5,
      commits: 20,
      prs: 4,
      reviews: 2,
      repos: 3,
    };
    const commitOnly = { ...idle, commits: 200, activeDays: 2, streak: 1 };
    const [b, c] = scoreCohort([balanced, commitOnly], "week");
    expect(b).toBeGreaterThan(c);
  });

  it("treats bad inputs as zero rather than producing NaN", () => {
    const broken = { ...idle, commits: Number.NaN, prs: -5, repos: Infinity };
    expect(scoreCohort([broken], "week")).toEqual([0]);
  });

  it("scales targets by period: the same week of work scores lower on the all-time board", () => {
    expect(scoreCohort([steady], "week")[0]).toBeGreaterThan(
      scoreCohort([steady], "all")[0]
    );
  });
});

describe("merged PRs in impact", () => {
  // One player per cohort, so only the absolute half of the score counts.
  const score = (stats: ActivityStats) => scoreCohort([stats], "week")[0];

  it("counts merged PRs in place of opened ones when they're known", () => {
    const opened8 = { ...idle, prs: 8 };
    expect(score({ ...opened8, mergedPrs: 0, selfMergedPrs: 0 })).toBe(0);
    expect(score({ ...opened8, mergedPrs: 3, selfMergedPrs: 0 })).toBe(
      score({ ...idle, prs: 3 })
    );
  });

  it("counts a self-merged PR at SELF_MERGED_PR_CREDIT", () => {
    expect(score({ ...idle, prs: 8, mergedPrs: 0, selfMergedPrs: 8 })).toBe(
      score({ ...idle, prs: 8 * SELF_MERGED_PR_CREDIT })
    );
    expect(
      score({ ...idle, prs: 4, mergedPrs: 0, selfMergedPrs: 4 })
    ).toBeLessThan(score({ ...idle, prs: 4, mergedPrs: 4, selfMergedPrs: 0 }));
  });

  it("falls back to opened PRs when merged counts are missing", () => {
    expect(score({ ...idle, prs: 5 })).toBe(
      score({ ...idle, prs: 5, mergedPrs: 5, selfMergedPrs: 0 })
    );
  });
});

describe("relative weighting", () => {
  it("ignores percentile for a lone user and caps it at half", () => {
    expect(relativeWeight(1)).toBe(0);
    expect(relativeWeight(2)).toBeGreaterThan(0);
    expect(relativeWeight(21)).toBe(0.5);
    expect(relativeWeight(500)).toBe(0.5);
  });

  it("computes percentile with ties counted as half", () => {
    expect(percentile(5, [1, 5, 9])).toBe(0.5);
    expect(percentile(9, [1, 5, 9])).toBe(1);
    expect(percentile(1, [1, 5, 9])).toBe(0);
    expect(percentile(3, [3, 3, 3])).toBe(0.5);
  });

  it("log progress saturates at the target", () => {
    expect(absoluteProgress(0, 10)).toBe(0);
    expect(absoluteProgress(10, 10)).toBe(1);
    expect(absoluteProgress(1000, 10)).toBe(1);
    expect(absoluteProgress(5, 0)).toBe(0);
  });
});

describe("idle users in larger cohorts", () => {
  const idleWithMerged: ActivityStats = {
    ...idle,
    mergedPrs: 0,
    selfMergedPrs: 0,
  };
  const actives: ActivityStats[] = [
    { activeDays: 5, streak: 5, commits: 30, prs: 3, reviews: 2, repos: 3 },
    { activeDays: 3, streak: 2, commits: 12, prs: 1, reviews: 0, repos: 1 },
    { activeDays: 6, streak: 4, commits: 20, prs: 2, reviews: 5, repos: 2 },
  ];
  const idleCohort = (n: number, user = idle) =>
    Array.from({ length: n }, () => user);

  const periods = ["week", "month", "all"] as const;
  const sizes = [2, 5, 21, 30, 100];
  it.each(
    periods.flatMap((period) => sizes.map((size) => [period, size] as const))
  )(
    "scores every user in an all-idle cohort 0 (%s, %i users)",
    (period, size) => {
      expect(scoreCohort(idleCohort(size), period).every((s) => s === 0)).toBe(
        true
      );
    }
  );

  // Only a user with no activity in any signal is zeroed: any single signal on
  // its own still earns a positive score, even among 20 idle peers.
  it.each([
    ["active days", { activeDays: 1 }],
    ["streak", { streak: 1 }],
    ["commits", { commits: 1 }],
    ["reviews", { reviews: 1 }],
    ["repositories", { repos: 1 }],
    ["a self-merged PR", { mergedPrs: 0, selfMergedPrs: 1 }],
  ] as const)(
    "still scores a user whose only activity is %s above 0 among 20 idle users",
    (_label, activity) => {
      for (const period of periods) {
        const [score] = scoreCohort(
          [{ ...idleWithMerged, ...activity }, ...idleCohort(20)],
          period
        );
        expect(score).toBeGreaterThan(0);
      }
    }
  );

  it("scores an idle user 0 when merged-PR counts are known", () => {
    for (const score of scoreCohort(idleCohort(30, idleWithMerged), "week")) {
      expect(score).toBe(0);
    }
  });

  it("keeps an entirely idle cohort in the bronze tier", () => {
    for (const score of scoreCohort(idleCohort(25), "month")) {
      expect(tierForScore(score)).toBe("bronze");
    }
  });

  it("scores idle users 0 next to active users, however many there are", () => {
    for (const nIdle of [5, 25, 90]) {
      const scores = scoreCohort([...idleCohort(nIdle), ...actives], "week");
      for (const score of scores.slice(0, nIdle)) expect(score).toBe(0);
      for (const score of scores.slice(nIdle)) {
        expect(score).toBeGreaterThan(0);
      }
    }
  });

  it("keeps the relative order of active users when idle users are added", () => {
    const orderOf = (scores: number[]) =>
      [...scores.keys()].sort((a, b) => scores[b] - scores[a] || a - b);
    const alone = orderOf(scoreCohort(actives, "week"));
    for (const nIdle of [5, 20, 100]) {
      const withIdle = scoreCohort([...actives, ...idleCohort(nIdle)], "week");
      expect(orderOf(withIdle.slice(0, actives.length))).toEqual(alone);
    }
  });

  // Documents current behaviour, not a scoring guarantee: part of a score
  // compares a user with their peers, so it depends on who else is ranked.
  // Today idle peers sit below every active user, and adding them does not
  // lower any active user's score in this sample.
  it("does not lower these active users' scores when idle users join the cohort", () => {
    const alone = scoreCohort(actives, "week");
    for (const nIdle of [5, 20, 100]) {
      const withIdle = scoreCohort([...actives, ...idleCohort(nIdle)], "week");
      actives.forEach((_, i) => {
        expect(withIdle[i]).toBeGreaterThanOrEqual(alone[i]);
      });
    }
  });

  it("scores an idle user 0 through scoreInCohort", () => {
    expect(scoreInCohort(idle, idleCohort(29), "week")).toBe(0);
  });
});

describe("tiers", () => {
  it("maps each threshold to its own tier", () => {
    for (const tier of TIERS)
      expect(tierForScore(TIER_THRESHOLDS[tier])).toBe(tier);
  });

  it("stays in the lower tier one point below a threshold", () => {
    expect(tierForScore(TIER_THRESHOLDS.gold - 1)).toBe("silver");
    expect(tierForScore(TIER_THRESHOLDS.legend - 1)).toBe("diamond");
  });

  it("covers the full score range", () => {
    expect(tierForScore(0)).toBe("bronze");
    expect(tierForScore(1000)).toBe("legend");
  });
});

describe("XP and levels", () => {
  it("weights PRs and reviews above commits", () => {
    expect(xpFromTotals({ commits: 1, prs: 0, reviews: 0 })).toBe(10);
    expect(xpFromTotals({ commits: 0, prs: 1, reviews: 0 })).toBe(40);
    expect(xpFromTotals({ commits: 0, prs: 0, reviews: 1 })).toBe(15);
  });

  it("starts everyone at level 1", () => {
    expect(levelFromXp(0)).toMatchObject({ level: 1, current: 0 });
  });

  it("levels up exactly at each boundary", () => {
    for (const level of [2, 3, 5, 10, 25, 60]) {
      const at = xpForLevel(level);
      expect(levelFromXp(at).level).toBe(level);
      expect(levelFromXp(at - 1).level).toBe(level - 1);
    }
  });

  it("makes each level take longer than the last", () => {
    const span = (l: number) => xpForLevel(l + 1) - xpForLevel(l);
    expect(span(2)).toBeGreaterThan(span(1));
    expect(span(10)).toBeGreaterThan(span(9));
  });

  it("reports progress toward the next level", () => {
    const p = levelFromXp(xpForLevel(4) + 10);
    expect(p.level).toBe(4);
    expect(p.current).toBe(10);
    expect(p.fraction).toBeGreaterThan(0);
    expect(p.fraction).toBeLessThan(1);
  });

  it("is monotonic: more XP never means a lower level", () => {
    let last = 1;
    for (let xp = 0; xp <= 50_000; xp += 37) {
      const { level } = levelFromXp(xp);
      expect(level).toBeGreaterThanOrEqual(last);
      last = level;
    }
  });
});
