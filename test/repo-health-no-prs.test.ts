import { describe, expect, it } from "vitest";
import { computeHealthScore } from "@/lib/repo-health";
import { computePrStats } from "@/lib/repo-health-prs";
import {
  buildBreakdown,
  buildRadarData,
  generateInsights,
} from "@/lib/repo-health-insights";
import type { RepoHealthSignals } from "@/types/repo-health";

// Everything measured is perfect; only the PR merge rate varies per test.
const signals: RepoHealthSignals = {
  commitFrequency: 20,
  prMergeRate: 1,
  avgPrOpenTimeHours: 10,
  openIssuesCount: 0,
  daysSinceLastCommit: 0,
  contributorCount: null,
  documentationScore: null,
};

describe("repo health with no PR opened in the window", () => {
  it("reports no merge rate when no PR was opened", () => {
    expect(computePrStats([], Date.now()).prMergeRate).toBeNull();
  });

  it("does not penalise a repo for a merge rate that was never measured", () => {
    expect(
      computeHealthScore("o/r", { ...signals, prMergeRate: null }).score
    ).toBe(100);
  });

  it("still penalises a real 0% merge rate", () => {
    expect(
      computeHealthScore("o/r", { ...signals, prMergeRate: 0 }).score
    ).toBe(75);
  });

  it("leaves the merge rate out of the radar when not measured", () => {
    const metrics = (rate: number | null) =>
      buildRadarData({ ...signals, prMergeRate: rate }).map((d) => d.metric);

    expect(metrics(null)).not.toContain("PR Rate");
    expect(metrics(0)).toContain("PR Rate");
  });

  it("leaves the merge rate out of the breakdown when not measured", () => {
    const keys = (rate: number | null) =>
      buildBreakdown({ ...signals, prMergeRate: rate }).map((r) => r.key);

    expect(keys(null)).not.toContain("prMergeRate");
    expect(keys(0)).toContain("prMergeRate");
  });

  it("warns about a real 0% merge rate but says nothing when not measured", () => {
    const ids = (rate: number | null) =>
      generateInsights({ ...signals, prMergeRate: rate }).map((i) => i.id);

    expect(ids(0)).toContain("low-merge-rate");
    expect(ids(null)).not.toContain("low-merge-rate");
    expect(ids(null)).not.toContain("good-merge-rate");
  });
});
