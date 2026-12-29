import { describe, expect, it } from "vitest";
import {
  legacyPullRequestFields,
  median,
  percentile,
  pullRequestQueries,
  summarizePullRequests,
  weekStart,
  type PullRequestNode,
  type PullRequestRaw,
  type ReviewContributionNode,
} from "@/lib/pull-requests";

const NOW = new Date("2026-11-05T12:00:00Z");

function pr(
  n: number,
  overrides: Partial<PullRequestNode> & { reviewer?: [string, string] } = {}
): PullRequestNode {
  const { reviewer, ...rest } = overrides;
  return {
    number: n,
    title: `PR ${n}`,
    url: `https://github.com/me/app/pull/${n}`,
    state: "OPEN",
    isDraft: false,
    createdAt: "2026-11-02T10:00:00Z",
    mergedAt: null,
    closedAt: null,
    additions: 10,
    deletions: 2,
    repository: { nameWithOwner: "me/app" },
    reviews: {
      nodes: reviewer
        ? [{ author: { login: reviewer[0] }, submittedAt: reviewer[1] }]
        : [],
    },
    decisions: { nodes: [] },
    draftEvents: { nodes: [] },
    ...rest,
  };
}

function review(
  state: string,
  repo: string,
  pullRequest: ReviewContributionNode["pullRequest"] = null
): ReviewContributionNode {
  return {
    pullRequestReview: { state },
    repository: { nameWithOwner: repo },
    pullRequest,
  };
}

function raw(partial: Partial<PullRequestRaw>): PullRequestRaw {
  return {
    login: "me",
    inRange: [],
    inRangeTotal: 0,
    openNow: [],
    openTotal: 0,
    openDraftTotal: 0,
    reviews: [],
    reviewsTotal: 0,
    ...partial,
  };
}

describe("summarizePullRequests", () => {
  const merged = pr(1, {
    state: "MERGED",
    createdAt: "2026-10-20T00:00:00Z",
    mergedAt: "2026-10-21T00:00:00Z",
    closedAt: "2026-10-21T00:00:00Z",
    reviewer: ["alice", "2026-10-20T06:00:00Z"],
  });
  const closed = pr(2, {
    state: "CLOSED",
    createdAt: "2026-10-27T00:00:00Z",
    closedAt: "2026-10-28T00:00:00Z",
    repository: { nameWithOwner: "me/lib" },
  });
  const open = pr(3, {
    createdAt: "2026-10-01T00:00:00Z",
    isDraft: true,
    // The author's own review doesn't count as a first review.
    reviewer: ["me", "2026-10-01T01:00:00Z"],
  });

  const summary = summarizePullRequests(
    [
      raw({
        inRange: [merged, closed],
        inRangeTotal: 2,
        openNow: [open],
        openTotal: 1,
        openDraftTotal: 1,
        reviews: [
          review("APPROVED", "o/x", {
            url: "https://github.com/o/x/pull/1",
            author: { login: "alice" },
          }),
          // A second review on the same PR.
          review("APPROVED", "o/x", {
            url: "https://github.com/o/x/pull/1",
            author: { login: "alice" },
          }),
          review("CHANGES_REQUESTED", "o/y", {
            url: "https://github.com/o/y/pull/9",
            author: { login: "bob" },
          }),
        ],
        reviewsTotal: 3,
      }),
    ],
    "30d",
    NOW
  );

  it("counts only merged PRs in repos the user doesn't own as external", () => {
    const own = { state: "MERGED" as const, mergedAt: "2026-10-21T00:00:00Z" };
    const result = summarizePullRequests(
      [
        raw({
          inRange: [
            pr(4, { ...own, repository: { nameWithOwner: "Me/notes" } }),
            pr(5, { ...own, repository: { nameWithOwner: "acme/api" } }),
            pr(6, { repository: { nameWithOwner: "bob/lib" } }),
          ],
          inRangeTotal: 3,
        }),
      ],
      "30d",
      NOW
    );
    expect(result).toMatchObject({ merged: 2, mergedExternal: 1 });
  });

  it("counts outcomes for PRs opened in the range", () => {
    expect(summary).toMatchObject({
      opened: 2,
      merged: 1,
      closed: 1,
      mergeRate: 0.5,
      additions: 20,
      deletions: 4,
      openNow: 1,
      draftsNow: 1,
      sampled: false,
    });
  });

  it("counts drafts across linked accounts without changing the oldest-PR list", () => {
    const oldest = Array.from({ length: 30 }, (_, i) => pr(i + 10));
    const result = summarizePullRequests(
      [
        raw({ openNow: oldest, openTotal: 31, openDraftTotal: 1 }),
        raw({ login: "alt", openTotal: 40, openDraftTotal: 3 }),
      ],
      "30d",
      NOW
    );

    expect(result).toMatchObject({ openNow: 71, draftsNow: 4 });
    expect(result.openList).toHaveLength(8);
    expect(result.openList.every((entry) => !entry.isDraft)).toBe(true);
  });

  it("does not report a partial draft count as the combined total", () => {
    const result = summarizePullRequests(
      [
        raw({ openTotal: 31, openDraftTotal: null }),
        raw({ login: "alt", openTotal: 1, openDraftTotal: 1 }),
      ],
      "30d",
      NOW
    );

    expect(result).toMatchObject({ openNow: 32, draftsNow: null });
  });

  it("measures merge time and first review by someone else", () => {
    expect(summary.medianHoursToMerge).toBe(24);
    expect(summary.medianHoursToFirstReview).toBe(6);
    expect(summary.openList[0]).toMatchObject({
      number: 3,
      ageDays: 35,
      isDraft: true,
      reviewed: false,
    });
  });

  it("lists every calendar week in the range, oldest first", () => {
    const starts = summary.weeks.map((w) => w.weekStart);
    expect(starts).toEqual([...starts].sort());
    expect(starts.at(-1)).toBe("2026-11-02");
    expect(summary.weeks.find((w) => w.weekStart === "2026-10-19")).toEqual({
      weekStart: "2026-10-19",
      opened: 1,
      merged: 1,
    });
  });

  it("includes PRs opened on the Sunday cutoff in the 7-day chart", () => {
    const result = summarizePullRequests(
      [
        raw({
          inRange: [pr(42, { createdAt: "2026-12-06T14:00:00Z" })],
          inRangeTotal: 1,
        }),
      ],
      "7d",
      new Date("2026-12-13T12:00:00Z")
    );

    expect(result.opened).toBe(1);
    expect(result.weeks).toEqual([
      { weekStart: "2026-11-30", opened: 1, merged: 0 },
      { weekStart: "2026-12-07", opened: 0, merged: 0 },
    ]);
  });

  it.each([
    ["30d", "2027-01-05T12:00:00Z", 6, "2027-01-04"],
    ["90d", "2027-03-06T12:00:00Z", 14, "2027-03-01"],
  ] as const)(
    "buckets opens and merges by their own dates for %s",
    (range, now, weeks, lastWeek) => {
      const result = summarizePullRequests(
        [
          raw({
            inRange: [
              pr(42, {
                state: "MERGED",
                createdAt: "2026-12-06T14:00:00Z",
                mergedAt: "2026-12-07T10:00:00Z",
              }),
            ],
            inRangeTotal: 1,
          }),
        ],
        range,
        new Date(now)
      );

      expect(result).toMatchObject({ opened: 1, merged: 1 });
      expect(result.weeks).toHaveLength(weeks);
      expect(result.weeks.slice(0, 2)).toEqual([
        { weekStart: "2026-11-30", opened: 1, merged: 0 },
        { weekStart: "2026-12-07", opened: 0, merged: 1 },
      ]);
      expect(result.weeks.at(-1)).toEqual({
        weekStart: lastWeek,
        opened: 0,
        merged: 0,
      });
    }
  );

  it("does not add a preceding bucket when the cutoff falls on Monday", () => {
    const result = summarizePullRequests(
      [],
      "7d",
      new Date("2026-12-14T12:00:00Z")
    );

    expect(result.weeks).toEqual([
      { weekStart: "2026-12-07", opened: 0, merged: 0 },
      { weekStart: "2026-12-14", opened: 0, merged: 0 },
    ]);
  });

  it("summarises reviews given", () => {
    expect(summary.reviews).toEqual({
      total: 3,
      totalSampled: false,
      prsReviewed: 2,
      participationRate: 1,
      sampled: false,
      approved: 2,
      changesRequested: 1,
      commented: 0,
      topRepos: [
        { repo: "o/x", count: 2 },
        { repo: "o/y", count: 1 },
      ],
    });
  });

  it("counts each reviewed PR by someone else once", () => {
    const own = {
      url: "https://github.com/me/app/pull/4",
      author: { login: "Me" },
    };
    const alts = {
      url: "https://github.com/me/app/pull/5",
      author: { login: "alt" },
    };
    const theirs = {
      url: "https://github.com/o/x/pull/1",
      author: { login: "alice" },
    };
    const reviews = summarizePullRequests(
      [
        raw({
          inRange: [merged, closed, open],
          reviews: [
            review("COMMENTED", "me/app", own),
            review("APPROVED", "o/x", theirs),
            review("COMMENTED", "o/x", null),
          ],
          reviewsTotal: 3,
        }),
        raw({
          login: "alt",
          reviews: [
            review("COMMENTED", "me/app", alts),
            review("APPROVED", "o/x", { ...theirs }),
          ],
          reviewsTotal: 2,
        }),
      ],
      "30d",
      NOW
    ).reviews;
    expect(reviews).toMatchObject({ total: 5, prsReviewed: 1, sampled: false });
    expect(reviews.participationRate).toBeCloseTo(1 / 3);
  });

  it("counts reviews of a deleted account's PRs", () => {
    const reviews = summarizePullRequests(
      [
        raw({
          inRange: [merged],
          reviews: [
            review("APPROVED", "o/x", {
              url: "https://github.com/o/x/pull/2",
              author: null,
            }),
          ],
          reviewsTotal: 1,
        }),
      ],
      "30d",
      NOW
    ).reviews;
    expect(reviews.prsReviewed).toBe(1);
    expect(reviews.participationRate).toBe(1);
  });

  it("has no participation rate without PRs opened in the range", () => {
    const reviews = summarizePullRequests(
      [
        raw({
          reviews: [
            review("APPROVED", "o/x", {
              url: "https://github.com/o/x/pull/1",
              author: { login: "alice" },
            }),
          ],
          reviewsTotal: 1,
        }),
      ],
      "7d",
      NOW
    ).reviews;
    expect(reviews.prsReviewed).toBe(1);
    expect(reviews.participationRate).toBeNull();
  });

  it("flags a sample when there are more reviews than one request returns", () => {
    const reviews = summarizePullRequests(
      [raw({ reviews: [review("APPROVED", "o/x")], reviewsTotal: 140 })],
      "90d",
      NOW
    ).reviews;
    expect(reviews.sampled).toBe(true);
  });

  it("keeps the fields other features read", () => {
    expect(legacyPullRequestFields(summary)).toMatchObject({
      open: 1,
      merged: 1,
      total: 2,
      avgReviewHours: 24,
      avgFirstReviewHours: 6,
      mergeRate: "50%",
    });
  });

  it("flags a sample when GitHub has more PRs than one request returns", () => {
    expect(
      summarizePullRequests(
        [raw({ inRange: [merged], inRangeTotal: 250 })],
        "90d",
        NOW
      ).sampled
    ).toBe(true);
  });

  it("returns empty PR size insights when there are no merged PRs", () => {
    const result = summarizePullRequests(
      [raw({ inRange: [open, closed] })],
      "30d",
      NOW
    );

    expect(result).toMatchObject({
      medianPRSize: null,
      largePRCount: 0,
      largePRShare: null,
      smallPRMedianHours: null,
      largePRMedianHours: null,
    });
  });

  it("calculates median merged PR size and large PR share", () => {
    const sizes = [100, 200, 500, 600];

    const prs = sizes.map((size, index) =>
      pr(index + 10, {
        state: "MERGED",
        mergedAt: "2026-10-21T00:00:00Z",
        additions: size,
        deletions: 0,
      })
    );

    const result = summarizePullRequests(
      [raw({ inRange: prs, inRangeTotal: prs.length })],
      "30d",
      NOW
    );

    expect(result.medianPRSize).toBe(350);
    expect(result.largePRCount).toBe(2);
    expect(result.largePRShare).toBe(0.5);
  });

  it("treats exactly 400 changed lines as a small PR", () => {
    const createdAt = "2026-10-20T00:00:00Z";
    const createdTime = new Date(createdAt).getTime();

    const makeMergedPR = (number: number, size: number, hours: number) =>
      pr(number, {
        state: "MERGED",
        createdAt,
        mergedAt: new Date(createdTime + hours * 60 * 60 * 1000).toISOString(),
        additions: size,
        deletions: 0,
      });

    const prs = [
      makeMergedPR(10, 100, 24),
      makeMergedPR(11, 200, 48),
      makeMergedPR(12, 400, 72),
      makeMergedPR(13, 401, 96),
      makeMergedPR(14, 500, 120),
      makeMergedPR(15, 600, 144),
    ];

    const result = summarizePullRequests(
      [raw({ inRange: prs, inRangeTotal: prs.length })],
      "30d",
      NOW
    );

    expect(result.largePRCount).toBe(3);
    expect(result.largePRShare).toBe(0.5);
    expect(result.smallPRMedianHours).toBe(48);
    expect(result.largePRMedianHours).toBe(120);
  });

  it("hides merge-time comparison when either group has fewer than three PRs", () => {
    const createdAt = "2026-10-20T00:00:00Z";
    const createdTime = new Date(createdAt).getTime();

    const makeMergedPR = (number: number, size: number) =>
      pr(number, {
        state: "MERGED",
        createdAt,
        mergedAt: new Date(createdTime + 24 * 60 * 60 * 1000).toISOString(),
        additions: size,
        deletions: 0,
      });

    const prs = [
      makeMergedPR(10, 100),
      makeMergedPR(11, 200),
      makeMergedPR(12, 401),
      makeMergedPR(13, 500),
      makeMergedPR(14, 600),
    ];

    const result = summarizePullRequests(
      [raw({ inRange: prs, inRangeTotal: prs.length })],
      "30d",
      NOW
    );

    expect(result.smallPRMedianHours).toBeNull();
    expect(result.largePRMedianHours).toBeNull();
  });

  it("dedupes PRs seen through several linked accounts", () => {
    const both = summarizePullRequests(
      [
        raw({ inRange: [merged] }),
        raw({ login: "alt", inRange: [{ ...merged }] }),
      ],
      "30d",
      NOW
    );
    expect(both.opened).toBe(1);
  });
});

describe("helpers", () => {
  it("finds the Monday of a week in UTC", () => {
    expect(weekStart(new Date("2026-11-08T23:00:00Z")).toISOString()).toBe(
      "2026-11-02T00:00:00.000Z"
    );
  });

  it("takes the median of odd and even lists", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  it("interpolates percentiles between closest ranks", () => {
    expect(percentile([], 0.9)).toBeNull();
    expect(percentile([7], 0.9)).toBe(7);
    expect(percentile([40, 10, 30, 20], 0.9)).toBeCloseTo(37);
  });

  it("scopes all searches to an org or away from excluded ones", () => {
    expect(pullRequestQueries("me", "2026-10-01", { org: "acme" }).open).toBe(
      "is:pr author:me is:open org:acme sort:created-asc"
    );
    expect(
      pullRequestQueries("me", "2026-10-01", {
        org: "acme",
        excludedOrgs: ["other"],
      }).openDrafts
    ).toBe("is:pr author:me is:open org:acme draft:true");
    expect(
      pullRequestQueries("alt", "2026-10-01", {
        excludedOrgs: ["a", "b"],
      }).openDrafts
    ).toBe("is:pr author:alt is:open -org:a -org:b draft:true");
    expect(
      pullRequestQueries("me", "2026-10-01", { excludedOrgs: ["a", "b"] })
        .inRange
    ).toBe(
      "is:pr author:me created:>=2026-10-01 -org:a -org:b sort:created-desc"
    );
  });
});

describe("review latency", () => {
  const at = (hour: number) =>
    new Date(Date.UTC(2026, 10, 2, hour)).toISOString();
  const decision = (
    state: "APPROVED" | "CHANGES_REQUESTED",
    login: string,
    hour: number
  ) => ({ state, submittedAt: at(hour), author: { login } });
  const ready = (hour: number) => ({
    __typename: "ReadyForReviewEvent" as const,
    createdAt: at(hour),
  });
  const toDraft = (hour: number) => ({
    __typename: "ConvertToDraftEvent" as const,
    createdAt: at(hour),
  });
  const summarize = (overrides: Parameters<typeof pr>[1]) =>
    summarizePullRequests(
      [raw({ inRange: [pr(1, { createdAt: at(0), ...overrides })] })],
      "30d",
      NOW
    );
  const merged = (hour: number) => ({
    state: "MERGED" as const,
    mergedAt: at(hour),
  });

  it.each([
    ["opened as a draft, then marked ready", false, [ready(4)], 6],
    ["converted to draft midway and back", false, [ready(7), toDraft(2)], 5],
    [
      "back to draft before and ready after the review",
      false,
      [toDraft(8), ready(12)],
      8,
    ],
    ["still a draft since opening", true, [], 0],
    ["still a draft after converting", true, [toDraft(3)], 3],
  ])("excludes draft time: %s", (_, isDraft, nodes, hours) => {
    const result = summarize({
      isDraft,
      draftEvents: { nodes },
      reviewer: ["alice", at(10)],
    });
    expect(result.medianHoursToFirstReview).toBe(hours);
  });

  it("has no latency figures without a review by someone else", () => {
    const empty = {
      medianHoursToFirstReview: null,
      p90HoursToFirstReview: null,
      medianHoursApprovalToMerge: null,
      p90HoursApprovalToMerge: null,
      medianReviewCycles: null,
      p90ReviewCycles: null,
    };
    expect(summarize(merged(5))).toMatchObject(empty);
    expect(
      summarize({
        ...merged(5),
        reviewer: ["Me", at(1)],
        decisions: { nodes: [decision("APPROVED", "Me", 1)] },
      })
    ).toMatchObject(empty);
  });

  it("counts two reviewers in one round as one cycle", () => {
    const result = summarize({
      ...merged(10),
      decisions: {
        nodes: [
          decision("APPROVED", "alice", 2),
          decision("APPROVED", "bob", 4),
          // Left after the merge.
          decision("APPROVED", "alice", 11),
        ],
      },
    });
    expect(result).toMatchObject({
      medianReviewCycles: 1,
      medianHoursApprovalToMerge: 8,
    });
  });

  it("starts one new cycle when both reviewers decide again", () => {
    const result = summarize({
      decisions: {
        nodes: [
          decision("CHANGES_REQUESTED", "alice", 1),
          decision("CHANGES_REQUESTED", "bob", 2),
          decision("APPROVED", "alice", 3),
          decision("APPROVED", "bob", 4),
        ],
      },
    });
    expect(result.medianReviewCycles).toBe(2);
  });

  it("ignores reviews from the user's other linked account", () => {
    const mine = pr(1, {
      createdAt: at(0),
      ...merged(5),
      reviewer: ["me-too", at(1)],
      decisions: { nodes: [decision("APPROVED", "me-too", 1)] },
    });
    expect(
      summarizePullRequests(
        [raw({ inRange: [mine] }), raw({ login: "me-too" })],
        "30d",
        NOW
      )
    ).toMatchObject({
      medianHoursToFirstReview: null,
      medianHoursApprovalToMerge: null,
      medianReviewCycles: null,
    });
  });

  it("measures from the approval that stood after requested changes", () => {
    const result = summarize({
      ...merged(10),
      decisions: {
        nodes: [
          decision("APPROVED", "alice", 6),
          decision("CHANGES_REQUESTED", "alice", 2),
        ],
      },
    });
    expect(result).toMatchObject({
      medianReviewCycles: 2,
      medianHoursApprovalToMerge: 4,
    });
  });

  it("excludes draft time between approval and merge", () => {
    const result = summarize({
      ...merged(10),
      draftEvents: { nodes: [toDraft(3), ready(8)] },
      decisions: { nodes: [decision("APPROVED", "alice", 2)] },
    });
    expect(result.medianHoursApprovalToMerge).toBe(3);
  });

  it("only excludes the part of a draft period after the approval", () => {
    const result = summarize({
      ...merged(10),
      draftEvents: { nodes: [toDraft(2), ready(6)] },
      decisions: { nodes: [decision("APPROVED", "alice", 4)] },
    });
    expect(result.medianHoursApprovalToMerge).toBe(4);
  });

  it("has no approval-to-merge time when changes were requested last", () => {
    const result = summarize({
      ...merged(10),
      decisions: {
        nodes: [
          decision("APPROVED", "alice", 2),
          decision("CHANGES_REQUESTED", "bob", 4),
        ],
      },
    });
    expect(result.medianHoursApprovalToMerge).toBeNull();
    expect(result.medianReviewCycles).toBe(1);
  });
});
