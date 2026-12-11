/**
 * cv-github-fetcher.ts
 *
 * Fetches comprehensive GitHub contribution data using a single GraphQL query.
 * This module is the data-acquisition layer for the AI-Powered CV Generator.
 *
 * @module cv-github-fetcher
 */

import {
  GitHubAuthError,
  githubGraphQL,
  GitHubRateLimitError,
} from "@/lib/github-fetch";
import type {
  GitHubContributionData,
  RepositoryData,
  PullRequestData,
  CommitData,
  ContributionStats,
} from "@/types/cv-types";

/* ------------------------------------------------------------------ */
/*  GraphQL response shapes                                            */
/* ------------------------------------------------------------------ */

interface GQLLanguageEdge {
  size: number;
  node: { name: string };
}

interface GQLTopicNode {
  topic: { name: string };
}

interface GQLLabelNode {
  name: string;
}

interface GQLPullRequestNode {
  title: string;
  body: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  state: "MERGED" | "OPEN" | "CLOSED";
  mergedAt: string | null;
  createdAt: string;
  labels: { nodes: GQLLabelNode[] };
  /** Null when the author's account was deleted ("ghost"). */
  author: { login: string } | null;
}

interface GQLCommitNode {
  message: string;
  committedDate: string;
}

interface GQLRepositoryNode {
  name: string;
  nameWithOwner: string;
  description: string | null;
  url: string;
  stargazerCount: number;
  forkCount: number;
  isFork: boolean;
  visibility: "PUBLIC" | "PRIVATE" | "INTERNAL";
  languages: { totalSize: number; edges: GQLLanguageEdge[] };
  repositoryTopics: { nodes: GQLTopicNode[] };
  pullRequests: { nodes: GQLPullRequestNode[] };
  defaultBranchRef: {
    target: {
      history: { totalCount?: number; nodes: GQLCommitNode[] };
    };
  } | null;
}

interface GQLContributionsCollection {
  totalCommitContributions: number;
  totalPullRequestContributions: number;
  totalIssueContributions: number;
  totalPullRequestReviewContributions: number;
  contributionCalendar: { totalContributions: number };
}

interface GQLUserResponse {
  user: {
    login: string;
    avatarUrl: string;
    bio: string | null;
    repositories: {
      nodes: GQLRepositoryNode[];
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
    };
    contributionsCollection: GQLContributionsCollection;
  };
}

/* ------------------------------------------------------------------ */
/*  Query builder                                                      */
/* ------------------------------------------------------------------ */

/** Repositories fetched in total, and per request. */
const REPO_LIMIT = 50;
const REPO_PAGE_SIZE = 10;

/**
 * One page of repositories with their merged PRs and recent default-branch
 * commits. GitHub answers 502 once a query exceeds its ~10s budget: fifty
 * repositories in one request did, as did per-commit diff stats, so
 * repositories are paged and commits carry no diff stats.
 *
 * Only public repositories are requested. The query runs with the user's
 * OAuth token (`repo` scope), so without the filter it also returns their
 * private and employer-organization repositories. Their names, descriptions,
 * PR text and commit messages would then be sent to the model and printed on
 * a résumé the user shares with others.
 *
 * Only the user's own work is counted. Repositories include ones the user
 * collaborates on or that belong to their organizations, where most commits
 * and pull requests can be other people's. Commits are filtered by GitHub
 * (`history(author:)`, which needs the user's node ID, see `USER_ID_QUERY`),
 * so `totalCount` is the user's commit count too. Repository pull requests
 * cannot be filtered by author in GraphQL, so each one carries its author's
 * login and `mapRepository` drops the rest.
 */
const CONTRIBUTION_QUERY = `
query CvContributions($login: String!, $authorId: ID!, $first: Int!, $after: String) {
  user(login: $login) {
    login
    avatarUrl
    bio
    repositories(
      first: $first
      after: $after
      privacy: PUBLIC
      orderBy: { field: PUSHED_AT, direction: DESC }
      ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]
    ) {
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        nameWithOwner
        description
        url
        stargazerCount
        forkCount
        isFork
        visibility
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          totalSize
          edges { size node { name } }
        }
        repositoryTopics(first: 10) {
          nodes { topic { name } }
        }
        pullRequests(
          first: 20
          states: MERGED
          orderBy: { field: UPDATED_AT, direction: DESC }
        ) {
          nodes {
            title
            body
            additions
            deletions
            changedFiles
            state
            mergedAt
            createdAt
            labels(first: 5) { nodes { name } }
            author { login }
          }
        }
        defaultBranchRef {
          target {
            ... on Commit {
              history(first: 30, author: { id: $authorId }) {
                totalCount
                nodes {
                  message
                  committedDate
                }
              }
            }
          }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      totalPullRequestReviewContributions
      contributionCalendar { totalContributions }
    }
  }
}`;

/** The user's GraphQL node ID, needed to filter commit history by author. */
const USER_ID_QUERY = `
query CvUserId($login: String!) {
  user(login: $login) { id }
}`;

interface GQLUserIdResponse {
  user: { id: string } | null;
}

/* ------------------------------------------------------------------ */
/*  Data mappers                                                       */
/* ------------------------------------------------------------------ */

/** Maps a raw GraphQL pull-request node to the application type. */
function mapPullRequest(pr: GQLPullRequestNode): PullRequestData {
  return {
    title: pr.title,
    body: pr.body,
    additions: pr.additions,
    deletions: pr.deletions,
    changedFiles: pr.changedFiles,
    labels: pr.labels.nodes.map((l) => l.name),
    state: pr.state,
    mergedAt: pr.mergedAt,
    createdAt: pr.createdAt,
  };
}

/** Maps a raw GraphQL commit node to the application type. */
function mapCommit(c: GQLCommitNode): CommitData {
  return {
    message: c.message,
    committedDate: c.committedDate,
    // Per-commit diff stats are too slow for GitHub to compute in bulk (the
    // query 502s); line totals come from merged pull requests instead.
    additions: 0,
    deletions: 0,
  };
}

/** Whether a pull request was opened by `login` (GitHub logins ignore case). */
function isAuthoredBy(pr: GQLPullRequestNode, login: string): boolean {
  return pr.author?.login.toLowerCase() === login.toLowerCase();
}

/** Maps a raw GraphQL repository node to the application type, keeping only
 *  pull requests the user opened. */
function mapRepository(repo: GQLRepositoryNode, login: string): RepositoryData {
  const commits: CommitData[] =
    repo.defaultBranchRef?.target?.history?.nodes?.map(mapCommit) ?? [];

  const languageEdges = repo.languages?.edges ?? [];
  const totalSize = repo.languages?.totalSize ?? 0;
  const languageShares: Record<string, number> = {};
  for (const edge of languageEdges) {
    languageShares[edge.node.name] = totalSize > 0 ? edge.size / totalSize : 0;
  }

  return {
    name: repo.name,
    nameWithOwner: repo.nameWithOwner,
    description: repo.description,
    url: repo.url,
    stargazerCount: repo.stargazerCount,
    forkCount: repo.forkCount,
    isForked: repo.isFork,
    languages: languageEdges.map((e) => e.node.name),
    languageShares,
    topics: repo.repositoryTopics.nodes.map((t) => t.topic.name),
    pullRequests: repo.pullRequests.nodes
      .filter((pr) => isAuthoredBy(pr, login))
      .map(mapPullRequest),
    commits,
    commitCount:
      repo.defaultBranchRef?.target?.history?.totalCount ?? commits.length,
  };
}

/** Maps the raw contributions-collection to our flat stats shape. */
function mapContributionStats(
  c: GQLContributionsCollection
): ContributionStats {
  return {
    totalCommitContributions: c.totalCommitContributions,
    totalPullRequestContributions: c.totalPullRequestContributions,
    totalIssueContributions: c.totalIssueContributions,
    totalPullRequestReviewContributions: c.totalPullRequestReviewContributions,
    totalContributions: c.contributionCalendar.totalContributions,
  };
}

/* ------------------------------------------------------------------ */
/*  Public API                                                         */
/* ------------------------------------------------------------------ */

/**
 * Fetch comprehensive GitHub contribution data for a user.
 *
 * Looks up the user's node ID, then pages through their top 50 public repositories
 * (by most-recent push), their languages, topics, merged pull requests,
 * recent commit history, and global contribution statistics.
 *
 * The function falls back gracefully — if any nested field is missing or
 * the API returns partial data, the result will contain empty arrays /
 * zeroed counters rather than throwing.
 *
 * @param token  - GitHub personal access token (PAT) or OAuth token
 * @param username - GitHub login (e.g. "octocat")
 * @returns Normalised contribution data ready for classification
 *
 * @throws {GitHubAuthError} when the GitHub token is revoked or expired (HTTP 401)
 * @throws {GitHubRateLimitError} when the token's rate limit is exhausted
 * @throws {Error} for unexpected network / parse failures
 */
export async function fetchContributionData(
  token: string,
  username: string
): Promise<GitHubContributionData> {
  let data: GQLUserResponse | null = null;
  const repositoryNodes: GQLRepositoryNode[] = [];
  try {
    const idResult = await githubGraphQL<GQLUserIdResponse>(
      USER_ID_QUERY,
      token,
      { login: username }
    );
    const authorId = idResult?.user?.id;
    let after: string | null = null;
    // No ID means no such user; the not-found check below reports it.
    while (authorId && repositoryNodes.length < REPO_LIMIT) {
      const page: GQLUserResponse = await githubGraphQL<GQLUserResponse>(
        CONTRIBUTION_QUERY,
        token,
        {
          login: username,
          authorId,
          first: Math.min(REPO_PAGE_SIZE, REPO_LIMIT - repositoryNodes.length),
          after,
        }
      );
      data ??= page;
      if (!page?.user) break;
      // The query already asks for public repositories only; check each node
      // as well, so an internal or private repository never reaches the model
      // even if GitHub returns one.
      repositoryNodes.push(
        ...(page.user.repositories?.nodes ?? []).filter(
          (repo) => repo?.visibility === "PUBLIC"
        )
      );
      const info = page.user.repositories?.pageInfo;
      if (!info?.hasNextPage || !info.endCursor) break;
      after = info.endCursor;
    }
  } catch (err) {
    // Re-throw auth and rate-limit errors so callers can surface 401/429 responses
    if (err instanceof GitHubRateLimitError || err instanceof GitHubAuthError) {
      throw err;
    }
    throw new Error(
      `Failed to fetch GitHub contribution data for "${username}": ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }

  // Guard against a missing / null user (e.g. typo in login)
  if (!data?.user) {
    throw new Error(`GitHub user "${username}" not found.`);
  }

  const { user } = data;

  // Map repositories — tolerate missing nodes gracefully
  const repositories: RepositoryData[] = repositoryNodes.map((repo) =>
    mapRepository(repo, user.login)
  );

  // Map contribution stats
  const contributionStats: ContributionStats = user.contributionsCollection
    ? mapContributionStats(user.contributionsCollection)
    : {
        totalCommitContributions: 0,
        totalPullRequestContributions: 0,
        totalIssueContributions: 0,
        totalPullRequestReviewContributions: 0,
        totalContributions: 0,
      };

  return {
    user: {
      login: user.login,
      avatarUrl: user.avatarUrl,
      bio: user.bio,
    },
    repositories,
    contributionStats,
    fetchedAt: new Date().toISOString(),
  };
}
