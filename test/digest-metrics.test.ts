/**
 * buildDigestMetrics: the week's commits must be complete; streak, languages,
 * top repos and PRs are best-effort so one slow or partial GitHub lookup
 * doesn't strip every number from the email.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  streak: vi.fn(),
  contributions: vi.fn(),
  languages: vi.fn(),
  repos: vi.fn(),
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/public-profile-data", () => ({
  fetchPublicStreak: mocks.streak,
  fetchPublicContributions: mocks.contributions,
  fetchPublicTopLanguages: mocks.languages,
  fetchPublicTopRepos: mocks.repos,
}));
vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));

import {
  buildDigestMetrics,
  buildDigestMetricsFromBoard,
  fetchWeeklyOpenedPrs,
} from "@/lib/weekly-digest";
import { leaderboardWeekStart } from "@/lib/leaderboard-period";

const week = {
  days: 7,
  total: 12,
  data: { "2026-11-09": 5, "2026-11-10": 7 },
  complete: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.contributions.mockResolvedValue(week);
  mocks.streak.mockResolvedValue({
    current: 4,
    longest: 9,
    lastCommitDate: "2026-11-10",
    complete: true,
  });
  mocks.languages.mockResolvedValue([{ name: "TypeScript", percentage: 70 }]);
  mocks.repos.mockResolvedValue([{ name: "a/b", commits: 12, url: "u" }]);
  mocks.githubRequest.mockResolvedValue({
    ok: true,
    json: async () => ({
      data: {
        user: { contributionsCollection: { totalPullRequestContributions: 2 } },
      },
    }),
  });
});

describe("buildDigestMetrics", () => {
  it("returns every metric when all lookups succeed", async () => {
    const m = await buildDigestMetrics("octocat", "t");
    expect(m).toMatchObject({
      weeklyCommits: 12,
      weeklyActiveDays: 2,
      prsThisWeek: 2,
      streak: { current: 4, longest: 9 },
    });
    expect(m.topRepos).toHaveLength(1);
  });

  it("keeps the numbers when top repos, languages and PRs fail", async () => {
    mocks.repos.mockRejectedValue(new Error("incomplete"));
    mocks.languages.mockRejectedValue(new Error("down"));
    mocks.githubRequest.mockResolvedValue({ ok: false });

    const m = await buildDigestMetrics("octocat", "t");

    expect(m.weeklyCommits).toBe(12);
    expect(m.topRepos).toEqual([]);
    expect(m.topLanguages).toEqual([]);
    expect(m.prsThisWeek).toBeNull();
  });

  it("leaves a failed streak lookup unknown rather than zero", async () => {
    mocks.streak.mockRejectedValue(new Error("rate limited"));

    const m = await buildDigestMetrics("octocat", "t");

    expect(m.streak).toMatchObject({ current: null, longest: null });
  });

  it("leaves a streak that couldn't be counted unknown rather than zero", async () => {
    // No server token: no contribution data to count from.
    mocks.streak.mockResolvedValue({
      current: 0,
      longest: 0,
      lastCommitDate: null,
      complete: false,
      partialReason: "Streaks need GitHub contribution data",
    });

    const m = await buildDigestMetrics("octocat", "t");

    expect(m.streak).toMatchObject({ current: null, longest: null });
  });

  it("searches only the displayed week, not the day before it", async () => {
    // Regression (#5599): the helpers subtract the given days and include
    // the cutoff date, so a 7-day lookback counted a commit from the day
    // before the labelled week. Today plus six days back is the week.
    await buildDigestMetrics("octocat", "t");
    expect(mocks.contributions).toHaveBeenCalledWith("octocat", "t", 6);
    expect(mocks.repos).toHaveBeenCalledWith("octocat", "t", 6);
  });

  it("reads the member's public streak with their id and timezone", async () => {
    const member = { id: "user-1", timezone: "Asia/Kolkata" };
    await buildDigestMetrics("octocat", "t", member);
    expect(mocks.streak).toHaveBeenCalledWith("octocat", member);
  });

  it("refuses to report the week's commits when they're incomplete", async () => {
    mocks.contributions.mockResolvedValue({ ...week, complete: false });
    await expect(buildDigestMetrics("octocat", "t")).rejects.toThrow(
      /incomplete/
    );
  });

  it("throws when the week's commits can't be fetched", async () => {
    mocks.contributions.mockRejectedValue(new Error("search down"));
    await expect(buildDigestMetrics("octocat", "t")).rejects.toThrow();
  });
});

describe("weekly PR contribution counts", () => {
  it("pins the week start to the supplied build time across UTC midnight", () => {
    const buildStart = Date.parse("2026-12-16T23:59:59Z");
    expect(leaderboardWeekStart(buildStart)).toBe("2026-12-10");
    expect(leaderboardWeekStart(Date.parse("2026-12-17T00:00:01Z"))).toBe("2026-12-11");
  });

  it("uses the board count without a GitHub search", async () => {
    const metrics = await buildDigestMetricsFromBoard(
      { commits: 12, prs: 4, streak: 2 },
      "octocat"
    );
    expect(metrics.prsThisWeek).toBe(4);
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("uses the board's UTC window and contribution count for non-board users", async () => {
    expect(await fetchWeeklyOpenedPrs("octocat", "token")).toBe(2);
    const [url, init] = mocks.githubRequest.mock.calls[0];
    expect(url).toBe("https://api.github.com/graphql");
    const body = JSON.parse(init.body);
    expect(body.query).toContain("totalPullRequestContributions");
    expect(body.variables).toEqual({
      login: "octocat",
      from: `${leaderboardWeekStart()}T00:00:00Z`,
    });
  });

  it("keeps missing or partial counts unknown", async () => {
    mocks.githubRequest.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: { user: null },
        errors: [{ message: "unavailable" }],
      }),
    });
    expect((await buildDigestMetrics("octocat", "t")).prsThisWeek).toBeNull();
  });
});
