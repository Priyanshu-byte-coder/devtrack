import { describe, expect, it } from "vitest";
import {
  aggregateOpenSourceContributions,
  groupContributionsByOwner,
  type OpenSourcePrInput,
} from "@/lib/open-source-contributions";

describe("aggregateOpenSourceContributions", () => {
  const basePr: OpenSourcePrInput = {
    owner: "pytorch",
    ownerType: "Organization",
    repo: "pytorch/pytorch",
    stars: 85000,
    isPrivate: false,
    isFork: false,
    isArchived: false,
    mergedAt: "2026-11-10T12:00:00.000Z",
    mergedBy: "maintainer",
  };

  it("drops repos below 1,000 stars, own repos, self-merged PRs, private/fork/archived, and unmerged", () => {
    const prs: OpenSourcePrInput[] = [
      basePr,
      { ...basePr, repo: "small/lib", owner: "small", stars: 999 },
      { ...basePr, repo: "octocat/own", owner: "OctoCat" },
      { ...basePr, mergedBy: "octocat" },
      { ...basePr, isPrivate: true, repo: "priv/repo" },
      { ...basePr, isFork: true, repo: "fork/repo" },
      { ...basePr, isArchived: true, repo: "arch/repo" },
      { ...basePr, mergedAt: null, repo: "unmerged/repo" },
    ];

    const rows = aggregateOpenSourceContributions(
      "user-1",
      "octocat",
      prs,
      new Date("2026-12-03T00:00:00.000Z")
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      user_id: "user-1",
      owner: "pytorch",
      owner_type: "Organization",
      repo: "pytorch/pytorch",
      stars: 85000,
      merged_prs: 1,
    });
  });

  it("aggregates multiple merged PRs in the same repo and sorts by stars desc", () => {
    const prs: OpenSourcePrInput[] = [
      {
        ...basePr,
        mergedAt: "2026-11-15T10:00:00.000Z",
      },
      {
        ...basePr,
        mergedAt: "2026-11-01T10:00:00.000Z",
      },
      {
        ...basePr,
        owner: "vercel",
        repo: "vercel/next.js",
        stars: 125000,
        mergedAt: "2026-11-20T10:00:00.000Z",
      },
    ];

    const rows = aggregateOpenSourceContributions("user-1", "octocat", prs);

    expect(rows).toHaveLength(2);
    expect(rows[0].repo).toBe("vercel/next.js");
    expect(rows[1].repo).toBe("pytorch/pytorch");
    expect(rows[1].merged_prs).toBe(2);
    expect(rows[1].first_merged_at).toBe("2026-11-01T10:00:00.000Z");
    expect(rows[1].last_merged_at).toBe("2026-11-15T10:00:00.000Z");
  });
});

describe("groupContributionsByOwner", () => {
  it("groups repos by owner, sums merged PRs, and sorts by maxStars desc", () => {
    const owners = groupContributionsByOwner([
      {
        owner: "vercel",
        owner_type: "Organization",
        repo: "vercel/next.js",
        stars: 125000,
        merged_prs: 3,
        first_merged_at: "2026-10-01T00:00:00Z",
        last_merged_at: "2026-11-01T00:00:00Z",
      },
      {
        owner: "vercel",
        owner_type: "Organization",
        repo: "vercel/swr",
        stars: 30000,
        merged_prs: 2,
        first_merged_at: "2026-09-01T00:00:00Z",
        last_merged_at: "2026-10-15T00:00:00Z",
      },
      {
        owner: "sindresorhus",
        owner_type: "User",
        repo: "sindresorhus/awesome",
        stars: 330000,
        merged_prs: 1,
        first_merged_at: "2026-11-10T00:00:00Z",
        last_merged_at: "2026-11-10T00:00:00Z",
      },
    ]);

    expect(owners).toHaveLength(2);
    expect(owners[0]).toMatchObject({
      owner: "sindresorhus",
      ownerType: "User",
      avatarUrl: "https://avatars.githubusercontent.com/sindresorhus",
      totalMergedPrs: 1,
      maxStars: 330000,
    });
    expect(owners[1]).toMatchObject({
      owner: "vercel",
      ownerType: "Organization",
      totalMergedPrs: 5,
      maxStars: 125000,
    });
    expect(owners[1].repos).toHaveLength(2);
  });
});
