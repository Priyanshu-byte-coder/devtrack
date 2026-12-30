import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { githubRequest, collectGitHubSearch } = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  collectGitHubSearch: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({ githubRequest }));
vi.mock("@/lib/github-search", () => ({
  collectGitHubSearch,
  resetCommitTimelines: vi.fn(),
}));

import {
  fetchProfileStatsGraphql,
  fetchPublicContributions,
  fetchPublicTopRepos,
} from "@/lib/public-profile-data";

// The first day is outside the chart; the other two are inside its 30 days.
const contributions = [
  { occurredAt: "2026-11-30T00:00:00Z", commitCount: 5 },
  { occurredAt: "2026-12-01T00:00:00Z", commitCount: 9 },
  { occurredAt: "2026-12-30T00:00:00Z", commitCount: 20 },
];
const repo = {
  nameWithOwner: "owner/project",
  url: "https://github.com/owner/project",
  isPrivate: false,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-30T14:30:00Z"));
  vi.clearAllMocks();
});

afterEach(() => vi.useRealTimers());

describe("30-day public profile commit window", () => {
  it("requests only the 30 UTC calendar dates shown in the public profile graph", async () => {
    githubRequest.mockImplementation(async (_url, options: RequestInit) => {
      const { variables } = JSON.parse(String(options.body));
      // A legitimate GitHub response contains contributions >= from.
      const nodes = contributions.filter(
        (d) => d.occurredAt >= variables.since
      );
      return {
        ok: true,
        json: async () => ({
          data: {
            user: {
              repositories: { nodes: [] },
              recent: {
                totalRepositoriesWithContributedCommits: 1,
                commitContributionsByRepository: [
                  { repository: repo, contributions: { nodes } },
                ],
              },
            },
            publicPrs: { issueCount: 0 },
          },
        }),
      };
    });

    const stats = await fetchProfileStatsGraphql("owner", "test-token");
    const request = JSON.parse(githubRequest.mock.calls[0][1].body);
    expect(request.variables.since).toBe("2026-12-01T00:00:00.000Z");
    expect(stats?.contributions).toMatchObject({
      days: 30,
      total: 29,
      data: { "2026-12-01": 9, "2026-12-30": 20 },
      complete: true,
    });
    expect(stats?.contributions.data).not.toHaveProperty("2026-11-30");
    expect(stats?.repos[0].commits).toBe(29);
  });

  it("uses the identical inclusive boundary for REST contribution and top-repo searches", async () => {
    collectGitHubSearch.mockImplementation(async (_endpoint, query: string) => {
      const since = query.match(/author-date:>=(\d{4}-\d{2}-\d{2})/)?.[1];
      const items = contributions.flatMap((d) =>
        d.occurredAt.slice(0, 10) >= (since ?? "")
          ? Array.from({ length: d.commitCount }, () => ({
              commit: { author: { date: d.occurredAt } },
              repository: { full_name: repo.nameWithOwner, html_url: repo.url },
            }))
          : []
      );
      return { items, total: items.length, complete: true };
    });

    const data = await fetchPublicContributions("owner");
    const repos = await fetchPublicTopRepos("owner");
    for (const [, query] of collectGitHubSearch.mock.calls) {
      expect(query).toContain("author-date:>=2026-12-01");
    }
    expect(data.total).toBe(29);
    expect(data.data).not.toHaveProperty("2026-11-30");
    expect(repos[0].commits).toBe(29);
  });

  it.each([
    { days: 1, from: "2027-01-01" },
    { days: 7, from: "2026-12-26" },
    { days: 30, from: "2026-12-03" },
  ])(
    "queries $days calendar days across a year boundary",
    async ({ days, from }) => {
      vi.setSystemTime(new Date("2027-01-01T01:00:00Z"));
      collectGitHubSearch.mockResolvedValue({
        items: [],
        total: 0,
        complete: true,
      });

      await fetchPublicContributions("owner", undefined, days);
      await fetchPublicTopRepos("owner", undefined, days);
      expect(collectGitHubSearch).toHaveBeenCalledTimes(2);
      for (const [, query] of collectGitHubSearch.mock.calls) {
        expect(query).toContain(`author-date:>=${from}`);
      }
    }
  );
});
