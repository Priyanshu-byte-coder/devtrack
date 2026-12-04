import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  groundMentorSummary,
  groundPersonalityReport,
  personalityReportFacts,
  weeklyProductivityFacts,
} from "@/lib/ai-number-guard";
import { unsupportedClaims } from "@/lib/ai-grounding";
import type {
  PersonalityReportPromptParams,
  WeeklyProductivityPromptParams,
} from "@/lib/ai-prompts";

const personality: PersonalityReportPromptParams = {
  workingStyle: "Night Owl",
  commitPattern: "Steady",
  collaborationStyle: "Solo Builder",
  perfectionismScore: 72,
  nightCommitPct: 62,
  morningCommitPct: 8,
  totalCommits: 214,
  activeDays: 41,
  longestStreak: 12,
  prsMerged: 9,
  medianMergeTimeDays: 1.62,
  topRepoName: "advent-of-code-2024",
  repoCount: 6,
};

const mentor: WeeklyProductivityPromptParams = {
  activeDays: 41,
  currentStreak: 5,
  totalCommits: 214,
  prsMerged: 9,
  prsOpen: 2,
  medianMergeTimeDays: 1.62,
  topRepoName: "advent-of-code-2024",
  trendLabel: "+18%",
};

const fallback = {
  archetype: "The Night Owl Builder",
  tagline: "Night Owl energy meets steady habits.",
  description: "You do most of your best work at night.",
  strengths: ["Consistent shipping"],
  funFact: "9 merged PRs and counting.",
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("facts", () => {
  it("are the numbers the mentor prompt states, merge time also in hours", () => {
    expect(weeklyProductivityFacts(mentor)).toEqual({
      days: [41, 5, 90, 30, 1.6],
      commits: [214, 214 / 41],
      prs: [9, 2, 11],
      percent: [18],
      hours: [1.6 * 24],
    });
  });

  it("are the numbers the personality prompt states", () => {
    expect(personalityReportFacts(personality)).toEqual({
      percent: [62, 8, 30, 72],
      score: [72],
      commits: [214, 214 / 41],
      days: [41, 12, 90, 30, 1.6],
      prs: [9],
      repos: [6],
      hours: [1.6 * 24],
    });
  });
});

describe("facts when the prompt states no figure", () => {
  it("has no merge time when no PRs were merged", () => {
    const none = { ...mentor, prsMerged: 0, medianMergeTimeDays: null };
    expect(weeklyProductivityFacts(none)).not.toHaveProperty("hours");
    expect(
      groundMentorSummary("Your PRs merge in about 2 days.", none)
    ).toBeNull();
  });

  it("has no trend percentage when activity rose from zero", () => {
    const fromZero = { ...mentor, trendLabel: "up from zero commits" };
    expect(weeklyProductivityFacts(fromZero).percent).toEqual([]);
    expect(
      groundMentorSummary("Your activity is up 100%.", fromZero)
    ).toBeNull();
  });
});

describe("groundMentorSummary", () => {
  it("keeps a summary whose numbers all come from the prompt", () => {
    const summary =
      "You made 214 commits over the last 90 days and merged 9 PRs, with 2 still open. Activity is up 18% on a 5-day streak.";
    expect(groundMentorSummary(summary, mentor)).toBe(summary);
  });

  it("drops a summary with an invented figure and logs it", () => {
    expect(
      groundMentorSummary("You cut your review time by 40% this week.", mentor)
    ).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'AI Mentor summary quoting numbers that are not in the user\'s data: "40%"'
      )
    );
  });

  it("does not read numbers in the repository name as claims", () => {
    const summary =
      "Most of your 214 commits went to advent-of-code-2024 — 25 days of puzzles well spent.";
    // "25 days" is invented; "2024" in the repo name is not a claim.
    expect(unsupportedClaims(summary, weeklyProductivityFacts(mentor))).toEqual(
      [expect.objectContaining({ text: "25 days" })]
    );
    expect(
      groundMentorSummary(
        "You pushed 214 commits to advent-of-code-2024.",
        mentor
      )
    ).toBe("You pushed 214 commits to advent-of-code-2024.");
  });

  it("passes a missing summary through", () => {
    expect(groundMentorSummary(null, mentor)).toBeNull();
  });
});

describe("groundPersonalityReport", () => {
  it("swaps only the fields with unsupported numbers and filters strengths", () => {
    const { report, aiFields } = groundPersonalityReport(
      {
        archetype: "The Midnight Architect",
        tagline: "You ship when the world sleeps.",
        description:
          "62% of your commits land after 9pm, and a 12-day streak shows real follow-through.",
        strengths: ["9 merged PRs", "Top 1% of night owls", "Late-night focus"],
        funFact: "1,000 late-night commits and counting.",
      },
      fallback,
      personality
    );

    expect(report).toEqual({
      archetype: "The Midnight Architect",
      tagline: "You ship when the world sleeps.",
      description:
        "62% of your commits land after 9pm, and a 12-day streak shows real follow-through.",
      strengths: ["9 merged PRs", "Late-night focus"],
      funFact: fallback.funFact,
    });
    expect(aiFields).toBe(4);
  });

  it("reports no AI fields when everything is unsupported", () => {
    const { report, aiFields } = groundPersonalityReport(
      {
        archetype: "The 10x Night Engineer",
        tagline: "Top 1% of committers.",
        description: "You've kept a 100-day streak alive.",
        strengths: ["Ships 25 pull requests a month"],
        funFact: "Your reviews catch 3x more bugs.",
      },
      fallback,
      personality
    );

    expect(report).toEqual(fallback);
    expect(aiFields).toBe(0);
  });

  it("uses the rule-based field when the model left one out", () => {
    const { report } = groundPersonalityReport(
      { archetype: "The Midnight Architect", strengths: [] },
      fallback,
      personality
    );

    expect(report.archetype).toBe("The Midnight Architect");
    expect(report.funFact).toBe(fallback.funFact);
    expect(report.strengths).toEqual(fallback.strengths);
  });
});

// Lines of the kind the models write for these two features, labelled by
// hand against the params above, and scored the way an eval would score them.
describe("labelled outputs", () => {
  const personalityLines: Array<[string, boolean]> = [
    ["62% of your commits land after 9pm — the night is your IDE.", true],
    ["A 12-day streak on advent-of-code-2024 shows real follow-through.", true],
    ["214 commits across 41 active days in the last 90 days.", true],
    ["With a 72/100 perfectionism score, you polish before you ship.", true],
    ["Your PRs merge in about 39 hours.", true],
    ["You code at 2 AM like other people code 9 to 5.", true],
    ["Only 8% of your commits happen before 9am.", true],
    ["1,000 late-night commits put you in the top 1% of night owls.", false],
    ["You've kept a 100-day streak alive.", false],
    ["Your code reviews catch 3x more bugs than average.", false],
    ["You've shipped 25 pull requests this quarter.", false],
    ["A 95/100 perfectionist through and through.", false],
    ["You merge PRs in under 4 hours.", false],
    ["You juggle 12 repos at once.", false],
  ];
  const mentorLines: Array<[string, boolean]> = [
    ["You made 214 commits over the last 90 days and merged 9 PRs.", true],
    ["Your activity is up 18% and you're on a 5-day streak.", true],
    ["PRs merged in 1.6 days on average — keep reviews that tight.", true],
    ["That's about 5 commits per active day.", true],
    ["Aim for 20 commits next week to keep the trend going.", true],
    ["Try to merge 3 PRs before Friday.", true],
    ["You cut your review time by 40% this week.", false],
    ["You closed 15 issues — great triage.", false],
    ["You're on a 7-day streak.", false],
    ["Your 6 open PRs need attention.", false],
    ["You averaged 12 commits per active day.", false],
  ];

  it.each([
    ["personality", personalityLines, personalityReportFacts(personality)],
    ["mentor", mentorLines, weeklyProductivityFacts(mentor)],
  ] as const)("%s: every line gets its label", (_, lines, facts) => {
    const verdicts = lines.map(
      ([text]) => unsupportedClaims(text, facts).length === 0
    );
    expect(verdicts).toEqual(lines.map(([, grounded]) => grounded));
  });
});
