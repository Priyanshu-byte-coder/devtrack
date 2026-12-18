import { describe, expect, it } from "vitest";
import {
  buildImpactGraph,
  computeImpactLayout,
  DEFAULT_IMPACT_FILTERS,
  mergeImpactDatasets,
  type ImpactMapDataset,
} from "@/lib/impact-map";
import { parseImpactGraphQLResponse } from "@/lib/impact-map-fetch";

const NOW = new Date("2026-12-18T12:00:00.000Z");

function sampleDataset(): ImpactMapDataset {
  return {
    developer: {
      login: "pratik",
      name: "Pratik",
      avatarUrl: "https://avatars.githubusercontent.com/u/1",
      url: "https://github.com/pratik",
    },
    repositories: {
      "org/alpha": {
        nameWithOwner: "org/alpha",
        url: "https://github.com/org/alpha",
        stars: 1200,
        primaryLanguage: { name: "TypeScript", color: "#3178c6" },
        isPrivate: false,
        ownerLogin: "org",
      },
      "org/beta": {
        nameWithOwner: "org/beta",
        url: "https://github.com/org/beta",
        stars: 340,
        primaryLanguage: { name: "Go", color: "#00ADD8" },
        isPrivate: false,
        ownerLogin: "org",
      },
    },
    collaborators: {
      alice: {
        login: "alice",
        avatarUrl: "https://avatars.githubusercontent.com/u/2",
        url: "https://github.com/alice",
      },
      bob: {
        login: "bob",
        avatarUrl: "https://avatars.githubusercontent.com/u/3",
        url: "https://github.com/bob",
      },
    },
    events: [
      {
        id: "pr-1-alice",
        type: "merged_pr",
        occurredAt: "2026-12-10T10:00:00.000Z",
        repo: "org/alpha",
        collaborator: "alice",
        title: "Add impact map graph",
        url: "https://github.com/org/alpha/pull/1",
      },
      {
        id: "pr-1-bob",
        type: "merged_pr",
        occurredAt: "2026-12-10T10:00:00.000Z",
        repo: "org/alpha",
        collaborator: "bob",
        title: "Add impact map graph",
        url: "https://github.com/org/alpha/pull/1",
      },
      {
        id: "rev-1",
        type: "review",
        occurredAt: "2026-12-05T10:00:00.000Z",
        repo: "org/alpha",
        collaborator: "alice",
        title: "Fix cache key",
        url: "https://github.com/org/alpha/pull/2",
      },
      {
        id: "issue-1",
        type: "issue",
        occurredAt: "2026-10-01T10:00:00.000Z",
        repo: "org/beta",
        collaborator: "bob",
        title: "Memory leak in worker",
        url: "https://github.com/org/beta/issues/9",
      },
      {
        id: "commit-old",
        type: "commit",
        occurredAt: "2026-02-01T10:00:00.000Z",
        repo: "org/beta",
        collaborator: null,
        title: "5 commits to org/beta",
        url: "https://github.com/org/beta",
        count: 5,
      },
    ],
    fetchedAt: NOW.toISOString(),
    partial: false,
  };
}

describe("buildImpactGraph", () => {
  it("builds developer, repository, and collaborator nodes and edges without double counting", () => {
    const graph = buildImpactGraph(
      sampleDataset(),
      { ...DEFAULT_IMPACT_FILTERS, timeRange: "90d" },
      NOW
    );

    expect(graph.summary.totalRepositories).toBe(2);
    expect(graph.summary.uniqueCollaborators).toBe(2);
    // pr-1 (counted once despite 2 reviewers) + rev-1 + issue-1 = 3; commit-old is >90d ago
    expect(graph.summary.totalContributions).toBe(3);
    expect(graph.summary.mostActiveRepository?.nameWithOwner).toBe("org/alpha");
    expect(graph.summary.mostActiveRepository?.count).toBe(2);
    expect(graph.summary.mostFrequentCollaboration?.login).toBe("alice");
    expect(graph.summary.mostFrequentCollaboration?.count).toBe(2);

    const devNode = graph.nodes.find((n) => n.kind === "developer");
    const repoNodes = graph.nodes.filter((n) => n.kind === "repository");
    const collabNodes = graph.nodes.filter((n) => n.kind === "collaborator");

    expect(devNode).toBeDefined();
    expect(repoNodes).toHaveLength(2);
    expect(collabNodes).toHaveLength(2);

    expect(graph.edges.some((e) => e.kind === "developer_repo")).toBe(true);
    expect(graph.edges.some((e) => e.kind === "collaborator_repo")).toBe(true);
    expect(graph.edges.some((e) => e.kind === "developer_collaborator")).toBe(
      true
    );
  });

  it("filters by repository, collaborator, contributionType, and timeRange", () => {
    const ds = sampleDataset();

    const onlyAlpha = buildImpactGraph(
      ds,
      { ...DEFAULT_IMPACT_FILTERS, repository: "org/alpha", timeRange: "90d" },
      NOW
    );
    expect(onlyAlpha.summary.totalRepositories).toBe(1);
    expect(onlyAlpha.summary.mostActiveRepository?.nameWithOwner).toBe(
      "org/alpha"
    );

    const onlyReviews = buildImpactGraph(
      ds,
      {
        ...DEFAULT_IMPACT_FILTERS,
        contributionType: "review",
        timeRange: "90d",
      },
      NOW
    );
    expect(onlyReviews.summary.totalContributions).toBe(1);
    expect(onlyReviews.summary.uniqueCollaborators).toBe(1);
    expect(onlyReviews.summary.mostFrequentCollaboration?.login).toBe("alice");

    const onlyBob = buildImpactGraph(
      ds,
      { ...DEFAULT_IMPACT_FILTERS, collaborator: "bob", timeRange: "90d" },
      NOW
    );
    expect(onlyBob.summary.uniqueCollaborators).toBe(1);
    expect(onlyBob.summary.totalRepositories).toBe(2);

    const fullYear = buildImpactGraph(
      ds,
      { ...DEFAULT_IMPACT_FILTERS, timeRange: "365d" },
      NOW
    );
    expect(fullYear.summary.totalContributions).toBe(8);
  });

  it("returns empty nodes and null top metrics when dataset has no matching events", () => {
    const empty: ImpactMapDataset = {
      ...sampleDataset(),
      events: [],
    };
    const graph = buildImpactGraph(empty, DEFAULT_IMPACT_FILTERS, NOW);

    expect(graph.nodes).toEqual([]);
    expect(graph.edges).toEqual([]);
    expect(graph.summary).toEqual({
      totalRepositories: 0,
      uniqueCollaborators: 0,
      totalContributions: 0,
      mostActiveRepository: null,
      mostFrequentCollaboration: null,
    });
  });

  it("computes finite deterministic layout coordinates for all nodes", () => {
    const graph = buildImpactGraph(
      sampleDataset(),
      { ...DEFAULT_IMPACT_FILTERS, timeRange: "365d" },
      NOW
    );
    const positions = computeImpactLayout(graph.nodes, graph.edges, 860, 540);
    for (const node of graph.nodes) {
      const pos = positions[node.id];
      expect(pos).toBeDefined();
      expect(Number.isFinite(pos.x)).toBe(true);
      expect(Number.isFinite(pos.y)).toBe(true);
    }
    expect(positions["dev:pratik"]).toEqual({ x: 430, y: 270 });
  });
});

describe("parseImpactGraphQLResponse", () => {
  it("handles empty or incomplete GraphQL payloads gracefully", () => {
    const parsed = parseImpactGraphQLResponse(
      {
        data: { user: null },
        errors: [{ message: "Partial failure" }],
      },
      "pratik",
      {},
      NOW
    );
    expect(parsed.developer.login).toBe("pratik");
    expect(parsed.events).toEqual([]);
    expect(parsed.partial).toBe(true);
  });

  it("filters bots, self, and excluded orgs while preserving valid collaborations", () => {
    const parsed = parseImpactGraphQLResponse(
      {
        data: {
          user: {
            login: "pratik",
            name: "Pratik",
            avatarUrl: "https://avatars.githubusercontent.com/u/1",
            url: "https://github.com/pratik",
            contributionsCollection: {
              pullRequestContributions: {
                nodes: [
                  {
                    occurredAt: "2026-12-10T00:00:00Z",
                    pullRequest: {
                      number: 10,
                      title: "Public PR",
                      url: "https://github.com/oss/repo/pull/10",
                      state: "MERGED",
                      createdAt: "2026-12-09T00:00:00Z",
                      mergedAt: "2026-12-10T00:00:00Z",
                      repository: {
                        nameWithOwner: "oss/repo",
                        url: "https://github.com/oss/repo",
                        stargazerCount: 500,
                        isPrivate: false,
                        owner: { login: "oss" },
                        primaryLanguage: {
                          name: "TypeScript",
                          color: "#3178c6",
                        },
                      },
                      reviews: {
                        nodes: [
                          {
                            submittedAt: "2026-12-10T00:00:00Z",
                            author: { login: "dependabot[bot]" },
                          },
                          {
                            submittedAt: "2026-12-10T00:00:00Z",
                            author: { login: "pratik" },
                          },
                          {
                            submittedAt: "2026-12-10T00:00:00Z",
                            author: { login: "maintainer" },
                          },
                        ],
                      },
                    },
                  },
                  {
                    occurredAt: "2026-12-11T00:00:00Z",
                    pullRequest: {
                      number: 11,
                      title: "Excluded org PR",
                      url: "https://github.com/secret-org/repo/pull/11",
                      state: "OPEN",
                      repository: {
                        nameWithOwner: "secret-org/repo",
                        url: "https://github.com/secret-org/repo",
                        stargazerCount: 1,
                        isPrivate: true,
                        owner: { login: "secret-org" },
                      },
                    },
                  },
                ],
              },
              commitContributionsByRepository: [
                {
                  contributions: { totalCount: 7 },
                  repository: {
                    nameWithOwner: "oss/repo",
                    url: "https://github.com/oss/repo",
                    stargazerCount: 500,
                    isPrivate: false,
                    owner: { login: "oss" },
                    defaultBranchRef: {
                      target: {
                        history: {
                          nodes: [
                            {
                              committedDate: "2026-12-12T00:00:00Z",
                              author: { user: { login: "coauthor" } },
                            },
                          ],
                        },
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      },
      "pratik",
      { excludedOrgs: ["secret-org"] },
      NOW
    );

    expect(Object.keys(parsed.repositories)).toEqual(["oss/repo"]);
    expect(Object.keys(parsed.collaborators).sort()).toEqual([
      "coauthor",
      "maintainer",
    ]);
    expect(parsed.partial).toBe(false);
  });

  it("merges datasets across multiple accounts", () => {
    const ds1 = sampleDataset();
    const ds2: ImpactMapDataset = {
      ...sampleDataset(),
      repositories: {
        "org/gamma": {
          nameWithOwner: "org/gamma",
          url: "https://github.com/org/gamma",
          stars: 50,
          primaryLanguage: null,
          isPrivate: false,
          ownerLogin: "org",
        },
      },
      events: [
        {
          id: "extra-1",
          type: "pr",
          occurredAt: "2026-12-15T10:00:00.000Z",
          repo: "org/gamma",
          collaborator: "alice",
          title: "New PR",
          url: "https://github.com/org/gamma/pull/4",
        },
      ],
      partial: true,
    };

    const merged = mergeImpactDatasets([ds1, ds2]);
    expect(Object.keys(merged.repositories)).toContain("org/gamma");
    expect(merged.events.length).toBe(ds1.events.length + 1);
    expect(merged.partial).toBe(true);
  });
});
