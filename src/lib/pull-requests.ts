/**
 * Pull request analytics from one GraphQL request (plus follow-up pages of the
 * in-range search for busy accounts): the PRs you opened in the range, the
 * ones still open, and the reviews you gave. Pure functions here;
 * the route does the fetching and caching.
 */

export type PullRequestRange = "7d" | "30d" | "90d";

export const RANGE_DAYS: Record<PullRequestRange, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

export interface PullRequestNode {
  number: number;
  title: string;
  url: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  createdAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  additions: number;
  deletions: number;
  repository: { nameWithOwner: string };
  reviews: {
    nodes: Array<{
      submittedAt: string | null;
      author: { login: string } | null;
    }>;
  };
  decisions: {
    nodes: Array<{
      state: "APPROVED" | "CHANGES_REQUESTED";
      submittedAt: string | null;
      author: { login: string } | null;
    }>;
  };
  draftEvents: {
    nodes: Array<{
      __typename: "ReadyForReviewEvent" | "ConvertToDraftEvent";
      createdAt: string;
    }>;
  };
}

export interface ReviewContributionNode {
  pullRequestReview: { state: string } | null;
  repository: { nameWithOwner: string } | null;
  /** The PR the review was left on. */
  pullRequest: { url: string; author: { login: string } | null } | null;
}

/** What one account's GraphQL request returns, before summarising. */
export interface PullRequestRaw {
  login: string;
  inRange: PullRequestNode[];
  inRangeTotal: number;
  /** True when a page of the in-range search failed or ran out of time. */
  inRangeCut?: boolean;
  openNow: PullRequestNode[];
  openTotal: number;
  openDraftTotal: number | null;
  reviews: ReviewContributionNode[];
  reviewsTotal: number;
  /** True if scope was applied to only part of the account-wide results. */
  reviewsTotalSampled?: boolean;
}

const PULL_REQUEST_FRAGMENT = `
fragment PR on PullRequest {
  number
  title
  url
  state
  isDraft
  createdAt
  mergedAt
  closedAt
  additions
  deletions
  repository { nameWithOwner }
  reviews(first: 10) { nodes { submittedAt author { login } } }
  decisions: reviews(last: 20, states: [APPROVED, CHANGES_REQUESTED]) { nodes { state submittedAt author { login } } }
  draftEvents: timelineItems(first: 20, itemTypes: [READY_FOR_REVIEW_EVENT, CONVERT_TO_DRAFT_EVENT]) { nodes { __typename ... on ReadyForReviewEvent { createdAt } ... on ConvertToDraftEvent { createdAt } } }
}`;

export const PULL_REQUESTS_QUERY = `
query PullRequests($inRange: String!, $open: String!, $openDrafts: String!, $login: String!, $from: DateTime!) {
  inRange: search(query: $inRange, type: ISSUE, first: 100) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes { ...PR }
  }
  openNow: search(query: $open, type: ISSUE, first: 30) {
    issueCount
    nodes { ...PR }
  }
  openDrafts: search(query: $openDrafts, type: ISSUE, first: 1) {
    issueCount
  }
  user(login: $login) {
    contributionsCollection(from: $from) {
      pullRequestReviewContributions(first: 100) {
        totalCount
        nodes {
          pullRequestReview { state }
          repository { nameWithOwner }
          pullRequest { url author { login } }
        }
      }
    }
  }
}${PULL_REQUEST_FRAGMENT}`;

/**
 * The next page of the in-range search, and nothing else: search returns at
 * most 100 nodes per request, and busy accounts open more than that in 30 days.
 */
export const PULL_REQUESTS_PAGE_QUERY = `
query PullRequestsPage($inRange: String!, $after: String!) {
  inRange: search(query: $inRange, type: ISSUE, first: 100, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes { ...PR }
  }
}${PULL_REQUEST_FRAGMENT}`;

/** Search qualifiers shared by all PR searches, honouring org settings. */
export function pullRequestQueries(
  login: string,
  since: string,
  options: {
    org?: string | null;
    excludedOrgs?: string[];
    mergedOnly?: boolean;
  } = {}
) {
  const scope = options.org
    ? ` org:${options.org}`
    : (options.excludedOrgs ?? []).map((org) => ` -org:${org}`).join("");
  const open = `is:pr author:${login} is:open${scope}`;
  return {
    inRange: options.mergedOnly
      ? `is:pr author:${login} is:merged merged:>=${since}${scope} sort:updated-desc`
      : `is:pr author:${login} created:>=${since}${scope} sort:created-desc`,
    open: `${open} sort:created-asc`,
    openDrafts: `${open} draft:true`,
  };
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function hoursBetween(from: string, to: string): number | null {
  const ms = new Date(to).getTime() - new Date(from).getTime();
  return Number.isFinite(ms) && ms >= 0 ? ms / HOUR : null;
}

/** Linear interpolation between closest ranks; `q` is 0 to 1. */
export function percentile(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (sorted.length - 1) * q;
  const low = Math.floor(rank);
  return sorted[low] + (sorted[Math.ceil(rank)] - sorted[low]) * (rank - low);
}

export function median(values: number[]): number | null {
  return percentile(values, 0.5);
}

const round1 = (n: number | null) =>
  n === null ? null : Math.round(n * 10) / 10;

/** Monday 00:00 UTC of the week containing `date`. */
export function weekStart(date: Date): Date {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
  const offset = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - offset);
  return d;
}

/** hoursBetween, minus the time the PR spent as a draft. */
function activeHoursBetween(
  pr: PullRequestNode,
  from: string,
  to: string
): number | null {
  const total = hoursBetween(from, to);
  if (total === null) return null;
  const start = Date.parse(from);
  const end = Date.parse(to);
  const events = [...pr.draftEvents.nodes].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
  );
  // A first event of "ready" means the PR was opened as a draft.
  const openedAsDraft = events.length
    ? events[0].__typename === "ReadyForReviewEvent"
    : pr.isDraft;
  let draftSince = openedAsDraft ? Date.parse(pr.createdAt) : null;
  let draftMs = 0;
  const endDraft = (at: number) => {
    if (draftSince !== null)
      draftMs += Math.max(0, Math.min(at, end) - Math.max(draftSince, start));
    draftSince = null;
  };
  for (const event of events) {
    const at = Date.parse(event.createdAt);
    if (event.__typename === "ConvertToDraftEvent") draftSince ??= at;
    else endDraft(at);
  }
  endDraft(end);
  return total - draftMs / HOUR;
}

/** First review by someone outside your linked accounts, in non-draft hours. */
function hoursToFirstReview(
  pr: PullRequestNode,
  logins: Set<string>
): number | null {
  const times = pr.reviews.nodes
    .filter(
      (r) => r.submittedAt && !logins.has(r.author?.login.toLowerCase() ?? "")
    )
    .map((r) => new Date(r.submittedAt!).getTime())
    .filter(Number.isFinite);
  if (times.length === 0) return null;
  return activeHoursBetween(
    pr,
    pr.createdAt,
    new Date(Math.min(...times)).toISOString()
  );
}

/**
 * Approvals and change requests by others, oldest first, up to the merge.
 * Dismissed reviews are missing: GitHub no longer says what they decided.
 */
function decisionReviews(pr: PullRequestNode, logins: Set<string>) {
  const cutoff = pr.mergedAt ? Date.parse(pr.mergedAt) : Infinity;
  return pr.decisions.nodes
    .filter(
      (r) =>
        r.submittedAt &&
        !logins.has(r.author?.login.toLowerCase() ?? "") &&
        Date.parse(r.submittedAt) <= cutoff
    )
    .sort((a, b) => Date.parse(a.submittedAt!) - Date.parse(b.submittedAt!));
}

/** Non-draft hours from the approval that stood to the merge. */
function hoursApprovalToMerge(
  pr: PullRequestNode,
  logins: Set<string>
): number | null {
  if (pr.state !== "MERGED" || !pr.mergedAt) return null;
  const decisions = decisionReviews(pr, logins);
  const lastChange = decisions
    .map((r) => r.state)
    .lastIndexOf("CHANGES_REQUESTED");
  // Everything after the last change request is an approval.
  const approval = decisions[lastChange + 1];
  return approval
    ? activeHoursBetween(pr, approval.submittedAt!, pr.mergedAt)
    : null;
}

/** Review rounds: a new one starts when a reviewer decides again. */
function reviewCycles(pr: PullRequestNode, logins: Set<string>): number | null {
  const decisions = decisionReviews(pr, logins);
  if (decisions.length === 0) return null;
  let cycles = 1;
  const inRound = new Set<string>();
  for (const decision of decisions) {
    const reviewer = decision.author?.login.toLowerCase() ?? "ghost";
    if (inRound.has(reviewer)) {
      cycles += 1;
      inRound.clear();
    }
    inRound.add(reviewer);
  }
  return cycles;
}

function dedupe(nodes: PullRequestNode[]): PullRequestNode[] {
  const seen = new Map<string, PullRequestNode>();
  for (const node of nodes)
    if (node?.url && !seen.has(node.url)) seen.set(node.url, node);
  return [...seen.values()];
}

export interface PullRequestSummary {
  range: PullRequestRange;
  // Opened in the range, by outcome.
  opened: number;
  merged: number;
  /** Merged PRs in repos owned by another user or an organization. */
  mergedExternal: number;
  closed: number;
  stillOpen: number;
  /** Merged share of PRs opened in the range that have been decided. */
  mergeRate: number | null;
  medianHoursToMerge: number | null;
  medianHoursToFirstReview: number | null;
  p90HoursToFirstReview: number | null;
  medianHoursApprovalToMerge: number | null;
  p90HoursApprovalToMerge: number | null;
  medianReviewCycles: number | null;
  p90ReviewCycles: number | null;
  additions: number;
  deletions: number;
  medianPRSize: number | null;
  largePRCount: number;
  largePRShare: number | null;
  smallPRMedianHours: number | null;
  largePRMedianHours: number | null;
  /** True when GitHub had more PRs in the range than the pages fetched. */
  sampled: boolean;
  openNow: number;
  /** Null when GitHub did not return a count for a truncated open list. */
  draftsNow: number | null;
  weeks: Array<{ weekStart: string; opened: number; merged: number }>;
  repos: Array<{ repo: string; opened: number; merged: number }>;
  openList: Array<{
    title: string;
    url: string;
    repo: string;
    number: number;
    ageDays: number;
    isDraft: boolean;
    reviewed: boolean;
  }>;
  recentMerged: Array<{
    title: string;
    url: string;
    repo: string;
    number: number;
    mergedAt: string;
    hoursToMerge: number | null;
  }>;
  reviews: {
    total: number;
    totalSampled?: boolean;
    /** Distinct PRs by other people that you reviewed in the range. */
    prsReviewed: number;
    /** PRs you reviewed per PR you opened; null when you opened none. */
    participationRate: number | null;
    /** True when you gave more reviews than one request returns. */
    sampled: boolean;
    approved: number;
    changesRequested: number;
    commented: number;
    topRepos: Array<{ repo: string; count: number }>;
  };
}

export function summarizePullRequests(
  raws: PullRequestRaw[],
  range: PullRequestRange,
  now = new Date()
): PullRequestSummary {
  const logins = new Set(raws.map((r) => r.login.toLowerCase()));
  const inRange = dedupe(raws.flatMap((r) => r.inRange));
  const openNow = dedupe(raws.flatMap((r) => r.openNow));
  const draftTotals = raws.map((r) => r.openDraftTotal);

  const mergedPRs = inRange.filter(
    (pr) => pr.state === "MERGED" && pr.mergedAt
  );
  const closedPRs = inRange.filter((pr) => pr.state === "CLOSED");
  const decided = mergedPRs.length + closedPRs.length;

  const mergeHours = mergedPRs
    .map((pr) => hoursBetween(pr.createdAt, pr.mergedAt!))
    .filter((h): h is number => h !== null);
  const prSizes = mergedPRs.map(
    (pr) => (pr.additions || 0) + (pr.deletions || 0)
  );
  const largePRs = mergedPRs.filter(
    (pr) => (pr.additions || 0) + (pr.deletions || 0) > 400
  );
  const smallMergeHours = mergedPRs
    .filter((pr) => (pr.additions || 0) + (pr.deletions || 0) <= 400)
    .map((pr) => hoursBetween(pr.createdAt, pr.mergedAt!))
    .filter((h): h is number => h !== null);
  const largeMergeHours = largePRs
    .map((pr) => hoursBetween(pr.createdAt, pr.mergedAt!))
    .filter((h): h is number => h !== null);
  const canCompareMergeTimes =
    smallMergeHours.length >= 3 && largeMergeHours.length >= 3;
  const reviewHours = inRange
    .map((pr) => hoursToFirstReview(pr, logins))
    .filter((h): h is number => h !== null);
  const approvalHours = mergedPRs
    .map((pr) => hoursApprovalToMerge(pr, logins))
    .filter((h): h is number => h !== null);
  const cycles = inRange
    .map((pr) => reviewCycles(pr, logins))
    .filter((c): c is number => c !== null);

  // Every calendar week in the range, oldest first, even the empty ones.
  const days = RANGE_DAYS[range];
  const weeks = new Map<string, { opened: number; merged: number }>();
  for (
    let w = weekStart(new Date(now.getTime() - days * DAY));
    w.getTime() <= now.getTime();
    w = new Date(w.getTime() + 7 * DAY)
  )
    weeks.set(w.toISOString().slice(0, 10), { opened: 0, merged: 0 });
  for (const pr of inRange) {
    const opened = weeks.get(
      weekStart(new Date(pr.createdAt)).toISOString().slice(0, 10)
    );
    if (opened) opened.opened += 1;
    if (pr.mergedAt) {
      const merged = weeks.get(
        weekStart(new Date(pr.mergedAt)).toISOString().slice(0, 10)
      );
      if (merged) merged.merged += 1;
    }
  }

  const repoMap = new Map<string, { opened: number; merged: number }>();
  for (const pr of inRange) {
    const entry = repoMap.get(pr.repository.nameWithOwner) ?? {
      opened: 0,
      merged: 0,
    };
    entry.opened += 1;
    if (pr.state === "MERGED") entry.merged += 1;
    repoMap.set(pr.repository.nameWithOwner, entry);
  }

  const reviewNodes = raws.flatMap((r) => r.reviews);
  const reviewRepos = new Map<string, number>();
  // Several reviews on one PR, or one PR seen through two linked accounts,
  // count once. Reviews on your own PRs are not participation.
  const reviewedPRs = new Set<string>();
  let approved = 0;
  let changesRequested = 0;
  let commented = 0;
  for (const node of reviewNodes) {
    const state = node.pullRequestReview?.state;
    if (state === "APPROVED") approved += 1;
    else if (state === "CHANGES_REQUESTED") changesRequested += 1;
    else if (state === "COMMENTED") commented += 1;
    const repo = node.repository?.nameWithOwner;
    if (repo) reviewRepos.set(repo, (reviewRepos.get(repo) ?? 0) + 1);
    const reviewed = node.pullRequest;
    const author = reviewed?.author?.login.toLowerCase();
    if (reviewed?.url && !(author && logins.has(author)))
      reviewedPRs.add(reviewed.url);
  }

  return {
    range,
    opened: inRange.length,
    merged: mergedPRs.length,
    mergedExternal: mergedPRs.filter(
      (pr) =>
        !logins.has(pr.repository.nameWithOwner.split("/")[0].toLowerCase())
    ).length,
    closed: closedPRs.length,
    stillOpen: inRange.filter((pr) => pr.state === "OPEN").length,
    mergeRate: decided > 0 ? mergedPRs.length / decided : null,
    medianHoursToMerge: round1(median(mergeHours)),
    medianHoursToFirstReview: round1(median(reviewHours)),
    p90HoursToFirstReview: round1(percentile(reviewHours, 0.9)),
    medianHoursApprovalToMerge: round1(median(approvalHours)),
    p90HoursApprovalToMerge: round1(percentile(approvalHours, 0.9)),
    medianReviewCycles: round1(median(cycles)),
    p90ReviewCycles: round1(percentile(cycles, 0.9)),
    additions: inRange.reduce((sum, pr) => sum + (pr.additions || 0), 0),
    deletions: inRange.reduce((sum, pr) => sum + (pr.deletions || 0), 0),
    medianPRSize: median(prSizes),
    largePRCount: largePRs.length,
    largePRShare:
      mergedPRs.length > 0 ? largePRs.length / mergedPRs.length : null,
    smallPRMedianHours: canCompareMergeTimes
      ? round1(median(smallMergeHours))
      : null,
    largePRMedianHours: canCompareMergeTimes
      ? round1(median(largeMergeHours))
      : null,
    sampled: raws.some((r) => r.inRangeTotal > r.inRange.length),
    openNow: raws.reduce((sum, r) => sum + r.openTotal, 0),
    draftsNow: draftTotals.some((count) => count === null)
      ? null
      : draftTotals.reduce<number>((sum, count) => sum + (count ?? 0), 0),
    weeks: [...weeks].map(([start, counts]) => ({
      weekStart: start,
      ...counts,
    })),
    repos: [...repoMap]
      .map(([repo, counts]) => ({ repo, ...counts }))
      .sort((a, b) => b.opened - a.opened || a.repo.localeCompare(b.repo))
      .slice(0, 5),
    openList: openNow
      .map((pr) => ({
        title: pr.title,
        url: pr.url,
        repo: pr.repository.nameWithOwner,
        number: pr.number,
        ageDays: Math.max(
          0,
          Math.floor((now.getTime() - new Date(pr.createdAt).getTime()) / DAY)
        ),
        isDraft: pr.isDraft,
        reviewed: hoursToFirstReview(pr, logins) !== null,
      }))
      .sort((a, b) => b.ageDays - a.ageDays)
      .slice(0, 8),
    recentMerged: mergedPRs
      .sort((a, b) => b.mergedAt!.localeCompare(a.mergedAt!))
      .slice(0, 5)
      .map((pr) => ({
        title: pr.title,
        url: pr.url,
        repo: pr.repository.nameWithOwner,
        number: pr.number,
        mergedAt: pr.mergedAt!,
        hoursToMerge: round1(hoursBetween(pr.createdAt, pr.mergedAt!)),
      })),
    reviews: {
      total: raws.reduce((sum, r) => sum + r.reviewsTotal, 0),
      totalSampled: raws.some((r) => r.reviewsTotalSampled),
      prsReviewed: reviewedPRs.size,
      participationRate:
        inRange.length > 0 ? reviewedPRs.size / inRange.length : null,
      sampled: raws.some(
        (r) => r.reviewsTotalSampled || r.reviewsTotal > r.reviews.length
      ),
      approved,
      changesRequested,
      commented,
      topRepos: [...reviewRepos]
        .map(([repo, count]) => ({ repo, count }))
        .sort((a, b) => b.count - a.count || a.repo.localeCompare(b.repo))
        .slice(0, 5),
    },
  };
}

/**
 * The fields other features (personality, export, insights) have always
 * read from /api/metrics/prs, derived from the summary.
 */
export function legacyPullRequestFields(summary: PullRequestSummary) {
  const avgMerge = summary.medianHoursToMerge ?? 0;
  const mergeRatePct =
    summary.mergeRate === null ? 0 : Math.round(summary.mergeRate * 100);
  return {
    open: summary.openNow,
    merged: summary.merged,
    closed: summary.closed,
    total: summary.opened,
    totalAdditions: summary.additions,
    totalDeletions: summary.deletions,
    avgReviewHours: Math.round(avgMerge),
    avgFirstReviewHours: summary.medianHoursToFirstReview,
    mergeRate: `${mergeRatePct}%`,
  };
}
