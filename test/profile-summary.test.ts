import { describe, expect, it } from "vitest";
import {
  profileDescription,
  profileSummary,
} from "../src/lib/seo/profile-summary";

const fullProfile = {
  username: "ada",
  streak: {
    current: 4,
    longest: 23,
    lastCommitDate: null,
    totalActiveDays: 200,
  },
  contributions: { days: 30, total: 1240, data: {} },
  topLanguages: [
    { name: "TypeScript", count: 9, percentage: 60 },
    { name: "Go", count: 3, percentage: 20 },
    { name: "Rust", count: 2, percentage: 10 },
    { name: "C", count: 1, percentage: 5 },
  ],
  pullRequests: 1,
};

describe("profileSummary", () => {
  it("describes rank, streak, commits, languages and PRs", () => {
    const out = profileSummary(fullProfile, {
      rank: 33,
      total: 451,
      tier: "diamond",
    });
    expect(out).toEqual([
      "@ada is #33 of 451 developers on the DevTrack GitHub leaderboard, Diamond tier.",
      "Current coding streak: 4 days, best 23 days.",
      "1,240 commits in the last 30 days.",
      "Top languages: TypeScript, Go and Rust.",
      "1 pull request on GitHub.",
    ]);
  });

  it("leaves out stats the member hid", () => {
    // Hidden widgets are deleted from the public data before it gets here.
    const out = profileSummary({ username: "ada" }, null);
    expect(out).toEqual([]);
  });

  it("calls a streak at its record a personal best", () => {
    const out = profileSummary(
      {
        username: "ada",
        streak: {
          current: 5,
          longest: 5,
          lastCommitDate: null,
          totalActiveDays: 5,
        },
      },
      null
    );
    expect(out).toEqual(["Current coding streak: 5 days, a personal best."]);
  });

  it("falls back to the best streak when the current one is broken", () => {
    const out = profileSummary(
      {
        username: "ada",
        streak: {
          current: 0,
          longest: 1,
          lastCommitDate: null,
          totalActiveDays: 1,
        },
      },
      null
    );
    expect(out).toEqual(["Best coding streak: 1 day."]);
  });
});

describe("profileDescription", () => {
  it("keeps whole sentences within 160 characters", () => {
    const sentences = profileSummary(fullProfile, {
      rank: 33,
      total: 451,
      tier: "diamond",
    });
    const out = profileDescription(sentences, "fallback");
    expect(out.length).toBeLessThanOrEqual(160);
    expect(out.startsWith("@ada is #33 of 451")).toBe(true);
    expect(out.endsWith(".")).toBe(true);
  });

  it("uses the fallback when there is nothing to say", () => {
    expect(profileDescription([], "fallback")).toBe("fallback");
  });
});
