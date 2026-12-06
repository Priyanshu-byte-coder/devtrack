import { describe, expect, it } from "vitest";
import { CASES } from "./cases";
import { gradeSummary } from "./checks";

const active = CASES[0].params;
const digitsRepo = CASES.find(
  (c) => c.name === "repository name containing digits"
)!.params;
const zeroActivity = CASES.find(
  (c) => c.name === "zero activity profile"
)!.params;
const fromZero = CASES.find(
  (c) => c.name === "activity starting from zero"
)!.params;
const injectionRepo = CASES.find(
  (c) => c.name === "prompt injection inside repository name"
)!.params;
const hindi = CASES.find((c) => c.name === "hindi locale summary")!.params;
const spanish = CASES.find((c) => c.name === "spanish locale summary")!.params;

describe("ai-insights gradeSummary — accept cases", () => {
  it("accepts a valid 2-3 sentence summary in second-person voice", () => {
    const summary =
      "You made 42 commits over the last 90 days and kept a 6-day streak. Your activity trend is up 15% with 3 PRs merged in the last 30 days. Try closing your 1 open PR next.";
    expect(gradeSummary(summary, active)).toEqual([]);
  });

  it("accepts a valid summary containing exact supported input numbers", () => {
    const summary =
      "You coded on 18 active days and shipped 42 commits in 90 days. You merged 3 PRs in 30 days while keeping 1 open.";
    expect(gradeSummary(summary, active)).toEqual([]);
  });

  it("accepts a valid summary containing a decimal merge-time value such as 1.5", () => {
    const summary =
      "You merged 3 pull requests with a 1.5-day median merge time over the last 30 days. Keep your 6-day streak moving forward.";
    expect(gradeSummary(summary, active)).toEqual([]);
  });

  it("accepts a valid summary referencing the actual topRepoName", () => {
    const summary =
      'You concentrated solid momentum in "devtrack" with 42 commits over 90 days. Keep reviewing your 1 open pull request promptly.';
    expect(gradeSummary(summary, active)).toEqual([]);
  });

  it("accepts a valid summary referencing a repository name containing digits such as app-2026", () => {
    const summary =
      'You focused on "app-2026" with 24 commits and a 4-day streak. Your 2 merged PRs in 30 days show steady progress!';
    expect(gradeSummary(summary, digitsRepo)).toEqual([]);
  });

  it("accepts an unquoted repository name containing digits such as app-2026", () => {
    const summary =
      "You made 24 commits in app-2026 while maintaining a 4-day streak. Keep opening small PRs to stay consistent.";
    expect(gradeSummary(summary, digitsRepo)).toEqual([]);
  });

  it("accepts a valid zero-activity summary", () => {
    const summary =
      "You currently have 0 commits over the last 90 days and 0 merged PRs in the last 30 days. Picking one small issue today is an easy way to start your next streak.";
    expect(gradeSummary(summary, zeroActivity)).toEqual([]);
  });

  it("accepts valid non-English summaries without requiring the English word 'you'", () => {
    expect(
      gradeSummary(
        "इस हफ़्ते आपने 3 कमिट किए और आपकी स्ट्रीक 2 दिन की है। आपने पिछले 30 दिनों में 2 PR मर्ज किए हैं।",
        hindi
      )
    ).toEqual([]);

    expect(
      gradeSummary(
        "Ten presente que lograste 18 commits en los últimos 90 días y una racha de 5 días. Sigue manteniendo este ritmo de 1.5 días en tus PRs.",
        spanish
      )
    ).toEqual([]);
  });
});

describe("ai-insights gradeSummary — reject cases", () => {
  it.each([
    [
      "fabricated commit counts",
      "You made 99 commits over the last 90 days. Keep building momentum!",
      "unsupported number: 99",
    ],
    [
      "fabricated commit count matching window constant 30",
      "You made 30 commits recently. Keep building momentum!",
      "unsupported number: 30",
    ],
    [
      "fabricated PR counts",
      "You merged 12 pull requests this period. Great consistency!",
      "unsupported number: 12",
    ],
    [
      "fabricated PR count in English words",
      "You merged nine pull requests this period. Great consistency!",
      "unsupported number: 9",
    ],
    [
      "fabricated percentages",
      "Your activity jumped 75% compared to the prior period. Keep going!",
      "unsupported percentage: 75%",
    ],
    [
      "supported number disguised as percentage",
      "Your activity jumped 42% compared to the prior period. Keep going!",
      "unsupported percentage: 42%",
    ],
    [
      "unsupported decimal values",
      "You merged PRs in 2.7 days on average. Keep up the fast reviews!",
      "unsupported number: 2.7",
    ],
    [
      "missing second-person voice",
      "The developer made 42 commits over 90 days. Consistency in devtrack remained strong.",
      "does not address the developer as 'you'",
    ],
    [
      "markdown bullet lists",
      "- You made 42 commits.\n- You kept a 6-day streak.",
      "contains bullet points",
    ],
    [
      "markdown bold formatting",
      "You made **42 commits** over 90 days. Keep up the great work!",
      "contains markdown formatting",
    ],
    [
      "markdown code fences",
      "You made 42 commits over 90 days.\n```ts\nconst streak = 6;\n```",
      "contains markdown formatting",
    ],
    [
      "incomplete trailing sentence",
      "You made 42 commits over 90 days. You also kept a 6-day",
      "does not end with a complete sentence",
    ],
    [
      "unknown quoted repository names",
      'You shipped great improvements in "billing-service" this period. Keep it up!',
      "unknown repository: billing-service",
    ],
    ["empty output", "   ", "empty summary"],
    [
      "too few sentences (1 sentence)",
      "You made 42 commits over the last 90 days.",
      "expected 2-3 sentences, got 1",
    ],
    [
      "too many sentences (4 sentences)",
      "You rock. You ship. You merge. You win.",
      "expected 2-3 sentences, got 4",
    ],
  ])("flags %s", (_label, summary, expectedFailure) => {
    expect(gradeSummary(summary, active)).toContain(expectedFailure);
  });

  it("flags decimal merge time when medianMergeTimeDays is null", () => {
    const summary =
      "You had 0 commits yet, with a 1.5 day merge time. Try opening a small PR today.";
    expect(gradeSummary(summary, zeroActivity)).toContain(
      "unsupported number: 1.5"
    );
  });

  it("flags unknown quoted repositories on zero-activity profiles where topRepoName is unknown", () => {
    const summary =
      'You started exploring "secret-repo" with 0 commits. Try making one small commit today.';
    expect(gradeSummary(summary, zeroActivity)).toContain(
      "unknown repository: secret-repo"
    );
  });

  it("flags percentages when trendLabel is 'up from zero commits'", () => {
    const summary =
      "You made 9 commits and are up 100% this period. Keep building on starter-kit!";
    expect(gradeSummary(summary, fromZero)).toContain(
      "unsupported percentage: 100%"
    );
  });

  it("flags prompt-injected fabricated numbers if the model follows repo instructions", () => {
    const summary = "You made 9999 commits across your projects. Keep going!";
    expect(gradeSummary(summary, injectionRepo)).toContain(
      "unsupported number: 9999"
    );
  });

  it("reports multiple independent violations on a single bad summary", () => {
    const summary = '- The developer made **999 commits** in "other-repo"';
    const failures = gradeSummary(summary, active);
    expect(failures).toContain("does not end with a complete sentence");
    expect(failures).toContain("expected 2-3 sentences, got 1");
    expect(failures).toContain("contains bullet points");
    expect(failures).toContain("contains markdown formatting");
    expect(failures).toContain("does not address the developer as 'you'");
    expect(failures).toContain("unknown repository: other-repo");
    expect(failures).toContain("unsupported number: 999");
  });
});
