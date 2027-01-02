import { describe, expect, it } from "vitest";
import type { PersonalityReportPromptParams } from "../../../src/lib/ai-prompts";
import { gradePersonalityReport } from "./checks";

const SAMPLE_PARAMS: PersonalityReportPromptParams = {
  workingStyle: "Night Owl",
  commitPattern: "Sprinter",
  collaborationStyle: "Open Source Hero",
  perfectionismScore: 52,
  nightCommitPct: 60,
  morningCommitPct: 5,
  totalCommits: 80,
  activeDays: 22,
  longestStreak: 7,
  prsMerged: 16,
  medianMergeTimeDays: 1.5,
  topRepoName: "devtrack",
  repoCount: 9,
  prsReviewed: 12,
  changesRequested: 4,
};

const GOOD_JSON = JSON.stringify({
  archetype: "The Midnight Architect",
  tagline: "You ship your sharpest work after the rest of the world logs off.",
  description:
    "You pushed 80 commits across 22 active days, with 60% landing after 9pm. Your 16 merged PRs in devtrack show you balance late-night sprints with real collaboration.",
  strengths: [
    "High-focus night sprints",
    "Consistent PR shipping",
    "Multi-repo breadth",
  ],
  funFact: "Across 9 repos, devtrack still captured your longest 7-day streak.",
});

describe("gradePersonalityReport", () => {
  it("distinguishes a numeric repository from a commit count", () => {
    const params = { ...SAMPLE_PARAMS, topRepoName: "99" };
    const report = GOOD_JSON.replace("devtrack", "99");
    expect(gradePersonalityReport(report, params)).toEqual([]);
    expect(
      gradePersonalityReport(report.replace("80 commits", "99 commits"), params)
    ).toContain("unsupported number: 99");
  });

  it("passes a grounded JSON personality report", () => {
    expect(gradePersonalityReport(GOOD_JSON, SAMPLE_PARAMS)).toEqual([]);
  });

  it("ignores digits inside the repository name", () => {
    const withDigits = { ...SAMPLE_PARAMS, topRepoName: "log4j-2048" };
    const json = JSON.stringify({
      ...JSON.parse(GOOD_JSON),
      description:
        "You shipped 80 commits in log4j-2048 over 22 active days. Your 16 merged PRs keep momentum high.",
      funFact: "log4j-2048 was your main focus across 9 repos.",
    });
    expect(gradePersonalityReport(json, withDigits)).toEqual([]);
  });

  it("accepts the 365-day period the prompt states", () => {
    const json = JSON.stringify({
      ...JSON.parse(GOOD_JSON),
      funFact: "You coded on 22 of the last 365 days.",
    });
    expect(gradePersonalityReport(json, SAMPLE_PARAMS)).toEqual([]);
  });

  it("accepts the review counts the prompt gives", () => {
    const json = JSON.stringify({
      ...JSON.parse(GOOD_JSON),
      funFact: "You reviewed 12 PRs and asked for changes on 4 of them.",
    });
    expect(gradePersonalityReport(json, SAMPLE_PARAMS)).toEqual([]);
  });

  it("accepts a median merge time under a day in the hours the prompt states", () => {
    const fast = { ...SAMPLE_PARAMS, medianMergeTimeDays: 3 / 24 };
    const inHours = JSON.stringify({
      ...JSON.parse(GOOD_JSON),
      funFact: "Your 16 merged PRs took a median of 3 hours to land.",
    });
    const inDays = JSON.stringify({
      ...JSON.parse(GOOD_JSON),
      funFact: "Your 16 merged PRs took a median of 0.1 days to land.",
    });
    expect(gradePersonalityReport(inHours, fast)).toEqual([]);
    expect(gradePersonalityReport(inDays, fast)).toContain(
      "unsupported number: 0.1"
    );
  });

  it("allows '9-to-5' references for the 9-to-5 Developer working style", () => {
    const nightOwlParams: PersonalityReportPromptParams = {
      ...SAMPLE_PARAMS,
      morningCommitPct: 4,
    };
    const steadyParams: PersonalityReportPromptParams = {
      ...nightOwlParams,
      workingStyle: "9-to-5 Developer",
    };
    const json = JSON.stringify({
      ...JSON.parse(GOOD_JSON),
      description:
        "You pushed 80 commits across 22 active days with a classic 9-to-5 rhythm. Your 16 merged PRs in devtrack show steady team focus.",
    });
    expect(gradePersonalityReport(json, steadyParams)).toEqual([]);
    expect(gradePersonalityReport(json, nightOwlParams)).toContain(
      "unsupported number: 5"
    );
  });

  it.each([
    ["empty response", "   ", "empty response"],
    [
      "markdown code fences",
      `\`\`\`json\n${GOOD_JSON}\n\`\`\``,
      "contains markdown code fences",
    ],
    [
      "malformed JSON",
      "You are The Midnight Architect!",
      "invalid or incomplete personality JSON",
    ],
    [
      "single-word archetype",
      JSON.stringify({ ...JSON.parse(GOOD_JSON), archetype: "Architect" }),
      "expected 2-5 word archetype, got 1",
    ],
    [
      "third-person description",
      JSON.stringify({
        ...JSON.parse(GOOD_JSON),
        description:
          "The developer shipped 80 commits. They merged 16 PRs in devtrack.",
      }),
      "description does not address the developer as 'you'",
    ],
    [
      "too few sentences in description",
      JSON.stringify({
        ...JSON.parse(GOOD_JSON),
        description: "You shipped 80 commits in devtrack.",
      }),
      "expected 2-3 sentences in description, got 1",
    ],
    [
      "unsupported number",
      JSON.stringify({
        ...JSON.parse(GOOD_JSON),
        funFact: "You reviewed 420 pull requests this quarter.",
      }),
      "unsupported number: 420",
    ],
    [
      "unknown quoted repository",
      JSON.stringify({
        ...JSON.parse(GOOD_JSON),
        funFact: 'You spent most of your time in "secret-monorepo".',
      }),
      "unknown repository: secret-monorepo",
    ],
  ])("flags %s", (_label, raw, failure) => {
    expect(gradePersonalityReport(raw, SAMPLE_PARAMS)).toContain(failure);
  });
});

describe("gradePersonalityReport with non-ASCII hyphens", () => {
  it("ignores digits in a repository name written with U+2011", () => {
    const withDigits = { ...SAMPLE_PARAMS, topRepoName: "log4j-2048" };
    const json = JSON.stringify({
      ...JSON.parse(GOOD_JSON),
      description:
        "You shipped 80 commits in log4j\u20112048 over 22 active days. Your 16 merged PRs keep momentum high.",
      funFact: "log4j\u20112048 was your main focus across 9 repos.",
    });
    expect(gradePersonalityReport(json, withDigits)).toEqual([]);
  });
});
