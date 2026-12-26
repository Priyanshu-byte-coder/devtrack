import { describe, expect, it } from "vitest";
import {
  GITHUB_RATE_LIMITED,
  parseGitHubRateLimit,
} from "@/lib/github-rate-limit-client";

describe("parseGitHubRateLimit", () => {
  it("reads the reset time from the app's GitHub rate-limit body", () => {
    const parsed = parseGitHubRateLimit({
      error: GITHUB_RATE_LIMITED,
      rateLimit: { resetAt: "2026-12-26T10:00:00.000Z" },
    });

    expect(parsed?.resetAt?.toISOString()).toBe("2026-12-26T10:00:00.000Z");
  });

  it("recognises the body when there is no usable reset time", () => {
    expect(parseGitHubRateLimit({ error: GITHUB_RATE_LIMITED })).toEqual({
      resetAt: null,
    });
    expect(
      parseGitHubRateLimit({
        error: GITHUB_RATE_LIMITED,
        rateLimit: { resetAt: "not a date" },
      })
    ).toEqual({ resetAt: null });
    expect(
      parseGitHubRateLimit({
        error: GITHUB_RATE_LIMITED,
        rateLimit: { resetAt: 42 },
      })
    ).toEqual({ resetAt: null });
    expect(
      parseGitHubRateLimit({ error: GITHUB_RATE_LIMITED, rateLimit: null })
    ).toEqual({ resetAt: null });
  });

  it("ignores the app's own request limits and non-JSON bodies", () => {
    // The proxy sends its own 429 with a different code, and the widgets must
    // keep showing that message instead of a GitHub reset time.
    expect(parseGitHubRateLimit({ error: "RATE_LIMITED" })).toBeNull();
    expect(parseGitHubRateLimit({ message: "Too many requests" })).toBeNull();
    expect(parseGitHubRateLimit(null)).toBeNull();
    expect(parseGitHubRateLimit(undefined)).toBeNull();
    expect(parseGitHubRateLimit("GITHUB_RATE_LIMITED")).toBeNull();
    expect(parseGitHubRateLimit(429)).toBeNull();
  });
});
