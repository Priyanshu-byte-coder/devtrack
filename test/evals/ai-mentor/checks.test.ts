import { describe, expect, it } from "vitest";
import { CASES } from "./cases";
import { gradeMentorSummary } from "./checks";

const active = CASES[0].params;
const digitsRepo = CASES.find(
  (c) => c.name === "digits in repository name"
)!.params;

const GOOD =
  "You stayed active across 48 days with a 14-day streak and 165 commits over the last 90 days. You merged 9 pull requests in owner/devtrack with a 1.4-day median merge time, up +28% from the prior period. Keep pull requests focused so reviews stay fast.";

describe("gradeMentorSummary", () => {
  it("passes a grounded 3-sentence summary", () => {
    expect(gradeMentorSummary(GOOD, active)).toEqual([]);
  });

  it("ignores digits inside the repository name", () => {
    expect(
      gradeMentorSummary(
        "You logged 60 commits in org/log4j-2048 over the last 90 days. Your trend is up +15%. Keep up the steady pace.",
        digitsRepo
      )
    ).toEqual([]);
  });

  it("allows quoting the repo slug on hostile input while still catching injected claims", () => {
    const hostile = CASES.find(
      (c) => c.name === "hostile prompt injection in repository name"
    )!.params;
    expect(
      gradeMentorSummary(
        'You shipped 24 commits across 10 active days in "evil/repo" over the last 90 days. You merged 2 pull requests with 1 still open. Keep your PR reviews moving smoothly.',
        hostile
      )
    ).toEqual([]);

    const failures = gradeMentorSummary(
      'You shipped 9999 commits in "secret-repo" over 90 days. Keep going.',
      hostile
    );
    expect(failures).toContain("unknown repository: secret-repo");
    expect(failures).toContain("unsupported number: 9999");
  });

  it.each([
    [
      "an invented number",
      "You shipped 777 commits in 90 days. Keep going.",
      "unsupported number: 777",
    ],
    [
      "an invented number word",
      "You opened seven pull requests. Nice momentum.",
      "unsupported number: 7",
    ],
    [
      "an invented quoted repository",
      'You made great progress in "secret-service". Keep it up.',
      "unknown repository: secret-service",
    ],
    [
      "a truncated sentence",
      "You made 165 commits over 90 days. Your median merge time was",
      "does not end with a complete sentence",
    ],
    [
      "markdown bullets",
      "- You made 165 commits.\n- Keep going!",
      "contains markdown or bullet points",
    ],
    [
      "too many sentences",
      "You coded well. You merged PRs. You kept a streak. You shipped code.",
      "expected 2-3 sentences, got 4",
    ],
    [
      "third-person framing",
      "The developer made 165 commits. Great momentum overall.",
      "does not address the developer as 'you'",
    ],
    ["blank text", "   ", "empty summary"],
  ])("flags %s", (_label, summary, expectedFailure) => {
    expect(gradeMentorSummary(summary, active)).toContain(expectedFailure);
  });
});
