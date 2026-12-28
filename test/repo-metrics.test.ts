import { describe, expect, it } from "vitest";
import {
  combineRepoMetrics,
  countExternalRepos,
  mergeRepoCommits,
  toPublicRepoResponse,
  type AccountRepoDetails,
} from "@/lib/repo-metrics";

const fulfilled = (
  value: AccountRepoDetails
): PromiseFulfilledResult<AccountRepoDetails> => ({
  status: "fulfilled",
  value,
});

const rejected = (reason = new Error("failed")): PromiseRejectedResult => ({
  status: "rejected",
  reason,
});

const repo = (name: string, commits: number) => ({
  name,
  commits,
  description: null,
  url: `https://github.com/${name}`,
});

describe("countExternalRepos", () => {
  it("excludes repositories owned by any linked login case-insensitively and deduplicates repeats", () => {
    const count = countExternalRepos(
      [
        "Alice/app",
        "alice-work/internal",
        "ALICE-WORK/INTERNAL",
        "vercel/next.js",
        "Vercel/Next.js",
        "facebook/react",
        "",
      ],
      ["alice", "Alice-Work"]
    );

    expect(count).toBe(2);
  });

  it("supports a single string login as ownLogins", () => {
    expect(
      countExternalRepos(["alice/app", "bob/lib", "acme/tool"], "Alice")
    ).toBe(2);
  });
});

describe("mergeRepoCommits", () => {
  it("sums commits for matching repos regardless of case and sorts descending", () => {
    const merged = mergeRepoCommits([
      [repo("alice/main", 10), repo("org/shared", 4)],
      [repo("Org/Shared", 9), repo("alice-work/api", 15)],
    ]);

    expect(merged.map((r) => [r.name, r.commits])).toEqual([
      ["alice-work/api", 15],
      ["org/shared", 13],
      ["alice/main", 10],
    ]);
  });
});

describe("toPublicRepoResponse", () => {
  it("strips internal repoNames while preserving public fields", () => {
    const pub = toPublicRepoResponse({
      repos: [repo("alice/app", 5)],
      days: 90,
      complete: true,
      sampledCommits: 5,
      totalRepos: 1,
      externalRepos: 0,
      repoNames: ["alice/app"],
    });

    expect("repoNames" in pub).toBe(false);
    expect(pub).toEqual({
      repos: [repo("alice/app", 5)],
      days: 90,
      complete: true,
      sampledCommits: 5,
      totalRepos: 1,
      externalRepos: 0,
    });
  });
});

describe("combineRepoMetrics", () => {
  it("returns null when all accounts fail or input is empty", () => {
    expect(combineRepoMetrics([], ["alice"])).toBeNull();
    expect(combineRepoMetrics([rejected(), rejected()], ["alice"])).toBeNull();
  });

  it("preserves completeness, sums sampledCommits, deduplicates totalRepos outside top 6, and checks all ownLogins for externalRepos", () => {
    const primary: AccountRepoDetails = {
      days: 90,
      complete: true,
      sampledCommits: 28,
      totalRepos: 8,
      externalRepos: 2, // single-account view saw alice-work/internal + oss/shared
      repos: [
        repo("alice/main", 10),
        repo("alice/s1", 4),
        repo("alice/s2", 4),
        repo("alice/s3", 3),
        repo("alice/s4", 3),
        repo("alice/s5", 2),
      ],
      repoNames: [
        "alice/main",
        "alice/s1",
        "alice/s2",
        "alice/s3",
        "alice/s4",
        "alice/s5",
        "alice-work/internal", // tail repo owned by sibling account
        "oss/shared", // tail external repo shared with work account
      ],
    };

    const work: AccountRepoDetails = {
      days: 90,
      complete: true,
      sampledCommits: 25,
      totalRepos: 4,
      externalRepos: 2,
      repos: [
        repo("alice-work/internal", 12),
        repo("alice-work/service", 7),
        repo("oss/shared", 4),
        repo("oss/extra", 2),
      ],
      repoNames: [
        "alice-work/internal",
        "alice-work/service",
        "oss/shared",
        "oss/extra",
      ],
    };

    const combined = combineRepoMetrics(
      [fulfilled(primary), fulfilled(work)],
      ["alice", "alice-work"]
    );

    expect(combined).not.toBeNull();
    expect("repoNames" in combined!).toBe(false);
    expect(combined!.complete).toBe(true);
    expect(combined!.partialReason).toBeUndefined();
    expect(combined!.sampledCommits).toBe(53);
    // 8 + 4 - 2 overlapping (alice-work/internal, oss/shared) = 10 unique repos
    expect(combined!.totalRepos).toBe(10);
    // Only oss/shared and oss/extra are external; alice-work/internal is owned by linked account
    expect(combined!.externalRepos).toBe(2);
  });

  it("marks the combined result incomplete when a linked account fails outright", () => {
    const combined = combineRepoMetrics(
      [
        fulfilled({
          days: 90,
          complete: true,
          sampledCommits: 12,
          totalRepos: 1,
          externalRepos: 0,
          repos: [repo("alice/app", 12)],
          repoNames: ["alice/app"],
        }),
        rejected(new Error("expired token")),
      ],
      ["alice", "alice-work"]
    );

    expect(combined?.complete).toBe(false);
    expect(combined?.partialReason).toBe(
      "Failed to fetch repository data for 1 linked account(s)."
    );
    expect(combined?.sampledCommits).toBe(12);
  });

  it("counts every failed account in the partialReason and outranks an entry-level reason", () => {
    const combined = combineRepoMetrics(
      [
        fulfilled({
          days: 90,
          complete: false,
          sampledCommits: 5,
          totalRepos: 1,
          externalRepos: 0,
          partialReason: "GitHub Search limits results to 1,000 items",
          repos: [repo("alice/app", 5)],
          repoNames: ["alice/app"],
        }),
        rejected(),
        rejected(),
      ],
      ["alice", "alice-work", "alice-oss"]
    );

    expect(combined?.complete).toBe(false);
    expect(combined?.partialReason).toBe(
      "Failed to fetch repository data for 2 linked account(s)."
    );
  });

  it("stays complete when every linked account settles successfully", () => {
    const combined = combineRepoMetrics(
      [
        fulfilled({
          days: 30,
          complete: true,
          sampledCommits: 3,
          totalRepos: 1,
          externalRepos: 0,
          repos: [repo("alice/app", 3)],
          repoNames: ["alice/app"],
        }),
        fulfilled({
          days: 30,
          complete: true,
          sampledCommits: 4,
          totalRepos: 1,
          externalRepos: 0,
          repos: [repo("alice-work/api", 4)],
          repoNames: ["alice-work/api"],
        }),
      ],
      ["alice", "alice-work"]
    );

    expect(combined?.complete).toBe(true);
    expect(combined?.partialReason).toBeUndefined();
  });

  it("marks combined result incomplete and preserves partialReason if any account is incomplete", () => {
    const combined = combineRepoMetrics(
      [
        fulfilled({
          days: 90,
          complete: true,
          sampledCommits: 10,
          totalRepos: 1,
          externalRepos: 0,
          repos: [repo("alice/app", 10)],
          repoNames: ["alice/app"],
        }),
        fulfilled({
          days: 90,
          complete: false,
          sampledCommits: 1000,
          totalRepos: 12,
          externalRepos: 4,
          partialReason: "GitHub Search limits results to 1,000 items",
          repos: [repo("oss/big", 100)],
          repoNames: ["oss/big"],
        }),
      ],
      ["alice", "alice-work"]
    );

    expect(combined?.complete).toBe(false);
    expect(combined?.partialReason).toBe(
      "GitHub Search limits results to 1,000 items"
    );
    expect(combined?.sampledCommits).toBe(1010);
  });

  it("still excludes a rejected sibling account login when evaluating externalRepos for fulfilled accounts", () => {
    const combined = combineRepoMetrics(
      [
        fulfilled({
          days: 90,
          complete: true,
          sampledCommits: 7,
          totalRepos: 2,
          externalRepos: 2, // primary account alone didn't know alice-work is its sibling
          repos: [repo("alice-work/tool", 5), repo("oss/lib", 2)],
          repoNames: ["alice-work/tool", "oss/lib"],
        }),
        rejected(new Error("rate limited")),
      ],
      ["alice", "alice-work"]
    );

    expect(combined).not.toBeNull();
    expect(combined?.totalRepos).toBe(2);
    expect(combined?.externalRepos).toBe(1);
    expect(combined?.sampledCommits).toBe(7);
  });

  it("handles legacy inputs without repoNames gracefully", () => {
    const combined = combineRepoMetrics(
      [
        fulfilled({
          days: 30,
          complete: true,
          sampledCommits: 15,
          totalRepos: 8,
          externalRepos: 3,
          repos: [repo("alice/app", 10), repo("oss/shared", 2)],
        }),
        fulfilled({
          days: 30,
          complete: true,
          sampledCommits: 9,
          totalRepos: 2,
          externalRepos: 1,
          repos: [repo("alice-work/api", 6), repo("oss/shared", 3)],
        }),
      ],
      ["alice", "alice-work"]
    );

    // 3 distinct visible repos + 6 unenumerated tail repos = 9
    expect(combined?.totalRepos).toBe(9);
    // 1 visible external (oss/shared) + remaining 2 unenumerated external from account 1 = 3
    expect(combined?.externalRepos).toBe(3);
    expect(combined?.sampledCommits).toBe(24);
  });
});
