import { describe, expect, it } from "vitest";
import {
  extractNumericClaims,
  mergeFacts,
  unsupportedClaims,
  type GroundingFacts,
} from "@/lib/ai-grounding";

const claims = (text: string) =>
  extractNumericClaims(text).map((c) => [c.text, c.value, c.unit, c.bound]);

describe("extractNumericClaims", () => {
  it("reads counts with their units, including filler words", () => {
    expect(
      claims(
        "Merged 4 merged pull requests, 12 open-source repositories and 1,200 lines of code."
      )
    ).toEqual([
      ["4 merged pull requests", 4, "prs", "exact"],
      ["12 open-source repositories", 12, "repos", "exact"],
      ["1,200 lines of code", 1200, "lines", "exact"],
    ]);
  });

  it("reads percentages, multipliers and k/M suffixes", () => {
    expect(
      claims("Cut latency by 40% for 10k+ users, 3x faster, 2M requests")
    ).toEqual([
      ["40%", 40, "percent", "exact"],
      ["10k+ users", 10_000, "users", "atLeast"],
      ["3x", 3, "multiplier", "exact"],
      ["2M requests", 2_000_000, "users", "exact"],
    ]);
  });

  it("reads bounds written as words", () => {
    expect(
      claims(
        "Over 20 PRs, at least 3 repos, about 50 commits and nearly 900 lines"
      )
    ).toEqual([
      ["20 PRs", 20, "prs", "atLeast"],
      ["3 repos", 3, "repos", "atLeast"],
      ["50 commits", 50, "commits", "approx"],
      ["900 lines", 900, "lines", "approx"],
    ]);
  });

  it("reads the +added/-deleted diff stat as two line counts", () => {
    expect(claims("Merged 7 PRs (+3,456/-789 lines).")).toEqual([
      ["3,456 lines", 3456, "lines", "exact"],
      ["789 lines", 789, "lines", "exact"],
      ["7 PRs", 7, "prs", "exact"],
    ]);
  });

  it("ignores versions, years, identifiers and bare numbers", () => {
    expect(
      claims(
        "Built with React 18, Next.js 16, Python 3.11 and ES2022 in 2025 for OAuth2; top 5 in PR #123; v2 shipped."
      )
    ).toEqual([]);
  });

  it("does not read across conjunctions or prepositions", () => {
    expect(claims("Shipped 18 and TypeScript projects")).toEqual([]);
    expect(claims("Ranked 1 of 3 repositories")).toEqual([
      ["3 repositories", 3, "repos", "exact"],
    ]);
  });

  it("ignores clock times, ordinals and targets", () => {
    expect(
      claims(
        "Your 2 AM commits, 11pm pushes and 9:30 standups; your 1st PR; aim for 20 commits and try to merge 3 PRs."
      )
    ).toEqual([]);
  });

  it("reads hyphenated spans, scores out of 100 and hours", () => {
    expect(
      claims("A 30-day streak, a 72/100 score, PRs merged in 38 hours")
    ).toEqual([
      ["30-day", 30, "days", "exact"],
      ["72/100", 72, "score", "exact"],
      ["38 hours", 38, "hours", "exact"],
    ]);
  });

  it("records the precision the number was written with", () => {
    const [claim] = extractNumericClaims("Added 1.2k lines");
    expect(claim.value).toBe(1200);
    expect(claim.precision).toBe(100);
  });
});

describe("unsupportedClaims", () => {
  const facts: GroundingFacts = {
    prs: [7],
    lines: [3456, 789, 1234],
    commits: [52],
    repos: [12],
  };

  it.each([
    ["exact match", "Merged 7 pull requests"],
    ["thousands separator", "Added 3,456 lines"],
    ["rounded with k", "Added 1.2k lines"],
    ["lower bound", "Merged over 5 PRs"],
    ["plus sign", "Merged 5+ PRs"],
    ["approximation within 10%", "About 50 commits"],
  ])("accepts a supported claim: %s", (_, text) => {
    expect(unsupportedClaims(text, facts)).toEqual([]);
  });

  it.each([
    ["wrong count", "Merged 8 pull requests", "8 pull requests"],
    ["rounding that doesn't fit", "Added 1.3k lines", "1.3k lines"],
    ["lower bound above every fact", "Merged over 10 PRs", "10 PRs"],
    ["approximation off by more than 10%", "About 60 commits", "60 commits"],
    ["right number, wrong unit", "Merged 3,456 PRs", "3,456 PRs"],
    ["a unit with no facts", "Served 12 users", "12 users"],
    ["a percentage", "Improved coverage by 40%", "40%"],
    ["a multiplier", "Made builds 3x faster", "3x"],
    ["experience", "Brings 5 years of experience", "5 years"],
  ])("rejects an unsupported claim: %s", (_, text, claim) => {
    expect(unsupportedClaims(text, facts).map((c) => c.text)).toEqual([claim]);
  });

  it("returns nothing for text without numeric claims", () => {
    expect(unsupportedClaims("Designed the dashboard in React.", {})).toEqual(
      []
    );
  });
});

// A small labelled set of résumé lines of the kind models write, scored the
// way an eval would. The facts are one repository's real stats.
describe("labelled resume lines", () => {
  const facts: GroundingFacts = {
    prs: [7],
    lines: [3456, 789, 4245],
    languages: [2],
  };
  const lines: Array<[string, "grounded" | "fabricated"]> = [
    [
      "Engineered a GitHub tracker in TypeScript, merging 7 pull requests and adding 3,456 lines of code.",
      "grounded",
    ],
    [
      "Refactored the scoring engine across 7 merged PRs (+3,456/-789 lines).",
      "grounded",
    ],
    ["Built features in 2 languages with over 4k lines changed.", "grounded"],
    ["Implemented OAuth sign-in with Next.js 16 and React 18.", "grounded"],
    [
      "Engineered a responsive dashboard component using React and TypeScript, merging 4 pull requests and adding 1,200 lines of code.",
      "fabricated",
    ],
    ["Reduced page load time by 40% for 10k+ monthly users.", "fabricated"],
    [
      "Scaled the API to 3 microservices handling 2M requests per day.",
      "fabricated",
    ],
    ["Raised test coverage to 95% across 12 modules.", "fabricated"],
    ["Merged 9 pull requests that cut build times 3x.", "fabricated"],
  ];

  it("flags every fabricated line and passes every grounded one", () => {
    const verdicts = lines.map(([text]) =>
      unsupportedClaims(text, facts).length === 0 ? "grounded" : "fabricated"
    );
    expect(verdicts).toEqual(lines.map(([, label]) => label));
  });
});

describe("mergeFacts", () => {
  it("keeps every value of every unit", () => {
    expect(mergeFacts({ prs: [1], lines: [2] }, { prs: [3] }, {})).toEqual({
      prs: [1, 3],
      lines: [2],
    });
  });
});
