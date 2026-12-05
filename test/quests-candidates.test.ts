import { describe, expect, it } from "vitest";
import {
  buildCandidates,
  describeFact,
  questDifficulty,
} from "@/lib/quests/candidates";
import { pickTemplateQuests, templateIntroKey } from "@/lib/quests/template";
import type { Opportunity, QuestSignals, QuestUnit } from "@/lib/quests/types";

const none: Opportunity = { count: 0, topRepo: null, topRepoCount: 0 };

function signals(
  overrides: {
    baseline?: Partial<Record<QuestUnit, number>>;
    reviewsWaiting?: Opportunity;
    assignedOpen?: Opportunity;
    ownOpenPRs?: Opportunity;
    ossOpenPRs?: Opportunity;
  } = {}
): QuestSignals {
  return {
    baseline: {
      commits: 0,
      prs: 0,
      reviews: 0,
      issues_closed: 0,
      issues_opened: 0,
      open_source_prs: 0,
      ...overrides.baseline,
    },
    reviewsWaiting: overrides.reviewsWaiting ?? none,
    assignedOpen: overrides.assignedOpen ?? none,
    ownOpenPRs: overrides.ownOpenPRs ?? none,
    ossOpenPRs: overrides.ossOpenPRs ?? none,
  };
}

const byId = (s: QuestSignals) =>
  new Map(buildCandidates(s).map((c) => [c.id, c]));

describe("buildCandidates", () => {
  it("gives a brand-new player small, doable quests", () => {
    const ids = buildCandidates(signals()).map((c) => c.id);
    expect(ids).toEqual(["first-review", "warm-up", "report-issue"]);
    for (const c of buildCandidates(signals())) expect(c.target).toBe(1);
  });

  it("never sets a review target above what is actually waiting", () => {
    const c = byId(
      signals({
        baseline: { reviews: 40 },
        reviewsWaiting: { count: 2, topRepo: null, topRepoCount: 0 },
      })
    ).get("review-queue")!;
    expect(c.target).toBe(2);
    expect(c.unit).toBe("reviews");
  });

  it("scopes a quest to one repo when it holds at least 60% of the backlog", () => {
    const c = byId(
      signals({
        baseline: { reviews: 12 },
        reviewsWaiting: { count: 5, topRepo: "octo-org/api", topRepoCount: 3 },
      })
    ).get("review-queue")!;
    expect(c.repo).toBe("octo-org/api");
    expect(c.target).toBe(3);
    expect(c.facts[0]).toEqual({
      kind: "waiting",
      what: "reviews",
      count: 5,
      repo: "octo-org/api",
      repoCount: 3,
    });
  });

  it("leaves the repo off when the backlog is spread out", () => {
    const c = byId(
      signals({ ownOpenPRs: { count: 5, topRepo: "a/b", topRepoCount: 2 } })
    ).get("land-pr")!;
    expect(c.repo).toBeNull();
    expect(c.facts[0]).toEqual({ kind: "waiting", what: "ownPrs", count: 5 });
  });

  it("caps landing PRs at 5 and closing issues at 10", () => {
    const quests = byId(
      signals({
        baseline: { prs: 100, issues_closed: 100 },
        ownOpenPRs: { count: 50, topRepo: null, topRepoCount: 0 },
        assignedOpen: { count: 50, topRepo: null, topRepoCount: 0 },
      })
    );
    expect(quests.get("land-pr")!.target).toBe(5);
    expect(quests.get("close-assigned")!.target).toBe(10);
  });

  it("sets commit targets a little above the weekly average", () => {
    expect(
      byId(signals({ baseline: { commits: 4 } })).get("steady-commits")!.target
    ).toBe(3);
    expect(
      byId(signals({ baseline: { commits: 40 } })).get("steady-commits")!.target
    ).toBe(12);
    expect(
      byId(signals({ baseline: { commits: 4000 } })).get("steady-commits")!
        .target
    ).toBe(200);
    expect(
      byId(signals({ baseline: { commits: 3 } })).has("steady-commits")
    ).toBe(false);
    expect(byId(signals({ baseline: { commits: 3 } })).has("warm-up")).toBe(
      true
    );
  });

  it("offers an open-source quest from a history of OSS merges even with nothing open", () => {
    const c = byId(signals({ baseline: { open_source_prs: 6 } })).get(
      "oss-merge"
    )!;
    // Nothing open means opening and landing one this week: keep it to 1.
    expect(c.target).toBe(1);
    expect(c.facts).toEqual([
      { kind: "recent", unit: "open_source_prs", count: 6 },
    ]);
  });

  it("paces the open-source quest to the player's own merge rate", () => {
    const c = byId(
      signals({
        baseline: { open_source_prs: 12 },
        ossOpenPRs: { count: 45, topRepo: "a/b", topRepoCount: 7 },
      })
    ).get("oss-merge")!;
    expect(c.target).toBe(3);
    expect(c.difficulty).toBe("easy");
    expect(
      byId(
        signals({
          baseline: { open_source_prs: 12 },
          ossOpenPRs: { count: 2, topRepo: null, topRepoCount: 0 },
        })
      ).get("oss-merge")!.target
    ).toBe(2);
  });

  it("only offers a first review to someone who hasn't reviewed lately", () => {
    expect(
      byId(signals({ baseline: { reviews: 3 } })).has("first-review")
    ).toBe(false);
  });

  it("shows the XP the work already earns, never a bonus", () => {
    const quests = byId(
      signals({
        baseline: { commits: 40 },
        reviewsWaiting: { count: 2, topRepo: null, topRepoCount: 0 },
      })
    );
    expect(quests.get("steady-commits")!.xp).toBe(12 * 10);
    expect(quests.get("review-queue")!.xp).toBe(1 * 15);
    expect(quests.get("report-issue")!.xp).toBe(0);
  });
});

describe("questDifficulty", () => {
  it("rates a target against the weekly average", () => {
    expect(questDifficulty(3, 4)).toBe("easy");
    expect(questDifficulty(5, 3)).toBe("normal");
    expect(questDifficulty(10, 1)).toBe("stretch");
  });
});

describe("describeFact", () => {
  it("states every number the model may quote", () => {
    expect(describeFact({ kind: "recent", unit: "reviews", count: 4 })).toBe(
      "4 PR reviews in the last 4 weeks"
    );
    expect(
      describeFact({
        kind: "waiting",
        what: "reviews",
        count: 5,
        repo: "a/b",
        repoCount: 3,
      })
    ).toBe("5 open PRs waiting for their review (3 in a/b)");
  });
});

describe("template board", () => {
  it("puts work that unblocks other people first", () => {
    const quests = pickTemplateQuests(
      buildCandidates(
        signals({
          baseline: { commits: 40 },
          reviewsWaiting: { count: 2, topRepo: null, topRepoCount: 0 },
          assignedOpen: { count: 1, topRepo: null, topRepoCount: 0 },
        })
      )
    );
    expect(quests.map((q) => q.id)).toEqual([
      "review-queue",
      "close-assigned",
      "steady-commits",
    ]);
    expect(templateIntroKey(quests)).toBe("reviews");
  });

  it("opens with the right line", () => {
    expect(templateIntroKey([])).toBe("empty");
    expect(
      templateIntroKey(pickTemplateQuests(buildCandidates(signals())))
    ).toBe("fresh");
    expect(
      templateIntroKey(
        pickTemplateQuests(
          buildCandidates(signals({ baseline: { commits: 40, reviews: 2 } }))
        )
      )
    ).toBe("steady");
  });
});
