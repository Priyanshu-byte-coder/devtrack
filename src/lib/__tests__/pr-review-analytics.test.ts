import { describe, it, expect } from "vitest";
import {
  computePRLifecycleMetrics,
  aggregatePRBottlenecks,
  computePercentile,
} from "@/lib/pr-review-analytics";

describe("pr-review-analytics", () => {
  it("excludes draft-state duration using readyForReviewAt", () => {
    const metrics = computePRLifecycleMetrics({
      id: "pr-1",
      repo: "devtrack",
      author: "alice",
      createdAt: "2026-01-01T00:00:00.000Z",
      readyForReviewAt: "2026-01-02T00:00:00.000Z",
      mergedAt: "2026-01-02T05:00:00.000Z",
      reviews: [
        {
          reviewer: "bob",
          state: "APPROVED",
          submittedAt: "2026-01-02T03:00:00.000Z",
        },
      ],
    });

    expect(metrics.timeToFirstReviewMs).toBe(3 * 3600_000);
    expect(metrics.approvalToMergeMs).toBe(2 * 3600_000);
    expect(metrics.totalMergeLatencyMs).toBe(5 * 3600_000);
  });

  it("tracks changes_requested cycles and identifies bottleneck stage", () => {
    const summary = aggregatePRBottlenecks([
      {
        id: "pr-1",
        repo: "devtrack",
        author: "alice",
        createdAt: "2026-01-01T00:00:00.000Z",
        mergedAt: "2026-01-01T10:00:00.000Z",
        reviews: [
          {
            reviewer: "bob",
            state: "CHANGES_REQUESTED",
            submittedAt: "2026-01-01T01:00:00.000Z",
          },
          {
            reviewer: "bob",
            state: "APPROVED",
            submittedAt: "2026-01-01T09:00:00.000Z",
          },
        ],
      },
      {
        id: "pr-2",
        repo: "other-repo",
        author: "charlie",
        createdAt: "2026-01-01T00:00:00.000Z",
        mergedAt: "2026-01-01T02:00:00.000Z",
        reviews: [],
      },
    ]);

    expect(summary.totalPRs).toBe(2);
    expect(summary.primaryBottleneckStage).toBe("changes_requested");
    expect(summary.avgReviewCycles).toBe(0.5);

    const filtered = aggregatePRBottlenecks(
      [
        {
          id: "pr-1",
          repo: "devtrack",
          author: "alice",
          createdAt: "2026-01-01T00:00:00.000Z",
          mergedAt: "2026-01-01T10:00:00.000Z",
          reviews: [],
        },
        {
          id: "pr-2",
          repo: "other-repo",
          author: "charlie",
          createdAt: "2026-01-01T00:00:00.000Z",
          mergedAt: "2026-01-01T02:00:00.000Z",
          reviews: [],
        },
      ],
      { repo: "devtrack" }
    );
    expect(filtered.totalPRs).toBe(1);
    expect(filtered.p50MergeLatencyMs).toBe(10 * 3600_000);
  });

  it("computes p50 and p90 percentiles accurately", () => {
    expect(computePercentile([10, 20, 30, 40, 50], 50)).toBe(30);
    expect(computePercentile([10, 20, 30, 40, 50], 90)).toBe(50);
    expect(computePercentile([], 50)).toBeNull();
  });
});
