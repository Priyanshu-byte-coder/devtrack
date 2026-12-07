// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  githubGraphQL: vi.fn(),
  githubFetch: vi.fn(),
}));

vi.mock("../src/lib/github-fetch", () => ({
  githubGraphQL: mocks.githubGraphQL,
  githubFetch: mocks.githubFetch,
}));

import {
  calculateNextTier,
  calculatePercentage,
  fetchAchievementEstimates,
} from "../src/lib/achievement-estimators";

describe("calculateNextTier", () => {
  const tiers = [1, 16, 128, 1024];

  it("returns the first tier when current is below all tiers", () => {
    expect(calculateNextTier(0, tiers)).toBe(1);
  });

  it("returns the next tier when current is below a tier", () => {
    expect(calculateNextTier(5, tiers)).toBe(16);
    expect(calculateNextTier(15, tiers)).toBe(16); // 15 < 16, so next is 16
  });

  it("returns the next tier when current equals a tier", () => {
    expect(calculateNextTier(1, tiers)).toBe(16);
    expect(calculateNextTier(16, tiers)).toBe(128);
    expect(calculateNextTier(128, tiers)).toBe(1024);
  });

  it("returns null when current is above all tiers (maxed out)", () => {
    expect(calculateNextTier(1024, tiers)).toBe(null);
    expect(calculateNextTier(5000, tiers)).toBe(null);
  });

  it("returns null for empty tiers array", () => {
    expect(calculateNextTier(10, [])).toBe(null);
  });

  it("returns first tier when current is negative", () => {
    expect(calculateNextTier(-5, tiers)).toBe(1);
  });
});

describe("calculatePercentage", () => {
  it("returns 100 when nextTier is null (maxed out)", () => {
    expect(calculatePercentage(100, null)).toBe(100);
  });

  it("returns 100 when current exceeds nextTier", () => {
    expect(calculatePercentage(200, 100)).toBe(100);
  });

  it("returns floor of the ratio when current is below nextTier", () => {
    expect(calculatePercentage(50, 100)).toBe(50);
    expect(calculatePercentage(1, 3)).toBe(33);
    expect(calculatePercentage(1, 4)).toBe(25);
  });

  it("returns 100 when current equals nextTier", () => {
    expect(calculatePercentage(100, 100)).toBe(100);
  });

  it("handles 0 current gracefully", () => {
    expect(calculatePercentage(0, 100)).toBe(0);
  });
});

describe("fetchAchievementEstimates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns all 4 estimates in order with titles, descriptions, current values, and tiers", async () => {
    mocks.githubGraphQL
      .mockResolvedValueOnce({
        user: {
          pullRequests: { totalCount: 12 },
          repositoryDiscussionComments: { totalCount: 1 },
        },
      })
      .mockResolvedValueOnce({
        user: {
          repositories: {
            nodes: [{ stargazerCount: 20 }],
          },
        },
      });
    mocks.githubFetch.mockResolvedValueOnce({ total_count: 8 });

    const result = await fetchAchievementEstimates("octocat", "tok-123");

    expect(result).toEqual([
      {
        slug: "pull-shark",
        title: "Pull Shark",
        description: "Merged pull requests",
        current: 12,
        nextTier: 16,
        percentage: 75,
      },
      {
        slug: "galaxy-brain",
        title: "Galaxy Brain",
        description: "Accepted answers in discussions",
        current: 1,
        nextTier: 16,
        percentage: 6,
      },
      {
        slug: "starstruck",
        title: "Starstruck",
        description: "Total stars on owned repositories",
        current: 20,
        nextTier: 128,
        percentage: 15,
      },
      {
        slug: "pair-extraordinaire",
        title: "Pair Extraordinaire",
        description: "Co-authored commits",
        current: 8,
        nextTier: 16,
        percentage: 50,
      },
    ]);
  });

  it("sums stargazerCount across all returned repositories for Starstruck", async () => {
    mocks.githubGraphQL
      .mockResolvedValueOnce({
        user: {
          pullRequests: { totalCount: 0 },
          repositoryDiscussionComments: { totalCount: 0 },
        },
      })
      .mockResolvedValueOnce({
        user: {
          repositories: {
            nodes: [
              { stargazerCount: 5 },
              { stargazerCount: 10 },
              { stargazerCount: 25 },
            ],
          },
        },
      });
    mocks.githubFetch.mockResolvedValueOnce({ total_count: 0 });

    const result = await fetchAchievementEstimates("octocat", "tok-123");
    const starstruck = result.find((e) => e.slug === "starstruck");

    expect(starstruck).toEqual({
      slug: "starstruck",
      title: "Starstruck",
      description: "Total stars on owned repositories",
      current: 40,
      nextTier: 128,
      percentage: 31,
    });
  });

  it("defaults null or missing GraphQL and REST fields to 0", async () => {
    mocks.githubGraphQL
      .mockResolvedValueOnce({ user: null })
      .mockResolvedValueOnce({ user: { repositories: { nodes: undefined } } });
    mocks.githubFetch.mockResolvedValueOnce(null);

    const result = await fetchAchievementEstimates("octocat", "tok-123");

    expect(
      result.map((e) => [e.slug, e.current, e.nextTier, e.percentage])
    ).toEqual([
      ["pull-shark", 0, 1, 0],
      ["galaxy-brain", 0, 1, 0],
      ["starstruck", 0, 16, 0],
      ["pair-extraordinaire", 0, 1, 0],
    ]);
  });

  it("builds the Pair Extraordinaire commit search request with the encoded username and per_page=1", async () => {
    mocks.githubGraphQL
      .mockResolvedValueOnce({
        user: {
          pullRequests: { totalCount: 0 },
          repositoryDiscussionComments: { totalCount: 0 },
        },
      })
      .mockResolvedValueOnce({
        user: { repositories: { nodes: [] } },
      });
    mocks.githubFetch.mockResolvedValueOnce({ total_count: 3 });

    await fetchAchievementEstimates("octo-cat", "tok-123");

    expect(mocks.githubGraphQL).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("pullRequests(states: MERGED)"),
      "tok-123",
      { login: "octo-cat" }
    );
    expect(mocks.githubGraphQL).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("ownerAffiliations: OWNER, isFork: false"),
      "tok-123",
      { login: "octo-cat" }
    );
    expect(mocks.githubFetch).toHaveBeenCalledWith(
      expect.stringMatching(
        /\/search\/commits\?q=co-authored-by%3Aocto-cat&per_page=1\b/
      ),
      "tok-123",
      expect.objectContaining({
        headers: expect.any(Object),
      })
    );
  });

  it("keeps GraphQL estimates and returns the Pair Extraordinaire fallback when githubFetch throws", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchErr = new Error("search rate limited");

    mocks.githubGraphQL
      .mockResolvedValueOnce({
        user: {
          pullRequests: { totalCount: 4 },
          repositoryDiscussionComments: { totalCount: 2 },
        },
      })
      .mockResolvedValueOnce({
        user: { repositories: { nodes: [{ stargazerCount: 16 }] } },
      });
    mocks.githubFetch.mockRejectedValueOnce(fetchErr);

    const result = await fetchAchievementEstimates("octocat", "tok-123");

    expect(result).toHaveLength(4);
    expect(result.slice(0, 3).map((e) => e.slug)).toEqual([
      "pull-shark",
      "galaxy-brain",
      "starstruck",
    ]);
    expect(result[3]).toEqual({
      slug: "pair-extraordinaire",
      title: "Pair Extraordinaire",
      description: "Co-authored commits (Estimator unavailable)",
      current: 0,
      nextTier: 1,
      percentage: 0,
    });
    expect(warnSpy).toHaveBeenCalledWith(
      "Failed to fetch Pair Extraordinaire progress:",
      fetchErr
    );
  });

  it("returns [] without throwing when the first GraphQL query throws", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const gqlErr = new Error("GraphQL unavailable");

    mocks.githubGraphQL.mockRejectedValueOnce(gqlErr);

    await expect(
      fetchAchievementEstimates("octocat", "tok-123")
    ).resolves.toEqual([]);
    expect(mocks.githubFetch).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(
      "Failed to fetch achievement estimates:",
      gqlErr
    );
  });
});
