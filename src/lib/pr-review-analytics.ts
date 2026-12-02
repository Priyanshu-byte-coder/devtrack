export type ReviewState = "COMMENTED" | "CHANGES_REQUESTED" | "APPROVED";

export interface PRReviewEvent {
  reviewer: string;
  state: ReviewState;
  submittedAt: string;
}

export interface PullRequestLifecycleInput {
  id: string;
  repo: string;
  author: string;
  createdAt: string;
  readyForReviewAt?: string | null;
  mergedAt?: string | null;
  reviews: PRReviewEvent[];
}

export interface PRLifecycleMetrics {
  id: string;
  repo: string;
  author: string;
  timeToFirstReviewMs: number | null;
  timeInChangesRequestedMs: number;
  approvalToMergeMs: number | null;
  totalMergeLatencyMs: number | null;
  reviewCycles: number;
}

export interface BottleneckSummary {
  totalPRs: number;
  p50TimeToFirstReviewMs: number | null;
  p90TimeToFirstReviewMs: number | null;
  p50MergeLatencyMs: number | null;
  p90MergeLatencyMs: number | null;
  avgReviewCycles: number;
  primaryBottleneckStage:
    | "awaiting_first_review"
    | "changes_requested"
    | "awaiting_merge"
    | "none";
}

function toMs(iso: string): number {
  return new Date(iso).getTime();
}

/**
 * Computes percentile (e.g. 50 or 90) from a sorted or unsorted array of numbers.
 */
export function computePercentile(
  values: number[],
  percentile: number
): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil((percentile / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
}

/**
 * Computes lifecycle stage durations for a single PR, excluding draft-state duration
 * by anchoring at `readyForReviewAt ?? createdAt`.
 */
export function computePRLifecycleMetrics(
  pr: PullRequestLifecycleInput
): PRLifecycleMetrics {
  const activeStartMs = toMs(pr.readyForReviewAt ?? pr.createdAt);
  const sortedReviews = [...pr.reviews]
    .filter((r) => toMs(r.submittedAt) >= activeStartMs)
    .sort((a, b) => toMs(a.submittedAt) - toMs(b.submittedAt));

  const firstReview = sortedReviews[0];
  const timeToFirstReviewMs = firstReview
    ? Math.max(0, toMs(firstReview.submittedAt) - activeStartMs)
    : null;

  let timeInChangesRequestedMs = 0;
  let changesRequestedStart: number | null = null;
  let lastApprovalMs: number | null = null;
  let reviewCycles = 0;

  for (const review of sortedReviews) {
    const t = toMs(review.submittedAt);
    if (review.state === "CHANGES_REQUESTED") {
      reviewCycles++;
      if (changesRequestedStart === null) {
        changesRequestedStart = t;
      }
    } else if (review.state === "APPROVED") {
      if (changesRequestedStart !== null) {
        timeInChangesRequestedMs += Math.max(0, t - changesRequestedStart);
        changesRequestedStart = null;
      }
      lastApprovalMs = t;
    }
  }

  const mergedMs = pr.mergedAt ? toMs(pr.mergedAt) : null;
  if (changesRequestedStart !== null && mergedMs !== null) {
    timeInChangesRequestedMs += Math.max(0, mergedMs - changesRequestedStart);
  }

  const approvalToMergeMs =
    mergedMs !== null && lastApprovalMs !== null
      ? Math.max(0, mergedMs - lastApprovalMs)
      : null;

  const totalMergeLatencyMs =
    mergedMs !== null ? Math.max(0, mergedMs - activeStartMs) : null;

  return {
    id: pr.id,
    repo: pr.repo,
    author: pr.author,
    timeToFirstReviewMs,
    timeInChangesRequestedMs,
    approvalToMergeMs,
    totalMergeLatencyMs,
    reviewCycles,
  };
}

/**
 * Aggregates PR lifecycle metrics into p50/p90 latency trends and identifies
 * the primary bottleneck stage, with optional repo/author filters.
 */
export function aggregatePRBottlenecks(
  prs: PullRequestLifecycleInput[],
  filters?: { repo?: string; author?: string }
): BottleneckSummary {
  const filtered = prs.filter((pr) => {
    if (filters?.repo && pr.repo !== filters.repo) return false;
    if (filters?.author && pr.author !== filters.author) return false;
    return true;
  });

  if (filtered.length === 0) {
    return {
      totalPRs: 0,
      p50TimeToFirstReviewMs: null,
      p90TimeToFirstReviewMs: null,
      p50MergeLatencyMs: null,
      p90MergeLatencyMs: null,
      avgReviewCycles: 0,
      primaryBottleneckStage: "none",
    };
  }

  const metrics = filtered.map(computePRLifecycleMetrics);
  const firstReviews = metrics
    .map((m) => m.timeToFirstReviewMs)
    .filter((v): v is number => v !== null);
  const mergeLatencies = metrics
    .map((m) => m.totalMergeLatencyMs)
    .filter((v): v is number => v !== null);
  const approvalToMerges = metrics
    .map((m) => m.approvalToMergeMs)
    .filter((v): v is number => v !== null);

  const avgFirstReview =
    firstReviews.length > 0
      ? firstReviews.reduce((a, b) => a + b, 0) / firstReviews.length
      : 0;
  const avgChangesRequested =
    metrics.reduce((a, m) => a + m.timeInChangesRequestedMs, 0) / metrics.length;
  const avgApprovalToMerge =
    approvalToMerges.length > 0
      ? approvalToMerges.reduce((a, b) => a + b, 0) / approvalToMerges.length
      : 0;

  let primaryBottleneckStage: BottleneckSummary["primaryBottleneckStage"] =
    "none";
  const maxStage = Math.max(
    avgFirstReview,
    avgChangesRequested,
    avgApprovalToMerge
  );
  if (maxStage > 0) {
    if (maxStage === avgFirstReview) {
      primaryBottleneckStage = "awaiting_first_review";
    } else if (maxStage === avgChangesRequested) {
      primaryBottleneckStage = "changes_requested";
    } else {
      primaryBottleneckStage = "awaiting_merge";
    }
  }

  return {
    totalPRs: metrics.length,
    p50TimeToFirstReviewMs: computePercentile(firstReviews, 50),
    p90TimeToFirstReviewMs: computePercentile(firstReviews, 90),
    p50MergeLatencyMs: computePercentile(mergeLatencies, 50),
    p90MergeLatencyMs: computePercentile(mergeLatencies, 90),
    avgReviewCycles:
      metrics.reduce((a, m) => a + m.reviewCycles, 0) / metrics.length,
    primaryBottleneckStage,
  };
}
