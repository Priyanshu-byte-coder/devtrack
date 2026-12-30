import { describe, expect, it } from "vitest";
import {
  GITHUB_RATE_LIMITED,
  parseGitHubRateLimit,
} from "@/lib/github-rate-limit-client";

describe("parseGitHubRateLimit", () => {
  it("reads the reset time from a GitHub rate-limit body", () => {
    const resetAt = "2027-01-01T00:00:00.000Z";

    expect(
      parseGitHubRateLimit({
        error: GITHUB_RATE_LIMITED,
        rateLimit: { resetAt },
      })
    ).toEqual({ resetAt: new Date(resetAt) });
  });

  it("keeps a rate-limit body with no usable reset time", () => {
    expect(parseGitHubRateLimit({ error: GITHUB_RATE_LIMITED })).toEqual({
      resetAt: null,
    });
    expect(
      parseGitHubRateLimit({
        error: GITHUB_RATE_LIMITED,
        rateLimit: { resetAt: "not-a-date" },
      })
    ).toEqual({ resetAt: null });
    expect(
      parseGitHubRateLimit({
        error: GITHUB_RATE_LIMITED,
        rateLimit: { resetAt: 123 },
      })
    ).toEqual({ resetAt: null });
  });

  it("ignores other errors and non-object bodies", () => {
    expect(parseGitHubRateLimit({ error: "RATE_LIMITED" })).toBeNull();
    expect(parseGitHubRateLimit(null)).toBeNull();
    expect(parseGitHubRateLimit("GITHUB_RATE_LIMITED")).toBeNull();
    expect(parseGitHubRateLimit(undefined)).toBeNull();
  });
});
