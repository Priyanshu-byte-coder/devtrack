export interface RepoHealthPrNode {
  createdAt: string;
  closedAt: string | null;
  mergedAt: string | null;
}

export interface RepoHealthPrStats {
  /**
   * Share of PRs opened in the window that have merged; always within 0–1.
   * null when none was opened, so it isn't scored as a 0% merge rate.
   */
  prMergeRate: number | null;
  /**
   * Mean hours from open to close for PRs opened and closed in the window;
   * null when none has closed, so it isn't scored as an instant turnaround.
   */
  avgPrOpenTimeHours: number | null;
}

function hoursBetween(a: string, b: string): number {
  return (Date.parse(b) - Date.parse(a)) / 3600000;
}

/**
 * Pull request signals for repository health, computed over a single cohort:
 * the PRs opened after `sinceMs`. Counting merges from a different set of PRs
 * (e.g. older PRs that merged during the window) over the PRs opened in the
 * window can push the rate above 100%.
 */
export function computePrStats(
  nodes: RepoHealthPrNode[],
  sinceMs: number
): RepoHealthPrStats {
  const opened = nodes.filter((pr) => Date.parse(pr.createdAt) > sinceMs);
  const mergedCount = opened.filter((pr) => pr.mergedAt).length;
  const closed = opened.filter((pr) => pr.closedAt);
  const avgPrOpenTimeHours =
    closed.length > 0
      ? closed.reduce(
          (sum, pr) => sum + hoursBetween(pr.createdAt, pr.closedAt!),
          0
        ) / closed.length
      : null;

  return {
    prMergeRate: opened.length > 0 ? mergedCount / opened.length : null,
    avgPrOpenTimeHours,
  };
}
