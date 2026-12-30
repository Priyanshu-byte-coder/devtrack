import { describe, it, expect } from "vitest";
import {
  getRunDurationMinutes,
  mergeCIAnalytics,
} from "../src/lib/ci-analytics";
import type { CIAnalyticsResponse } from "../src/lib/ci-analytics";

describe("getRunDurationMinutes", () => {
  it("measures execution time from run_started_at, excluding queue time", () => {
    expect(
      getRunDurationMinutes({
        run_started_at: "2026-12-12T10:10:00Z",
        updated_at: "2026-12-12T10:25:30Z",
        conclusion: "success",
        name: "CI",
      })
    ).toBe(15.5);
  });

  it("does not include runs that never started in the duration average", () => {
    expect(
      getRunDurationMinutes({
        run_started_at: null,
        updated_at: "2026-12-12T10:25:30Z",
        conclusion: "startup_failure",
        name: "CI",
      })
    ).toBeNull();
  });
});

describe("mergeCIAnalytics", () => {
  it("merges two empty responses", () => {
    const a: CIAnalyticsResponse = {
      successRate: 0,
      averageDurationMinutes: 0,
      flakiestWorkflow: null,
      totalRuns: 0,
      reposChecked: 0,
    };
    const b: CIAnalyticsResponse = {
      successRate: 0,
      averageDurationMinutes: 0,
      flakiestWorkflow: null,
      totalRuns: 0,
      reposChecked: 0,
    };
    const result = mergeCIAnalytics(a, b);
    expect(result.totalRuns).toBe(0);
    expect(result.successRate).toBe(0);
  });

  it("merges responses with 100% success rate", () => {
    const a: CIAnalyticsResponse = {
      successRate: 100,
      averageDurationMinutes: 10,
      flakiestWorkflow: null,
      totalRuns: 10,
      reposChecked: 1,
    };
    const b: CIAnalyticsResponse = {
      successRate: 100,
      averageDurationMinutes: 20,
      flakiestWorkflow: null,
      totalRuns: 10,
      reposChecked: 1,
    };
    const result = mergeCIAnalytics(a, b);
    expect(result.totalRuns).toBe(20);
    expect(result.successRate).toBe(100);
  });

  it("calculates weighted average duration", () => {
    const a: CIAnalyticsResponse = {
      successRate: 100,
      averageDurationMinutes: 10,
      flakiestWorkflow: null,
      totalRuns: 10,
      reposChecked: 1,
    };
    const b: CIAnalyticsResponse = {
      successRate: 100,
      averageDurationMinutes: 20,
      flakiestWorkflow: null,
      totalRuns: 10,
      reposChecked: 1,
    };
    const result = mergeCIAnalytics(a, b);
    expect(result.averageDurationMinutes).toBe(15);
  });

  it("merges success rates correctly", () => {
    const a: CIAnalyticsResponse = {
      successRate: 50,
      averageDurationMinutes: 10,
      flakiestWorkflow: "workflow1",
      totalRuns: 10,
      reposChecked: 1,
    };
    const b: CIAnalyticsResponse = {
      successRate: 100,
      averageDurationMinutes: 10,
      flakiestWorkflow: "workflow2",
      totalRuns: 10,
      reposChecked: 1,
    };
    const result = mergeCIAnalytics(a, b);
    expect(result.totalRuns).toBe(20);
    expect(result.successRate).toBe(75);
  });

  it("selects the highest failure rate across combined workflow run counts", () => {
    const a: CIAnalyticsResponse = {
      successRate: 50,
      averageDurationMinutes: 10,
      flakiestWorkflow: "workflow1",
      totalRuns: 10,
      reposChecked: 1,
      workflowStats: {
        workflow1: { failures: 1, total: 10 },
      },
    };
    const b: CIAnalyticsResponse = {
      successRate: 50,
      averageDurationMinutes: 10,
      flakiestWorkflow: "workflow2",
      totalRuns: 10,
      reposChecked: 1,
      workflowStats: {
        workflow1: { failures: 1, total: 10 },
        workflow2: { failures: 8, total: 10 },
      },
    };
    const result = mergeCIAnalytics(a, b);
    expect(result.flakiestWorkflow).toBe("workflow2");
    expect(result.workflowStats).toEqual({
      workflow1: { failures: 2, total: 20 },
      workflow2: { failures: 8, total: 10 },
    });
  });

  it.each(["constructor", "toString", "valueOf", "__proto__"])(
    "merges workflow named %s as an own stats entry",
    (name) => {
      const first: CIAnalyticsResponse = {
        successRate: 100,
        averageDurationMinutes: 4,
        flakiestWorkflow: null,
        totalRuns: 1,
        reposChecked: 1,
        workflowStats: { CI: { failures: 0, total: 1 } },
      };
      const second: CIAnalyticsResponse = {
        ...first,
        successRate: 0,
        flakiestWorkflow: name,
        workflowStats: { [name]: { failures: 1, total: 1 } },
      };
      const result = mergeCIAnalytics(first, second);
      const expected = {
        CI: { failures: 0, total: 1 },
        [name]: { failures: 1, total: 1 },
      };
      expect(result.successRate).toBe(50);
      expect(result.flakiestWorkflow).toBe(name);
      expect(result.workflowStats).toEqual(expected);
      expect(Object.hasOwn(result.workflowStats!, name)).toBe(true);
      expect(Object.getPrototypeOf(result.workflowStats)).toBe(Object.prototype);
      expect(JSON.parse(JSON.stringify(result.workflowStats))).toEqual(expected);
      expect(mergeCIAnalytics(second, first).workflowStats).toEqual(expected);
      expect(mergeCIAnalytics(result, second).workflowStats).toEqual({
        ...expected,
        [name]: { failures: 2, total: 2 },
      });
    }
  );

  it("uses flakiest from second when first is null", () => {
    const a: CIAnalyticsResponse = {
      successRate: 100,
      averageDurationMinutes: 10,
      flakiestWorkflow: null,
      totalRuns: 10,
      reposChecked: 1,
    };
    const b: CIAnalyticsResponse = {
      successRate: 50,
      averageDurationMinutes: 10,
      flakiestWorkflow: "workflow2",
      totalRuns: 10,
      reposChecked: 1,
    };
    const result = mergeCIAnalytics(a, b);
    expect(result.flakiestWorkflow).toBe("workflow2");
  });

  it("accumulates reposChecked", () => {
    const a: CIAnalyticsResponse = {
      successRate: 100,
      averageDurationMinutes: 10,
      flakiestWorkflow: null,
      totalRuns: 5,
      reposChecked: 3,
    };
    const b: CIAnalyticsResponse = {
      successRate: 100,
      averageDurationMinutes: 10,
      flakiestWorkflow: null,
      totalRuns: 5,
      reposChecked: 2,
    };
    const result = mergeCIAnalytics(a, b);
    expect(result.reposChecked).toBe(5);
  });

  it("merges failed repos arrays", () => {
    const a: CIAnalyticsResponse = {
      successRate: 50,
      averageDurationMinutes: 10,
      flakiestWorkflow: null,
      totalRuns: 10,
      reposChecked: 1,
      failedRepos: ["repo1"],
    };
    const b: CIAnalyticsResponse = {
      successRate: 50,
      averageDurationMinutes: 10,
      flakiestWorkflow: null,
      totalRuns: 10,
      reposChecked: 1,
      failedRepos: ["repo2"],
    };
    const result = mergeCIAnalytics(a, b);
    expect(result.failedRepos).toEqual(["repo1", "repo2"]);
  });

  it("handles undefined failedRepos", () => {
    const a: CIAnalyticsResponse = {
      successRate: 50,
      averageDurationMinutes: 10,
      flakiestWorkflow: null,
      totalRuns: 10,
      reposChecked: 1,
    };
    const b: CIAnalyticsResponse = {
      successRate: 50,
      averageDurationMinutes: 10,
      flakiestWorkflow: null,
      totalRuns: 10,
      reposChecked: 1,
      failedRepos: ["repo2"],
    };
    const result = mergeCIAnalytics(a, b);
    expect(result.failedRepos).toEqual(["repo2"]);
  });

  it("calculates weighted average success rate across varying run counts correctly", () => {
    const a: CIAnalyticsResponse = {
      successRate: 50,
      averageDurationMinutes: 10,
      flakiestWorkflow: null,
      totalRuns: 10,
      reposChecked: 1,
    };
    const b: CIAnalyticsResponse = {
      successRate: 80,
      averageDurationMinutes: 10,
      flakiestWorkflow: null,
      totalRuns: 20,
      reposChecked: 1,
    };
    const result = mergeCIAnalytics(a, b);
    expect(result.totalRuns).toBe(30);
    expect(result.successRate).toBe(70); // (0.5 * 10 + 0.8 * 20) / 30 = 21 / 30 = 70%
  });

  it("merges multiple accounts/responses correctly using reduce", () => {
    const accounts: CIAnalyticsResponse[] = [
      {
        successRate: 80,
        averageDurationMinutes: 10,
        flakiestWorkflow: "workflowA",
        totalRuns: 10,
        reposChecked: 2,
        failedRepos: ["repoA"],
      },
      {
        successRate: 90,
        averageDurationMinutes: 5,
        flakiestWorkflow: "workflowB",
        totalRuns: 20,
        reposChecked: 3,
        failedRepos: ["repoB"],
      },
      {
        successRate: 50,
        averageDurationMinutes: 15,
        flakiestWorkflow: null,
        totalRuns: 6,
        reposChecked: 1,
        failedRepos: [],
      },
    ];

    const result = accounts.reduce(mergeCIAnalytics);

    expect(result.totalRuns).toBe(36);
    expect(result.reposChecked).toBe(6);
    expect(result.successRate).toBe(81);
    expect(result.averageDurationMinutes).toBe(8.1);
    expect(result.flakiestWorkflow).toBe("workflowA");
    expect(result.failedRepos).toEqual(["repoA", "repoB"]);
  });

  it("handles mixed case where one response has zero runs and the other has active runs", () => {
    const a: CIAnalyticsResponse = {
      successRate: 0,
      averageDurationMinutes: 0,
      flakiestWorkflow: null,
      totalRuns: 0,
      reposChecked: 0,
      failedRepos: [],
    };
    const b: CIAnalyticsResponse = {
      successRate: 75,
      averageDurationMinutes: 12.5,
      flakiestWorkflow: "workflow_b",
      totalRuns: 8,
      reposChecked: 2,
      failedRepos: ["repo2"],
    };

    // Case 1: Empty first, active second
    const result1 = mergeCIAnalytics(a, b);
    expect(result1.totalRuns).toBe(8);
    expect(result1.successRate).toBe(75);
    expect(result1.averageDurationMinutes).toBe(12.5);
    expect(result1.flakiestWorkflow).toBe("workflow_b");
    expect(result1.reposChecked).toBe(2);
    expect(result1.failedRepos).toEqual(["repo2"]);

    // Case 2: Active first, empty second
    const result2 = mergeCIAnalytics(b, a);
    expect(result2.totalRuns).toBe(8);
    expect(result2.successRate).toBe(75);
    expect(result2.averageDurationMinutes).toBe(12.5);
    expect(result2.flakiestWorkflow).toBe("workflow_b");
    expect(result2.reposChecked).toBe(2);
    expect(result2.failedRepos).toEqual(["repo2"]);
  });

  it("returns empty failedRepos when both are undefined", () => {
    const a: CIAnalyticsResponse = {
      successRate: 100,
      averageDurationMinutes: 5,
      flakiestWorkflow: null,
      totalRuns: 5,
      reposChecked: 1,
    };
    const b: CIAnalyticsResponse = {
      successRate: 100,
      averageDurationMinutes: 5,
      flakiestWorkflow: null,
      totalRuns: 5,
      reposChecked: 1,
    };
    const result = mergeCIAnalytics(a, b);
    expect(result.failedRepos).toEqual([]);
  });

  it("merges single account with zero default safely", () => {
    const zeroDefault: CIAnalyticsResponse = {
      successRate: 0,
      averageDurationMinutes: 0,
      flakiestWorkflow: null,
      totalRuns: 0,
      reposChecked: 0,
      failedRepos: [],
    };
    const account: CIAnalyticsResponse = {
      successRate: 80,
      averageDurationMinutes: 7.2,
      flakiestWorkflow: "workflowX",
      totalRuns: 15,
      reposChecked: 4,
      failedRepos: ["repoY"],
    };
    const result = mergeCIAnalytics(account, zeroDefault);
    expect(result.totalRuns).toBe(15);
    expect(result.successRate).toBe(80);
    expect(result.averageDurationMinutes).toBe(7.2);
    expect(result.flakiestWorkflow).toBe("workflowX");
    expect(result.reposChecked).toBe(4);
    expect(result.failedRepos).toEqual(["repoY"]);
  });
});

describe("combined duration samples", () => {
  const account = (
    totalRuns: number,
    count: number,
    minutes: number
  ): CIAnalyticsResponse => ({
    totalRuns,
    durationSampleCount: count,
    durationTotalMinutes: minutes,
    averageDurationMinutes: count ? Math.round((minutes / count) * 10) / 10 : 0,
    successRate: 100,
    flakiestWorkflow: null,
    reposChecked: 1,
  });

  it("weights only valid duration samples while retaining all runs", () => {
    const result = mergeCIAnalytics(account(100, 1, 10), account(1, 1, 100));
    expect(result.averageDurationMinutes).toBe(55);
    expect(result.totalRuns).toBe(101);
    expect(result.durationSampleCount).toBe(2);
    expect(result.successRate).toBe(100);
  });

  it("does not treat missing durations as zero-minute samples", () => {
    const result = mergeCIAnalytics(account(100, 0, 0), account(1, 1, 20));
    expect(result.averageDurationMinutes).toBe(20);
    expect(
      mergeCIAnalytics(account(2, 0, 0), account(3, 0, 0))
        .averageDurationMinutes
    ).toBe(0);
  });

  it("keeps unrounded totals across multiple merges", () => {
    const accounts = [
      account(2, 2, 0.14),
      account(1, 1, 0.14),
      account(1, 1, 0.24),
    ];
    const result = accounts.reduce(mergeCIAnalytics);
    expect(result.durationTotalMinutes).toBeCloseTo(0.52);
    expect(result.averageDurationMinutes).toBe(0.1);
    expect(result.durationSampleCount).toBe(4);
  });
});
