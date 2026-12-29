import { describe, expect, it } from "vitest";
import type { WeeklyProductivityPromptParams } from "../../../src/lib/ai-prompts";
import { buildMentorPromptParams, MENTOR_CASES, MENTOR_NOW } from "./cases";
import { gradeMentorSummary } from "./checks";

const SAMPLE_PARAMS: WeeklyProductivityPromptParams = {
  activeDays: 24,
  currentStreak: 14,
  totalCommits: 96,
  prsMerged: 12,
  prsOpen: 2,
  medianMergeTimeDays: 1.4,
  topRepoName: "devtrack",
  trendLabel: "+35% over 17 days",
};

const GOOD =
  "You built strong momentum with 96 commits across 24 active days and a 14-day streak. Your 12 merged PRs in devtrack averaged 1.4 days to merge while keeping 2 PRs open. Try wrapping up those open reviews early next week to sustain your +35% pace.";

describe("gradeMentorSummary", () => {
  it("passes a grounded 3-sentence mentor summary", () => {
    expect(gradeMentorSummary(GOOD, SAMPLE_PARAMS)).toEqual([]);
  });

  it("accepts the trend span the prompt states", () => {
    const summary =
      "You made 96 commits across 24 active days. Your commits rose 35% over 17 days. Keep the 14-day streak going.";
    expect(gradeMentorSummary(summary, SAMPLE_PARAMS)).toEqual([]);
  });

  it("rejects the old fixed 45-day trend period", () => {
    const summary =
      "You made 96 commits across 24 active days. Your commits rose 35% over 45 days. Keep the 14-day streak going.";
    expect(gradeMentorSummary(summary, SAMPLE_PARAMS)).toContain(
      "unsupported number: 45"
    );
  });

  it("flags a quoted repository name when the user has no repository activity", () => {
    const noRepo = { ...SAMPLE_PARAMS, topRepoName: null };
    const summary =
      'You made 96 commits across 24 active days. Your work on "unknown" stands out. Keep shipping.';
    expect(gradeMentorSummary(summary, noRepo)).toContain(
      "unknown repository: unknown"
    );
  });

  it("ignores digits inside the repository name", () => {
    const withDigits = { ...SAMPLE_PARAMS, topRepoName: "log4j-2048" };
    const summary =
      "You shipped 96 commits in log4j-2048 over 24 active days. Your 12 merged PRs kept your 14-day streak alive. Keep scoping changes tightly for fast reviews.";
    expect(gradeMentorSummary(summary, withDigits)).toEqual([]);
  });

  it.each([
    ["empty reply", "   ", "empty summary"],
    [
      "cut-off sentence",
      "You made 96 commits. You merged 12 PRs. Keep going",
      "does not end with a complete sentence",
    ],
    [
      "wrong sentence count",
      "You made 96 commits. Nice work.",
      "expected 3 sentences, got 2",
    ],
    [
      "bullet points",
      "- You made 96 commits.\n- You merged 12 PRs.\n- Keep it up.",
      "contains markdown or bullet points",
    ],
    [
      "third-person voice",
      "The developer made 96 commits. They merged 12 PRs. Reviews were fast.",
      "does not address the developer as 'you'",
    ],
    [
      "invented number",
      "You made 96 commits across 24 active days. You also closed 42 issues. Keep shipping in devtrack.",
      "unsupported number: 42",
    ],
    [
      "invented number word",
      "You made 96 commits across 24 active days. You opened five new repos. Keep shipping in devtrack.",
      "unsupported number: 5",
    ],
    [
      "invented repository",
      'You made 96 commits in "secret-repo". Your 12 PRs merged quickly. Keep shipping.',
      "unknown repository: secret-repo",
    ],
  ])("flags %s", (_label, summary, failure) => {
    expect(gradeMentorSummary(summary, SAMPLE_PARAMS)).toContain(failure);
  });
});

describe("gradeMentorSummary with a median merge time under a day", () => {
  // The prompt states this as "5 hours", so that is the supported figure.
  const fast = { ...SAMPLE_PARAMS, medianMergeTimeDays: 5 / 24 };

  it("accepts the hours the prompt states", () => {
    const summary =
      "You made 96 commits across 24 active days. Your 12 merged PRs took a median of 5 hours to merge. Keep the 14-day streak going.";
    expect(gradeMentorSummary(summary, fast)).toEqual([]);
  });

  it("flags a day figure the prompt never gave", () => {
    const summary =
      "You made 96 commits across 24 active days. Your 12 merged PRs took 0.2 days to merge. Keep the 14-day streak going.";
    expect(gradeMentorSummary(summary, fast)).toContain(
      "unsupported number: 0.2"
    );
  });
});

describe("gradeMentorSummary with non-ASCII hyphens", () => {
  // Verbatim gpt-oss-120b reply for the "digits in repo name" case. It's
  // correct, but the model wrote the repo name with U+2011 instead of "-",
  // so splitting on "log4j-2048" missed it and the grader reported
  // "unsupported number: 4" and "unsupported number: 2048".
  it("passes a live reply that writes the repository name with U+2011", () => {
    const params = buildMentorPromptParams(
      MENTOR_CASES.find((c) => c.name === "digits in repo name")!.metrics,
      MENTOR_NOW
    );
    const reply =
      "Great job getting back into the flow—your current streak is 1 day and you’ve already logged 10 commits in the past 90 days, with 2 PRs merged in the last month in just 1.2 days each. It’s encouraging to see activity rise from zero, especially in your top repo log4j\u20112048, though the overall commit frequency is still modest. To keep the momentum, aim to add another active coding day this week and target at least one more PR, which will help turn this upward trend into a solid, consistent rhythm.";
    expect(gradeMentorSummary(reply, params)).toEqual([]);
  });

  it("accepts a quoted repository name written with U+2010", () => {
    const withDash = { ...SAMPLE_PARAMS, topRepoName: "api-utils" };
    const summary =
      'You made 96 commits across 24 active days. Most landed in "api\u2010utils". Keep shipping.';
    expect(gradeMentorSummary(summary, withDash)).toEqual([]);
  });
});
