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
  it.each([
    ["99", "99 commits", 99],
    ["team/99", "99 commits in team/99", 99],
    ["9", "99 commits", 99],
    ["99", "99.5 commits", 99.5],
    ["99", "99,000 commits", 99000],
    ["99", "progress in 99 days", 99],
    ["99", "progress on 99 PRs", 99],
    ["99", "progress on 99 open pull requests", 99],
    ["99", "progress on 99% of tasks", 99],
    ["99", "progress from 99 to 42 commits", 99],
    ["99", "`99` commits", 99],
    ["99-day", "a 99-day streak", 99],
    ["ninety-nine", "ninety-nine commits", 99],
    ["99", "99 commits in 99", 99],
  ])("keeps activity numbers for repo %s in %s", (topRepo, claim, n) => {
    expect(
      gradeSummary(`You made ${claim}. Nice work.`, { ...busy, topRepo })
    ).toContain(`unsupported number: ${n}`);
  });

  it.each(["99", "team/99", "`99`", '"99"', "“99”"])(
    "allows a real repository reference to %s",
    (repo) => {
      expect(
        gradeSummary(`You made 42 commits in ${repo}. Nice work.`, {
          ...busy,
          topRepo: "team/99",
        })
      ).toEqual([]);
    }
  );

  it.each([
    "You pushed 42 commits to 99.",
    "You worked on the 99 repository.",
    "Your top repo was 99.",
  ])("recognizes %s", (sentence) => {
    expect(
      gradeSummary(`${sentence} Nice work.`, { ...busy, topRepo: "99" })
    ).toEqual([]);
  });

  it.each(["5", "made", "commits"])(
    "preserves metric attribution for repo %s",
    (topRepo) => {
      expect(
        gradeSummary("You made 5 commits. Nice work.", { ...busy, topRepo })
      ).toContain("metric mismatch: commits");
    }
  );

  it("passes a grounded summary", () => {
    expect(gradeSummary(GOOD, busy)).toEqual([]);
  });

  it.each([
    ["thirteen", 13],
    ["fourteen", 14],
    ["NINETEEN", 19],
    ["fifty", 50],
    ["twenty-one", 21],
    ["twenty three", 23],
    ["twenty-three", 23],
    ["ninety\u2011nine", 99],
  ])("reports %s as a single unsupported count", (words, count) => {
    expect(
      gradeSummary(`You made ${words} commits. Nice work.`, {
        ...busy,
        streak: 7,
      })
    ).toEqual([`unsupported number: ${count}`, "metric mismatch: commits"]);
  });

  it("accepts supported counts without grading their units separately", () => {
    expect(
      gradeSummary(
        "You made forty-nine commits, up from thirty. Your streak is fourteen days.",
        { ...busy, commits: { ...busy.commits, current: 49, delta: 19 } }
      )
    ).toEqual([]);
  });

  it("keeps standalone one in ordinary prose out of the counts", () => {
    expect(
      gradeSummary(
        "This was one of your strongest weeks. You made twelve more commits.",
        { ...busy, activeDays: { thisWeek: 5, lastWeek: 5 } }
      )
    ).toEqual([]);
  });

  it("checks digits and written counts in the same summary", () => {
    expect(
      gradeSummary(
        "You made 42 commits and merged twenty-two PRs. Nice work.",
        busy
      )
    ).toEqual(["unsupported number: 22", "metric mismatch: merged PRs"]);
  });

  it("does not combine counts across punctuation", () => {
    expect(
      gradeSummary("You made thirty, nine more than usual. Nice work.", busy)
    ).toEqual(["unsupported number: 9"]);
  });
  it.each([
    ["merged PRs", "You merged 42 pull requests this week. Nice work."],
    ["commits", "You made 5 commits this week. Nice work."],
    ["opened PRs", "You opened 5 PRs this week. Nice work."],
    ["active days", "You had 14 active days this week. Nice work."],
    ["streak", "This week, you kept a 42-day streak. Nice work."],
  ])("flags a misattributed count for %s", (metric, summary) => {
    expect(gradeSummary(summary, busy)).toContain(`metric mismatch: ${metric}`);
  });

  it.each([
    ["commits", "You made five commits this week. Nice work."],
    ["merged PRs", "You merged forty-two pull requests this week. Nice work."],
    ["opened PRs", "You opened FIVE PRs this week. Nice work."],
    ["active days", "You had fourteen active days this week. Nice work."],
    ["streak", "You kept a forty two-day streak this week. Nice work."],
    ["commits", "You made one commit this week. Nice work."],
    ["commits", "You made zero commits this week. Nice work."],
  ])("flags misattributed written counts for %s", (metric, summary) => {
    expect(gradeSummary(summary, busy)).toEqual([`metric mismatch: ${metric}`]);
  });

  it.each([
    "You made forty-two commits this week. Nice work.",
    "You made forty\u2011two commits this week. Nice work.",
    "You made forty two commits and merged five PRs. Nice work.",
    "You opened six PRs and logged six active days. Nice work.",
    "You kept a fourteen-day streak. Nice work.",
    "You made thirty commits last week. Nice work.",
    "You made twelve more commits this week. Nice work.",
  ])("preserves grounded written counts: %s", (summary) => {
    expect(gradeSummary(summary, busy)).toEqual([]);
  });

  it("preserves explicit one and zero for correctly attributed counts", () => {
    const quiet = CASES.find((c) => c.name === "quieter week")!.metrics;
    expect(
      gradeSummary("You opened one PR and merged zero PRs. Nice work.", quiet)
    ).toEqual([]);
  });

  it("checks a metric followed by a written parenthetical comparison", () => {
    expect(
      gradeSummary(
        "You made five commits (twelve more than last week). Nice work.",
        busy
      )
    ).toEqual(["metric mismatch: commits"]);
    expect(
      gradeSummary(
        "You made forty-two commits (twelve more than last week). Nice work.",
        busy
      )
    ).toEqual([]);
  });

  it.each([
    "You merged 5 pull requests this week. Nice work.",
    "You made 42 commits this week. Nice work.",
    "You opened 6 PRs this week. Nice work.",
    "You had 6 active days this week. Nice work.",
    "This week, you kept a 14-day streak. Nice work.",
    "You made 30 commits last week. Nice work.",
    "You made 12 more commits this week. Nice work.",
    "You made steady progress. Keep it up.",
  ])("preserves grounded or non-specific wording: %s", (summary) => {
    expect(gradeSummary(summary, busy)).toEqual([]);
  });
  it("distinguishes opened PRs from active days", () => {
    const quiet = CASES.find((c) => c.name === "quieter week")!.metrics;

    expect(
      gradeSummary("You opened 2 pull requests this week. Nice work.", quiet)
    ).toContain("metric mismatch: opened PRs");

    expect(
      gradeSummary("You had 1 active day this week. Nice work.", quiet)
    ).toContain("metric mismatch: active days");
  });

  it("accepts correctly attributed zero counts", () => {
    const inactive = CASES.find((c) => c.name === "no activity")!.metrics;

    expect(
      gradeSummary("You made 0 commits this week. Keep going.", inactive)
    ).toEqual([]);
  });

  it("accepts correctly attributed comma-formatted counts", () => {
    const large = CASES.find((c) => c.name === "very large numbers")!.metrics;

    expect(
      gradeSummary("You made 1,200 commits this week. Nice work.", large)
    ).toEqual([]);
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

describe("gradeSummary with multiple metric claims", () => {
  it("flags a misattributed count followed by a parenthetical comparison", () => {
    const failures = gradeSummary(
      "You merged 42 PRs this week (more than last week). Nice work.",
      busy
    );

    expect(failures).toContain("metric mismatch: merged PRs");
  });

  it("accepts a correct count followed by a parenthetical comparison", () => {
    const failures = gradeSummary(
      "You merged 5 PRs this week (more than last week). Nice work.",
      busy
    );

    expect(failures).toEqual([]);
  });
  it("flags incorrect counts followed by a numerical comparison", () => {
    const failures = gradeSummary(
      "You merged 42 PRs this week (2 more than the previous week). Nice work.",
      busy
    );

    expect(failures).toContain("metric mismatch: merged PRs");
  });
  it("checks current claims following a comparison", () => {
    const failures = gradeSummary(
      "You made 42 commits this week, 12 more than last week, and merged 42 PRs. Nice work.",
      busy
    );

    expect(failures).toContain("metric mismatch: merged PRs");
  });
  it("flags swapped counts in an otherwise grounded summary", () => {
    const swapped =
      "You made 5 commits this week, 12 more than last week. You merged 42 pull requests and kept a 14-day streak. Keep your changes in devtrack small so reviews stay quick.";

    const failures = gradeSummary(swapped, busy);

    expect(failures).toContain("metric mismatch: commits");
    expect(failures).toContain("metric mismatch: merged PRs");
  });

  it("flags multiple incorrect claims in one sentence", () => {
    const failures = gradeSummary(
      "You merged 42 PRs and made 5 commits this week. Nice work.",
      busy
    );

    expect(failures).toContain("metric mismatch: merged PRs");
    expect(failures).toContain("metric mismatch: commits");
  });

  it("flags an incorrect opened PR count within a sentence", () => {
    const failures = gradeSummary(
      "You made 42 commits and opened 5 PRs this week. Nice work.",
      busy
    );

    expect(failures).toContain("metric mismatch: opened PRs");
  });

  it("accepts multiple correctly attributed claims", () => {
    expect(
      gradeSummary(
        "You merged 5 PRs and made 42 commits this week. Nice work.",
        busy
      )
    ).toEqual([]);
  });

  it("preserves historical claims within a sentence", () => {
    expect(
      gradeSummary(
        "You made 30 commits last week and merged 5 PRs this week. Nice work.",
        busy
      )
    ).toEqual([]);
  });

  it("preserves comparative wording within a sentence", () => {
    expect(
      gradeSummary(
        "You made 12 more commits than last week and merged 5 PRs. Nice work.",
        busy
      )
    ).toEqual([]);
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

describe("gradeSummary with explicit percentage trends", () => {
  const quiet = CASES.find((c) => c.name === "quieter week")!.metrics;
  const flat = CASES.find((c) => c.name === "identical weeks")!.metrics;
  const newUser = CASES.find((c) => c.name === "brand new user")!.metrics;

  it.each([
    "Your commits fell 40% this week. Nice work.",
    "Your commits rose 14% this week. Nice work.",
    "Your commits increased by 66.7% this week. Nice work.",
  ])("rejects a misleading commit trend: %s", (summary) => {
    expect(gradeSummary(summary, busy)).toContain(
      "metric mismatch: commits trend"
    );
  });

  it("validates shrinking activity in both directions", () => {
    expect(
      gradeSummary("Your commits fell 68% this week. Keep going.", quiet)
    ).toEqual([]);
    expect(
      gradeSummary("Your commits rose 68% this week. Keep going.", quiet)
    ).toContain("metric mismatch: commits trend");
  });

  it("rejects an increase when activity is unchanged", () => {
    expect(
      gradeSummary("Your commits rose 0% this week. Keep going.", flat)
    ).toContain("metric mismatch: commits trend");
  });

  it("rejects a percentage increase from a zero baseline", () => {
    expect(
      gradeSummary("Your commits rose 7% this week. Nice work.", newUser)
    ).toContain("metric mismatch: commits trend");
  });

  it.each([
    "Your commits increased by 40 percent this week. Nice work.",
    "Your merged PRs rose 66.7% this week. Nice work.",
    "Your merged pull requests grew by 67% this week. Nice work.",
    "Your active days rose 20% this week. Nice work.",
    "Your commits rose 40% last week. Nice work.",
  ])("preserves valid or historical wording: %s", (summary) => {
    expect(gradeSummary(summary, busy)).toEqual([]);
  });

  it.each([
    ["merged PRs", "Your merged PRs rose 40% this week. Nice work."],
    ["active days", "Your active days fell 20% this week. Nice work."],
  ])("rejects a misleading %s percentage", (metric, summary) => {
    expect(gradeSummary(summary, busy)).toContain(
      `metric mismatch: ${metric} trend`
    );
  });
});
