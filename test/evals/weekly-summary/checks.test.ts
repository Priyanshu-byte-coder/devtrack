import { describe, expect, it } from "vitest";
import { CASES } from "./cases";
import { gradeSummary } from "./checks";

const busy = CASES[0].metrics;
const digitsRepo = CASES.find((c) => c.name === "digits in repo name")!.metrics;
const partialWeek = CASES.find(
  (c) => c.name === "partial week with owner-prefixed repo"
)!.metrics;

const GOOD =
  "You made 42 commits this week, 12 more than last week. You merged 5 pull requests and kept a 14-day streak. Keep your changes in devtrack small so reviews stay quick.";

describe("gradeSummary", () => {
  it("passes a grounded summary", () => {
    expect(gradeSummary(GOOD, busy)).toEqual([]);
  });

  it("allows a correctly computed percentage", () => {
    expect(
      gradeSummary("Your commits rose 40% this week. Nice work.", busy)
    ).toEqual([]);
  });

  it("allows a percentage to one decimal place or rounded to a whole number", () => {
    const metrics = {
      ...busy,
      commits: { ...busy.commits, current: 9, previous: 8, delta: 1 },
    };
    for (const percentage of [12.5, 13]) {
      expect(
        gradeSummary(
          `Your commits rose ${percentage}% this week. Nice work.`,
          metrics
        )
      ).toEqual([]);
    }
    expect(
      gradeSummary("Your commits rose 12.6% this week. Nice work.", metrics)
    ).toContain("unsupported number: 12.6");
  });

  it("ignores digits that belong to the repository name", () => {
    expect(
      gradeSummary(
        "You focused on log4j-2048 this week. Nice work.",
        digitsRepo
      )
    ).toEqual([]);
  });

  it("allows daysIntoWeek and short repo names derived from owner/repo", () => {
    expect(
      gradeSummary(
        "Through 3 days this week, you made 10 commits in log4j-2048. Nice work.",
        partialWeek
      )
    ).toEqual([]);
  });

  it("flags prs.lastWeek.opened because the prompt never sends it to Claude", () => {
    const metrics = {
      ...busy,
      prs: {
        thisWeek: { opened: 1, merged: 1 },
        lastWeek: { opened: 9, merged: 2 },
      },
    };
    expect(
      gradeSummary("You opened 9 pull requests last week. Nice work.", metrics)
    ).toContain("unsupported number: 9");
  });

  it.each([
    [
      "an invented count",
      "You made 57 commits this week. Nice work.",
      "unsupported number: 57",
    ],
    [
      "an invented count in words",
      "You merged nine pull requests. Nice work.",
      "unsupported number: 9",
    ],
    [
      "an invented repository",
      'You shipped a lot in "billing-service". Nice work.',
      "unknown repository: billing-service",
    ],
    [
      "a cut-off sentence",
      "You made 42 commits this week. You also merged",
      "does not end with a complete sentence",
    ],
    [
      "bullet points",
      "- You made 42 commits.\n- You merged 5 pull requests.",
      "contains markdown or bullet points",
    ],
    [
      "too many sentences",
      "You rock. You ship. You merge. You win.",
      "expected 2-3 sentences, got 4",
    ],
    [
      "third person",
      "The developer made 42 commits. It was a good week.",
      "does not address the developer as 'you'",
    ],
    ["an empty reply", "   ", "empty summary"],
  ])("flags %s", (_label, summary, failure) => {
    expect(gradeSummary(summary, busy)).toContain(failure);
  });
});

describe("gradeSummary with non-ASCII hyphens", () => {
  it("ignores digits in a repository name written with U+2011", () => {
    expect(
      gradeSummary(
        "You focused on log4j\u20112048 this week. Nice work.",
        digitsRepo
      )
    ).toEqual([]);
  });
});
