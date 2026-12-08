import { describe, expect, it } from "vitest";
import type { WeeklyProductivityPromptParams } from "../../../src/lib/ai-prompts";
import { gradeMentorSummary } from "./checks";

const SAMPLE_PARAMS: WeeklyProductivityPromptParams = {
  activeDays: 24,
  currentStreak: 14,
  totalCommits: 96,
  prsMerged: 12,
  prsOpen: 2,
  medianMergeTimeDays: 1.4,
  topRepoName: "devtrack",
  trendLabel: "+35%",
};

const GOOD =
  "You built strong momentum with 96 commits across 24 active days and a 14-day streak. Your 12 merged PRs in devtrack averaged 1.4 days to merge while keeping 2 PRs open. Try wrapping up those open reviews early next week to sustain your +35% pace.";

describe("gradeMentorSummary", () => {
  it("passes a grounded 3-sentence mentor summary", () => {
    expect(gradeMentorSummary(GOOD, SAMPLE_PARAMS)).toEqual([]);
  });

  it("accepts the trend periods the prompt states", () => {
    const summary =
      "You made 96 commits across 24 active days. Your commits rose 35% over the last 45 days. Keep the 14-day streak going.";
    expect(gradeMentorSummary(summary, SAMPLE_PARAMS)).toEqual([]);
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
