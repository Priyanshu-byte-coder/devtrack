import { describe, expect, it } from "vitest";
import {
  GITHUB_RATE_LIMITED,
  parseGitHubRateLimit,
} from "@/lib/github-rate-limit-client";
import {
  GitHubRateLimitError,
  githubRateLimitResponse,
} from "@/lib/github-rate-limit";

describe("parseGitHubRateLimit", () => {
  it("reads the reset time from the body the server sends", async () => {
    const resetAt = new Date("2026-12-28T10:00:00.000Z");
    const response = githubRateLimitResponse(new GitHubRateLimitError(resetAt));
    expect(response).not.toBeNull();

    const body = await response!.json();

    expect(parseGitHubRateLimit(body)).toEqual({ resetAt });
  });

  it("returns a null reset time when the server had none", async () => {
    const response = githubRateLimitResponse(new GitHubRateLimitError(null));
    const body = await response!.json();

    expect(parseGitHubRateLimit(body)).toEqual({ resetAt: null });
  });

  it("ignores bodies that are not GitHub rate limits", () => {
    expect(parseGitHubRateLimit({ error: "RATE_LIMITED" })).toBeNull();
    expect(
      parseGitHubRateLimit({
        error: "Too many requests",
        rateLimit: { resetAt: "2026-12-28T10:00:00.000Z" },
      })
    ).toBeNull();
  });

  it("returns null for values that are not objects", () => {
    expect(parseGitHubRateLimit(null)).toBeNull();
    expect(parseGitHubRateLimit(undefined)).toBeNull();
    expect(parseGitHubRateLimit("GITHUB_RATE_LIMITED")).toBeNull();
    expect(parseGitHubRateLimit(42)).toBeNull();
  });

  it("returns a null reset time when rateLimit is missing or malformed", () => {
    expect(parseGitHubRateLimit({ error: GITHUB_RATE_LIMITED })).toEqual({
      resetAt: null,
    });
    expect(
      parseGitHubRateLimit({ error: GITHUB_RATE_LIMITED, rateLimit: null })
    ).toEqual({ resetAt: null });
    expect(
      parseGitHubRateLimit({
        error: GITHUB_RATE_LIMITED,
        rateLimit: { resetAt: 1767175200 },
      })
    ).toEqual({ resetAt: null });
  });

  it("returns a null reset time for an unparseable date string", () => {
    expect(
      parseGitHubRateLimit({
        error: GITHUB_RATE_LIMITED,
        rateLimit: { resetAt: "not a date" },
      })
    ).toEqual({ resetAt: null });
  });
});
