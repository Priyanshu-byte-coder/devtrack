import { beforeEach, describe, expect, it, vi } from "vitest";
import { classifyContributions } from "@/lib/cv/cv-classifier";
import { generateResumeContent } from "@/lib/cv/cv-ai-generator";
import { fetchContributionData } from "@/lib/cv/cv-github-fetcher";
import {
  GitHubApiError,
  GitHubAuthError,
  githubGraphQL,
  GitHubRateLimitError,
} from "@/lib/github-fetch";

vi.mock("@/lib/github-fetch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github-fetch")>();
  return {
    ...actual,
    githubGraphQL: vi.fn(),
  };
});

/**
 * The fetcher's first two GitHub calls: the user's node ID, then their merged
 * pull requests in other people's projects (alongside the repository pages).
 */
function mockUserId(id = "U_octocat", outsidePRs: unknown[] = []) {
  vi.mocked(githubGraphQL)
    .mockResolvedValueOnce({ user: { id } })
    .mockResolvedValueOnce({ search: { nodes: outsidePRs } });
}

function createMockRepo(index: number) {
  return {
    name: `repo-${index}`,
    nameWithOwner: `octocat/repo-${index}`,
    description: `Description for repo ${index}`,
    url: `https://github.com/octocat/repo-${index}`,
    stargazerCount: 10 + index,
    forkCount: 2 + index,
    isFork: false,
    visibility: "PUBLIC" as "PUBLIC" | "PRIVATE" | "INTERNAL",
    languages: {
      totalSize: 1000,
      edges: [
        { size: 900, node: { name: "TypeScript" } },
        { size: 100, node: { name: "JavaScript" } },
      ],
    },
    repositoryTopics: {
      nodes: [{ topic: { name: "react" } }, { topic: { name: "nextjs" } }],
    },
    pullRequests: {
      nodes: [
        {
          title: `PR ${index}`,
          body: `Body ${index}`,
          additions: 100,
          deletions: 20,
          changedFiles: 5,
          state: "MERGED" as const,
          mergedAt: "2026-05-01T12:00:00Z",
          createdAt: "2026-04-28T10:00:00Z",
          labels: { nodes: [{ name: "enhancement" }] },
          author: { login: "octocat" },
        },
      ],
    },
    defaultBranchRef: {
      target: {
        history: {
          totalCount: 120 + index,
          nodes: [
            {
              message: `Initial commit for repo ${index}`,
              committedDate: "2026-05-02T15:00:00Z",
            },
          ],
        },
      },
    },
  };
}

describe("cv-github-fetcher", () => {
  const mockToken = "mock-pat-token";
  const mockUsername = "octocat";

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("fetches and maps comprehensive single-page contribution data", async () => {
    const mockResponse = {
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: "Open source developer and maintainer.",
        repositories: {
          nodes: [createMockRepo(1), createMockRepo(2)],
          pageInfo: {
            hasNextPage: false,
            endCursor: null,
          },
        },
        contributionsCollection: {
          totalCommitContributions: 150,
          totalPullRequestContributions: 25,
          totalIssueContributions: 10,
          totalPullRequestReviewContributions: 15,
          contributionCalendar: {
            totalContributions: 200,
          },
        },
      },
    };

    mockUserId();
    vi.mocked(githubGraphQL).mockResolvedValueOnce(mockResponse);

    const result = await fetchContributionData(mockToken, mockUsername);

    expect(githubGraphQL).toHaveBeenCalledTimes(3);
    expect(result.user).toEqual({
      login: "octocat",
      avatarUrl: "https://github.com/octocat.png",
      bio: "Open source developer and maintainer.",
    });

    expect(result.repositories).toHaveLength(2);
    const repo1 = result.repositories[0];
    expect(repo1.name).toBe("repo-1");
    expect(repo1.nameWithOwner).toBe("octocat/repo-1");
    expect(repo1.description).toBe("Description for repo 1");
    expect(repo1.stargazerCount).toBe(11);
    expect(repo1.forkCount).toBe(3);
    expect(repo1.isForked).toBe(false);
    expect(repo1.languages).toEqual(["TypeScript", "JavaScript"]);
    expect(repo1.languageShares).toEqual({ TypeScript: 0.9, JavaScript: 0.1 });
    expect(repo1.topics).toEqual(["react", "nextjs"]);

    expect(repo1.pullRequests).toHaveLength(1);
    expect(repo1.pullRequests[0]).toEqual({
      title: "PR 1",
      body: "Body 1",
      additions: 100,
      deletions: 20,
      changedFiles: 5,
      state: "MERGED",
      mergedAt: "2026-05-01T12:00:00Z",
      createdAt: "2026-04-28T10:00:00Z",
      labels: ["enhancement"],
    });

    expect(repo1.commits).toHaveLength(1);
    // Total default-branch commits, not just the 30 fetched messages.
    expect(repo1.commitCount).toBe(121);
    expect(repo1.commits[0]).toEqual({
      message: "Initial commit for repo 1",
      committedDate: "2026-05-02T15:00:00Z",
      additions: 0,
      deletions: 0,
    });

    expect(result.contributionStats).toEqual({
      totalCommitContributions: 150,
      totalPullRequestContributions: 25,
      totalIssueContributions: 10,
      totalPullRequestReviewContributions: 15,
      totalContributions: 200,
    });

    expect(new Date(result.fetchedAt).toISOString()).toBe(result.fetchedAt);
  });

  it("handles empty repository collection gracefully", async () => {
    const mockResponse = {
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: null,
        repositories: {
          nodes: [],
          pageInfo: {
            hasNextPage: false,
            endCursor: null,
          },
        },
        contributionsCollection: {
          totalCommitContributions: 0,
          totalPullRequestContributions: 0,
          totalIssueContributions: 0,
          totalPullRequestReviewContributions: 0,
          contributionCalendar: {
            totalContributions: 0,
          },
        },
      },
    };

    mockUserId();
    vi.mocked(githubGraphQL).mockResolvedValueOnce(mockResponse);

    const result = await fetchContributionData(mockToken, mockUsername);

    expect(result.repositories).toEqual([]);
    expect(result.user.login).toBe("octocat");
    expect(result.contributionStats.totalContributions).toBe(0);
  });

  it("paginates repository queries and accumulates repositories across pages", async () => {
    const page1Repos = Array.from({ length: 10 }, (_, i) =>
      createMockRepo(i + 1)
    );
    const page2Repos = Array.from({ length: 5 }, (_, i) =>
      createMockRepo(i + 11)
    );

    const page1Response = {
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: null,
        repositories: {
          nodes: page1Repos,
          pageInfo: {
            hasNextPage: true,
            endCursor: "cursor_page_1",
          },
        },
        contributionsCollection: {
          totalCommitContributions: 50,
          totalPullRequestContributions: 10,
          totalIssueContributions: 5,
          totalPullRequestReviewContributions: 2,
          contributionCalendar: { totalContributions: 67 },
        },
      },
    };

    const page2Response = {
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: null,
        repositories: {
          nodes: page2Repos,
          pageInfo: {
            hasNextPage: false,
            endCursor: null,
          },
        },
        contributionsCollection: {
          totalCommitContributions: 50,
          totalPullRequestContributions: 10,
          totalIssueContributions: 5,
          totalPullRequestReviewContributions: 2,
          contributionCalendar: { totalContributions: 67 },
        },
      },
    };

    mockUserId();
    vi.mocked(githubGraphQL)
      .mockResolvedValueOnce(page1Response)
      .mockResolvedValueOnce(page2Response);

    const result = await fetchContributionData(mockToken, mockUsername);

    expect(githubGraphQL).toHaveBeenCalledTimes(4);

    expect(githubGraphQL).toHaveBeenNthCalledWith(
      3,
      expect.any(String),
      mockToken,
      {
        login: mockUsername,
        authorId: "U_octocat",
        first: 10,
        after: null,
        withStats: true,
      },
      expect.objectContaining({ retries: 0 })
    );

    expect(githubGraphQL).toHaveBeenNthCalledWith(
      4,
      expect.any(String),
      mockToken,
      {
        login: mockUsername,
        authorId: "U_octocat",
        first: 10,
        after: "cursor_page_1",
        withStats: false,
      },
      expect.objectContaining({ retries: 0 })
    );

    expect(result.repositories).toHaveLength(15);
    expect(result.repositories[0].name).toBe("repo-1");
    expect(result.repositories[14].name).toBe("repo-15");
  });

  it("enforces maximum repository cap of 50 repositories", async () => {
    // Generate 6 pages of 10 repos each with hasNextPage: true
    const createPage = (startIdx: number, cursor: string) => ({
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: null,
        repositories: {
          nodes: Array.from({ length: 10 }, (_, i) =>
            createMockRepo(startIdx + i)
          ),
          pageInfo: {
            hasNextPage: true,
            endCursor: cursor,
          },
        },
        contributionsCollection: {
          totalCommitContributions: 100,
          totalPullRequestContributions: 10,
          totalIssueContributions: 5,
          totalPullRequestReviewContributions: 5,
          contributionCalendar: { totalContributions: 120 },
        },
      },
    });

    mockUserId();
    vi.mocked(githubGraphQL)
      .mockResolvedValueOnce(createPage(1, "c1"))
      .mockResolvedValueOnce(createPage(11, "c2"))
      .mockResolvedValueOnce(createPage(21, "c3"))
      .mockResolvedValueOnce(createPage(31, "c4"))
      .mockResolvedValueOnce(createPage(41, "c5"));

    const result = await fetchContributionData(mockToken, mockUsername);

    // ID lookup, outside search and 5 pages: the loop stops at 50
    // repositories, no 6th page
    expect(githubGraphQL).toHaveBeenCalledTimes(7);
    expect(result.repositories).toHaveLength(50);
  });

  it("asks GitHub for public repositories only", async () => {
    mockUserId();
    vi.mocked(githubGraphQL).mockResolvedValueOnce({
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: null,
        repositories: {
          nodes: [],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
        contributionsCollection: null,
      },
    });

    await fetchContributionData(mockToken, mockUsername);

    const query = vi.mocked(githubGraphQL).mock.calls[2][0];
    expect(query).toMatch(/repositories\([^)]*privacy: PUBLIC/);
  });

  it("drops private and internal repositories before they reach the analysis", async () => {
    const privateRepo = {
      ...createMockRepo(2),
      name: "internal-billing",
      nameWithOwner: "acme/internal-billing",
      description: "Billing service for Acme customers",
      visibility: "PRIVATE" as const,
    };
    const internalRepo = {
      ...createMockRepo(3),
      nameWithOwner: "acme/payroll",
      visibility: "INTERNAL" as const,
    };

    mockUserId();
    vi.mocked(githubGraphQL).mockResolvedValueOnce({
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: null,
        repositories: {
          nodes: [createMockRepo(1), privateRepo, internalRepo],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
        contributionsCollection: null,
      },
    });

    const result = await fetchContributionData(mockToken, mockUsername);

    expect(result.repositories.map((r) => r.nameWithOwner)).toEqual([
      "octocat/repo-1",
    ]);
    // Nothing from the private repositories, including their PR and commit
    // text, may end up in the data that is sent to the model.
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("acme/");
    expect(serialized).not.toContain("Billing service");
    expect(serialized).not.toContain("PR 2");
    expect(serialized).not.toContain("Initial commit for repo 3");
  });

  it("counts only public repositories toward the 50-repository cap", async () => {
    const page = (startIdx: number, cursor: string, privateCount: number) => ({
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: null,
        repositories: {
          nodes: Array.from({ length: 10 }, (_, i) => ({
            ...createMockRepo(startIdx + i),
            visibility: (i < privateCount ? "PRIVATE" : "PUBLIC") as
              "PUBLIC" | "PRIVATE",
          })),
          pageInfo: { hasNextPage: true, endCursor: cursor },
        },
        contributionsCollection: null,
      },
    });

    // Five pages of 10 with 2 private each give 40 public repositories, so
    // the fetcher must ask for a sixth page to fill the cap.
    mockUserId();
    vi.mocked(githubGraphQL)
      .mockResolvedValueOnce(page(1, "c1", 2))
      .mockResolvedValueOnce(page(11, "c2", 2))
      .mockResolvedValueOnce(page(21, "c3", 2))
      .mockResolvedValueOnce(page(31, "c4", 2))
      .mockResolvedValueOnce(page(41, "c5", 2))
      .mockResolvedValueOnce(page(51, "c6", 0));

    const result = await fetchContributionData(mockToken, mockUsername);

    expect(githubGraphQL).toHaveBeenCalledTimes(8);
    expect(result.repositories).toHaveLength(50);
  });

  it("falls back to zeroed contribution stats when contributionsCollection is null or missing", async () => {
    const mockResponse = {
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: null,
        repositories: {
          nodes: [],
          pageInfo: {
            hasNextPage: false,
            endCursor: null,
          },
        },
        contributionsCollection: null,
      },
    };

    mockUserId();
    vi.mocked(githubGraphQL).mockResolvedValueOnce(mockResponse as any);

    const result = await fetchContributionData(mockToken, mockUsername);

    expect(result.contributionStats).toEqual({
      totalCommitContributions: 0,
      totalPullRequestContributions: 0,
      totalIssueContributions: 0,
      totalPullRequestReviewContributions: 0,
      totalContributions: 0,
    });
  });

  it("maps empty commits array when defaultBranchRef is null", async () => {
    const repoWithoutDefaultBranch = {
      ...createMockRepo(1),
      defaultBranchRef: null,
    };

    const mockResponse = {
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: null,
        repositories: {
          nodes: [repoWithoutDefaultBranch],
          pageInfo: {
            hasNextPage: false,
            endCursor: null,
          },
        },
        contributionsCollection: {
          totalCommitContributions: 10,
          totalPullRequestContributions: 2,
          totalIssueContributions: 1,
          totalPullRequestReviewContributions: 0,
          contributionCalendar: { totalContributions: 13 },
        },
      },
    };

    mockUserId();
    vi.mocked(githubGraphQL).mockResolvedValueOnce(mockResponse);

    const result = await fetchContributionData(mockToken, mockUsername);

    expect(result.repositories).toHaveLength(1);
    expect(result.repositories[0].commits).toEqual([]);
    expect(result.repositories[0].commitCount).toBe(0);
  });

  it("asks GitHub only for commits the user wrote", async () => {
    mockUserId("U_kgDOabc");
    vi.mocked(githubGraphQL).mockResolvedValueOnce({
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: null,
        repositories: {
          nodes: [],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
        contributionsCollection: null,
      },
    });

    await fetchContributionData(mockToken, mockUsername);

    const [idQuery, , idVars] = vi.mocked(githubGraphQL).mock.calls[0];
    expect(idQuery).toMatch(/user\(login: \$login\) \{ id \}/);
    expect(idVars).toEqual({ login: mockUsername });

    const [pageQuery, , pageVars] = vi.mocked(githubGraphQL).mock.calls[2];
    expect(pageQuery).toMatch(
      /history\(first: 30, author: \{ id: \$authorId \}\)/
    );
    expect(pageVars).toMatchObject({ authorId: "U_kgDOabc" });
  });

  it("keeps only pull requests the user opened", async () => {
    const basePR = createMockRepo(1).pullRequests.nodes[0];
    const repo = {
      ...createMockRepo(1),
      pullRequests: {
        nodes: [
          { ...basePR, title: "Mine", author: { login: "octocat" } },
          {
            ...basePR,
            title: "Mine, other case",
            author: { login: "OctoCat" },
          },
          { ...basePR, title: "Teammate's", author: { login: "hubot" } },
          { ...basePR, title: "Deleted account's", author: null },
        ],
      },
    };
    mockUserId();
    vi.mocked(githubGraphQL).mockResolvedValueOnce({
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: null,
        repositories: {
          nodes: [repo],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
        contributionsCollection: null,
      },
    });

    const result = await fetchContributionData(mockToken, mockUsername);

    expect(result.repositories[0].pullRequests.map((pr) => pr.title)).toEqual([
      "Mine",
      "Mine, other case",
    ]);
  });

  function mockRepositories(...nodes: unknown[]) {
    mockScan([], ...nodes);
  }

  function mockScan(outsidePRs: unknown[], ...nodes: unknown[]) {
    mockUserId("U_octocat", outsidePRs);
    vi.mocked(githubGraphQL).mockResolvedValueOnce({
      user: {
        login: mockUsername,
        repositories: {
          nodes,
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      },
    });
  }

  function busyRepo(index: number) {
    const repo = createMockRepo(index);
    return {
      ...repo,
      defaultBranchRef: null,
      pullRequests: {
        pageInfo: { hasNextPage: true },
        nodes: Array.from({ length: 20 }, (_, i) => ({
          ...repo.pullRequests.nodes[0],
          number: i + 2,
          author: { login: "hubot" },
        })),
      },
    };
  }

  function authoredPR(index: number, number = 1) {
    return {
      ...createMockRepo(index).pullRequests.nodes[0],
      number,
      repository: {
        nameWithOwner: `octocat/repo-${index}`,
        visibility: "PUBLIC",
      },
    };
  }

  it("recovers authored merges beyond 20 teammate PRs in one bounded batch", async () => {
    const busy = busyRepo(1);
    mockRepositories(busy, busyRepo(2), {
      ...busyRepo(3),
      visibility: "PRIVATE",
    });
    const mine = {
      ...authoredPR(1),
      additions: 42,
      author: { login: "OctoCat" },
    };
    vi.mocked(githubGraphQL).mockResolvedValueOnce({
      r0: {
        issueCount: 1,
        nodes: [
          mine,
          null,
          { ...mine, number: 2, author: null },
          { ...mine, number: 3, author: { login: "hubot" } },
          { ...mine, number: 4, state: "OPEN" },
          {
            ...mine,
            number: 5,
            repository: { ...mine.repository, visibility: "INTERNAL" },
          },
          authoredPR(2, 6),
        ],
      },
      r1: { issueCount: 1, nodes: [authoredPR(2)] },
    });

    const data = await fetchContributionData(mockToken, mockUsername);
    expect(githubGraphQL).toHaveBeenCalledTimes(4);
    const [query, , variables] = vi.mocked(githubGraphQL).mock.calls[3];
    expect(vi.mocked(githubGraphQL).mock.calls[2][0]).toMatch(
      /pullRequests\([^)]*\)\s*\{\s*pageInfo\s*\{\s*hasNextPage/
    );
    expect(
      query.match(/search\(query: \$q\d, type: ISSUE, first: 20\)/g)
    ).toHaveLength(2);
    expect(variables).toEqual({
      q0: "is:pr is:merged is:public author:octocat repo:octocat/repo-1 sort:updated-desc",
      q1: "is:pr is:merged is:public author:octocat repo:octocat/repo-2 sort:updated-desc",
    });
    expect(data.repositories[0].pullRequests.map((pr) => pr.title)).toEqual([
      "PR 1",
    ]);
    expect(classifyContributions(data).contributionScores).toMatchObject({
      totalPRsMerged: 2,
      totalAdditions: 142,
      totalReposContributed: 2,
    });
  });

  it("merges direct and indexed results once, preserving newer PRs at the per-repo cap", async () => {
    const busy = busyRepo(1);
    busy.pullRequests.nodes[0] = { ...authoredPR(1, 22), title: "Fresh merge" };
    busy.pullRequests.nodes[1] = {
      ...authoredPR(1, 21),
      title: "Updated title",
    };
    mockRepositories(busy);
    vi.mocked(githubGraphQL).mockResolvedValueOnce({
      r0: {
        // The index hasn't caught up with the newest merge yet.
        issueCount: 20,
        nodes: Array.from({ length: 20 }, (_, i) => ({
          ...authoredPR(1, 21 - i),
          title: `Indexed ${21 - i}`,
        })),
      },
    });
    const data = await fetchContributionData(mockToken, mockUsername);
    const prs = data.repositories[0].pullRequests;
    expect(prs).toHaveLength(20);
    expect(prs.slice(0, 3).map((pr) => pr.title)).toEqual([
      "Fresh merge",
      "Updated title",
      "Indexed 20",
    ]);
    expect(prs.at(-1)?.title).toBe("Indexed 3");
    expect(data.repositories[0].mergedPRCount).toBe(21);
  });

  it("keeps the real number of merged PRs beside the 20-PR sample", async () => {
    const allMine = busyRepo(1);
    for (const pr of allMine.pullRequests.nodes) {
      pr.author = { login: mockUsername };
    }
    mockRepositories(allMine, busyRepo(2), createMockRepo(3));
    vi.mocked(githubGraphQL).mockResolvedValueOnce({
      r0: { issueCount: 189 },
      r1: {
        issueCount: 34,
        nodes: Array.from({ length: 20 }, (_, i) => authoredPR(2, 100 + i)),
      },
    });

    const data = await fetchContributionData(mockToken, mockUsername);

    const query = vi.mocked(githubGraphQL).mock.calls.at(-1)?.[0] ?? "";
    expect(query.match(/issueCount/g)).toHaveLength(2);
    // repo-1's sample is already full, so only its total is asked for.
    expect(query.match(/on PullRequest/g)).toHaveLength(1);
    expect(
      data.repositories.map((r) => [r.mergedPRCount, r.pullRequests.length])
    ).toEqual([
      [189, 20],
      [34, 20],
      [1, 1],
    ]);
  });

  it("excludes metadata-only projects from classification and fallback CV while retaining authored work", async () => {
    const unknown = {
      ...createMockRepo(1),
      defaultBranchRef: null,
      languages: {
        totalSize: 80,
        edges: [{ size: 80, node: { name: "Rust" } }],
      },
      repositoryTopics: { nodes: [{ topic: { name: "kubernetes" } }] },
      pullRequests: { nodes: [{ ...authoredPR(1), author: null }] },
    };
    const commitsOnly = { ...createMockRepo(2), pullRequests: { nodes: [] } };
    const fork = { ...createMockRepo(3), isFork: true, defaultBranchRef: null };
    mockRepositories(unknown, commitsOnly, fork);
    const data = await fetchContributionData(mockToken, mockUsername);
    expect(githubGraphQL).toHaveBeenCalledTimes(3);
    const analysis = classifyContributions(data);
    expect(analysis.repositoryAnalyses.map((repo) => repo.name)).toEqual([
      "repo-2",
      "repo-3",
    ]);
    expect(analysis.contributionScores).toMatchObject({
      totalReposContributed: 2,
      // repo-2's history reports 122 commits by the user (one is sampled).
      totalCommits: 122,
      totalPRsMerged: 1,
    });
    const cv = await generateResumeContent(analysis, "Full Stack Developer");
    expect(cv.projectDescriptions.map((repo) => repo.name).sort()).toEqual([
      "repo-2",
      "repo-3",
    ]);
    expect(JSON.stringify({ analysis, cv })).not.toMatch(
      /repo-1|Rust|kubernetes/i
    );
  });

  it("keeps direct contributions and fetches later pages when PR search fails", async () => {
    const busy = busyRepo(1);
    busy.pullRequests.nodes[0] = {
      ...authoredPR(1, 22),
      title: "Direct merge",
    };
    mockUserId();
    vi.mocked(githubGraphQL)
      .mockResolvedValueOnce({
        user: {
          login: mockUsername,
          repositories: {
            nodes: [busy],
            pageInfo: { hasNextPage: true, endCursor: "page-2" },
          },
        },
      })
      .mockRejectedValueOnce(new Error("GitHub search unavailable"))
      .mockResolvedValueOnce({
        user: {
          login: mockUsername,
          repositories: {
            nodes: [createMockRepo(2)],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      });

    const data = await fetchContributionData(mockToken, mockUsername);

    expect(data.repositories.map((repo) => repo.name)).toEqual([
      "repo-1",
      "repo-2",
    ]);
    expect(data.repositories[0].pullRequests.map((pr) => pr.title)).toEqual([
      "Direct merge",
    ]);
    expect(data.repositories[0].mergedPRCount).toBe(1);
    expect(data.repositories[1].commits).toHaveLength(1);
    expect(githubGraphQL).toHaveBeenNthCalledWith(
      5,
      expect.stringContaining("CvContributions"),
      mockToken,
      expect.objectContaining({ after: "page-2" }),
      expect.anything()
    );
  });

  it.each([new GitHubAuthError(), new GitHubRateLimitError(new Date(), 30)])(
    "propagates %s rather than caching incomplete authored PRs",
    async (error) => {
      mockRepositories(busyRepo(1));
      vi.mocked(githubGraphQL).mockRejectedValueOnce(error);
      await expect(fetchContributionData(mockToken, mockUsername)).rejects.toBe(
        error
      );
    }
  );

  describe("pull requests in other people's projects", () => {
    function outsidePR(nameWithOwner: string, overrides = {}) {
      const name = nameWithOwner.split("/")[1];
      return {
        ...createMockRepo(1).pullRequests.nodes[0],
        number: 1,
        repository: {
          name,
          nameWithOwner,
          description: `About ${name}`,
          url: `https://github.com/${nameWithOwner}`,
          stargazerCount: 900,
          forkCount: 80,
          isFork: false,
          visibility: "PUBLIC",
        },
        ...overrides,
      };
    }
    const scan = () => fetchContributionData(mockToken, mockUsername);
    const names = (data: Awaited<ReturnType<typeof scan>>) =>
      data.repositories.map((repo) => repo.nameWithOwner);

    it("adds them without crediting the project's languages or topics", async () => {
      mockScan(
        [
          outsidePR("acme/widgets", { title: "Fix login", additions: 30 }),
          outsidePR("acme/gadgets"),
          outsidePR("acme/widgets", {
            title: "Add tests",
            author: { login: "OctoCat" },
          }),
        ],
        createMockRepo(1)
      );

      const data = await scan();

      expect(githubGraphQL).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining("CvOutsidePRs"),
        mockToken,
        {
          search:
            "is:pr is:merged is:public author:octocat -user:octocat sort:updated-desc",
          first: 100,
        },
        { retries: 0, signal: expect.any(AbortSignal) }
      );
      const widgets = data.repositories.find((r) => r.name === "widgets");
      expect(widgets).toMatchObject({
        nameWithOwner: "acme/widgets",
        description: "About widgets",
        url: "https://github.com/acme/widgets",
        stargazerCount: 900,
        languages: [],
        topics: [],
        commits: [],
      });
      expect(widgets?.pullRequests.map((pr) => pr.title)).toEqual([
        "Fix login",
        "Add tests",
      ]);
      expect(classifyContributions(data).contributionScores).toMatchObject({
        totalPRsMerged: 4,
        totalAdditions: 330,
        totalReposContributed: 3,
      });
    });

    it("ignores results already scanned, not public or not the user's", async () => {
      const secret = outsidePR("acme/secret");
      mockScan(
        [
          null,
          outsidePR("octocat/repo-1"),
          {
            ...secret,
            repository: { ...secret.repository, visibility: "INTERNAL" },
          },
          outsidePR("acme/widgets", { author: { login: "hubot" } }),
          outsidePR("acme/widgets", { state: "OPEN" }),
        ],
        createMockRepo(1)
      );

      const data = await scan();

      expect(names(data)).toEqual(["octocat/repo-1"]);
      expect(data.repositories[0].pullRequests).toHaveLength(1);
    });

    it("lists each project by its newest merge, among the user's repositories", async () => {
      mockScan(
        [
          // GitHub sorts by update, so an older merge can come first.
          outsidePR("acme/widgets", { mergedAt: "2026-01-05T00:00:00Z" }),
          outsidePR("acme/gadgets", { mergedAt: "2026-02-05T00:00:00Z" }),
          outsidePR("acme/widgets", { mergedAt: "2026-04-05T00:00:00Z" }),
        ],
        { ...createMockRepo(1), pushedAt: "2026-05-01T00:00:00Z" },
        { ...createMockRepo(2), pushedAt: "2026-03-01T00:00:00Z" }
      );

      const data = await scan();

      expect(vi.mocked(githubGraphQL).mock.calls[2][0]).toContain("pushedAt");
      expect(names(data)).toEqual([
        "octocat/repo-1",
        "acme/widgets",
        "octocat/repo-2",
        "acme/gadgets",
      ]);
    });

    it("leaves out a fork that only repeats the work merged in the original", async () => {
      const fork = (index: number, commits: number) => ({
        ...createMockRepo(index),
        isFork: true,
        parent: { nameWithOwner: `acme/repo-${index}` },
        pullRequests: { nodes: [] },
        defaultBranchRef: {
          target: { history: { totalCount: commits, nodes: [] } },
        },
      });
      mockScan(
        [outsidePR("acme/repo-1"), outsidePR("acme/repo-2")],
        fork(1, 1),
        fork(2, 2), // one more commit than was merged
        fork(3, 1) // nothing merged in the original
      );

      const data = await scan();

      expect(vi.mocked(githubGraphQL).mock.calls[2][0]).toContain(
        "parent { nameWithOwner }"
      );
      expect(names(data).sort()).toEqual([
        "acme/repo-1",
        "acme/repo-2",
        "octocat/repo-2",
        "octocat/repo-3",
      ]);
    });

    it.each([
      {
        name: "asks for fewer when GitHub runs out of time",
        answers: [new GitHubApiError(502), [outsidePR("acme/widgets")]],
        asked: [100, 50],
        found: ["acme/widgets", "octocat/repo-1"],
      },
      {
        name: "goes on without them when GitHub runs out of time twice",
        answers: [new GitHubApiError(502), new GitHubApiError(504)],
        asked: [100, 50],
        found: ["octocat/repo-1"],
      },
      {
        name: "goes on without them after any other error",
        answers: [new Error("GitHub search unavailable")],
        asked: [100],
        found: ["octocat/repo-1"],
      },
    ])("$name", async ({ answers, asked, found }) => {
      const queue = [...answers];
      vi.mocked(githubGraphQL).mockImplementation(async (query) => {
        if (query.includes("CvUserId")) return { user: { id: "U_octocat" } };
        if (query.includes("CvOutsidePRs")) {
          const answer = queue.shift();
          if (answer instanceof Error) throw answer;
          return { search: { nodes: answer } };
        }
        return {
          user: {
            login: mockUsername,
            repositories: {
              nodes: [createMockRepo(1)],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        };
      });

      expect(names(await scan())).toEqual(found);
      expect(
        vi
          .mocked(githubGraphQL)
          .mock.calls.filter(([query]) => query.includes("CvOutsidePRs"))
          .map(([, , variables]) => variables?.first)
      ).toEqual(asked);
    });

    it.each([new GitHubAuthError(), new GitHubRateLimitError(new Date(), 30)])(
      "propagates %s rather than caching a resume without them",
      async (error) => {
        vi.mocked(githubGraphQL)
          .mockResolvedValueOnce({ user: { id: "U_octocat" } })
          .mockRejectedValueOnce(error)
          .mockResolvedValueOnce({
            user: {
              login: mockUsername,
              repositories: {
                nodes: [createMockRepo(1)],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          });

        await expect(scan()).rejects.toBe(error);
      }
    );

    it("reports a failed page once when this search fails too", async () => {
      vi.mocked(githubGraphQL)
        .mockResolvedValueOnce({ user: { id: "U_octocat" } })
        .mockRejectedValueOnce(new GitHubAuthError())
        .mockRejectedValueOnce(new GitHubApiError(500));

      // Vitest fails the run if the search is left as an unhandled rejection.
      await expect(scan()).rejects.toThrow(/500/);
    });
  });

  it("throws specific not found error when user is null", async () => {
    vi.mocked(githubGraphQL).mockResolvedValueOnce({ user: null });

    await expect(
      fetchContributionData(mockToken, "unknown-user")
    ).rejects.toThrow('GitHub user "unknown-user" not found.');
  });

  it("propagates GitHubRateLimitError without generic wrapping", async () => {
    const rateLimitError = new GitHubRateLimitError(
      new Date(Date.now() + 60000),
      60
    );
    vi.mocked(githubGraphQL).mockRejectedValueOnce(rateLimitError);

    await expect(
      fetchContributionData(mockToken, mockUsername)
    ).rejects.toThrow(GitHubRateLimitError);
  });

  it("propagates GitHubAuthError without generic wrapping", async () => {
    vi.mocked(githubGraphQL).mockRejectedValueOnce(new GitHubAuthError());

    await expect(
      fetchContributionData(mockToken, mockUsername)
    ).rejects.toThrow(GitHubAuthError);
  });

  it("wraps generic network errors with descriptive context message", async () => {
    vi.mocked(githubGraphQL).mockRejectedValueOnce(
      new Error("ETIMEDOUT connection failed")
    );

    await expect(
      fetchContributionData(mockToken, mockUsername)
    ).rejects.toThrow(
      'Failed to fetch GitHub contribution data for "octocat": ETIMEDOUT connection failed'
    );
  });

  it("converts and wraps non-Error rejections gracefully", async () => {
    vi.mocked(githubGraphQL).mockRejectedValueOnce("Service Unavailable 503");

    await expect(
      fetchContributionData(mockToken, mockUsername)
    ).rejects.toThrow(
      'Failed to fetch GitHub contribution data for "octocat": Service Unavailable 503'
    );
  });
  describe("slow GitHub pages", () => {
    const stats = {
      totalCommitContributions: 100,
      totalPullRequestContributions: 10,
      totalIssueContributions: 5,
      totalPullRequestReviewContributions: 5,
      contributionCalendar: { totalContributions: 120 },
    };
    const page = (start: number, count: number, cursor: string | null) => ({
      user: {
        login: "octocat",
        avatarUrl: "https://github.com/octocat.png",
        bio: null,
        repositories: {
          nodes: Array.from({ length: count }, (_, i) =>
            createMockRepo(start + i)
          ),
          pageInfo: { hasNextPage: cursor !== null, endCursor: cursor },
        },
        contributionsCollection: stats,
      },
    });
    const pageCalls = () =>
      vi
        .mocked(githubGraphQL)
        .mock.calls.filter(([query]) => query.includes("CvContributions"));

    it("halves the page after GitHub times out on it instead of failing", async () => {
      mockUserId();
      vi.mocked(githubGraphQL)
        .mockRejectedValueOnce(new GitHubApiError(502))
        .mockResolvedValueOnce(page(1, 5, "c1"))
        .mockResolvedValueOnce(page(6, 3, null));

      const result = await fetchContributionData(mockToken, mockUsername);

      const sizes = pageCalls().map(([, , vars]) => vars?.first);
      expect(sizes).toEqual([10, 5, 10]);
      // The failed page is asked for again from the same place.
      expect(pageCalls()[1][2]).toMatchObject({ after: null });
      expect(result.repositories).toHaveLength(8);
      expect(result.contributionStats.totalContributions).toBe(120);
    });

    it("steps past a single repository GitHub cannot load in time", async () => {
      mockUserId();
      const slow = () => new GitHubApiError(504);
      vi.mocked(githubGraphQL)
        .mockRejectedValueOnce(slow()) // 10
        .mockRejectedValueOnce(slow()) // 5
        .mockRejectedValueOnce(slow()) // 3
        .mockRejectedValueOnce(slow()) // 2
        .mockRejectedValueOnce(slow()) // 1
        .mockResolvedValueOnce({
          user: {
            repositories: {
              pageInfo: { hasNextPage: true, endCursor: "after-slow" },
            },
          },
        })
        .mockResolvedValueOnce(page(2, 2, null));

      const result = await fetchContributionData(mockToken, mockUsername);

      const calls = vi.mocked(githubGraphQL).mock.calls;
      expect(calls[7][0]).toContain("CvRepoCursor");
      expect(calls[7][2]).toMatchObject({ after: null });
      expect(calls[8][2]).toMatchObject({ after: "after-slow", first: 1 });
      expect(result.repositories.map((r) => r.name)).toEqual([
        "repo-2",
        "repo-3",
      ]);
    });

    it("stops at the time budget and returns the repositories it has", async () => {
      let now = 1_000_000;
      const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
      try {
        mockUserId();
        vi.mocked(githubGraphQL)
          .mockImplementationOnce(async () => {
            now += 9_000;
            return page(1, 10, "c1");
          })
          .mockImplementationOnce(async () => {
            now += 9_000;
            return page(11, 10, "c2");
          });

        const result = await fetchContributionData(mockToken, mockUsername);

        // 18s used of 20s: a third page is not started.
        expect(pageCalls()).toHaveLength(2);
        expect(result.repositories).toHaveLength(20);
      } finally {
        clock.mockRestore();
      }
    });

    it("keeps the repositories it has when a page times out past the budget", async () => {
      let now = 1_000_000;
      const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
      try {
        mockUserId();
        vi.mocked(githubGraphQL)
          .mockImplementationOnce(async () => {
            now += 8_000;
            return page(1, 10, "c1");
          })
          .mockImplementationOnce(async () => {
            now += 11_000;
            throw new GitHubApiError(502);
          });

        const result = await fetchContributionData(mockToken, mockUsername);

        expect(pageCalls()).toHaveLength(2);
        expect(result.repositories).toHaveLength(10);
      } finally {
        clock.mockRestore();
      }
    });

    it("still reports a timeout when no page loaded at all", async () => {
      let now = 1_000_000;
      const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
      try {
        mockUserId();
        vi.mocked(githubGraphQL).mockImplementationOnce(async () => {
          now += 21_000;
          throw new GitHubApiError(502);
        });

        await expect(
          fetchContributionData(mockToken, mockUsername)
        ).rejects.toThrow(/502/);
      } finally {
        clock.mockRestore();
      }
    });

    it("does not retry other errors as slow pages", async () => {
      mockUserId();
      vi.mocked(githubGraphQL).mockRejectedValueOnce(new GitHubApiError(500));

      await expect(
        fetchContributionData(mockToken, mockUsername)
      ).rejects.toThrow(/500/);
      expect(pageCalls()).toHaveLength(1);
    });

    it("asks for contribution totals with the first page only", async () => {
      mockUserId();
      vi.mocked(githubGraphQL)
        .mockResolvedValueOnce(page(1, 10, "c1"))
        .mockResolvedValueOnce(page(11, 2, null));

      await fetchContributionData(mockToken, mockUsername);

      expect(pageCalls().map(([, , vars]) => vars?.withStats)).toEqual([
        true,
        false,
      ]);
      expect(pageCalls()[0][0]).toContain(
        "contributionsCollection @include(if: $withStats)"
      );
    });
  });
});
