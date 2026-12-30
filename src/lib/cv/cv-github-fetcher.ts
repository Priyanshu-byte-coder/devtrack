/**
 * cv-github-fetcher.ts
 *
 * Fetches comprehensive GitHub contribution data with bounded GraphQL queries.
 * This module is the data-acquisition layer for the AI-Powered CV Generator.
 *
 * @module cv-github-fetcher
 */

import {
  GitHubApiError,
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
  number: number;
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

interface GQLRepositoryInfo {
  name: string;
  nameWithOwner: string;
  description: string | null;
  url: string;
  stargazerCount: number;
  forkCount: number;
  isFork: boolean;
  visibility: "PUBLIC" | "PRIVATE" | "INTERNAL";
}

interface GQLRepositoryNode extends GQLRepositoryInfo {
  /** The repository this one was forked from. */
  parent: { nameWithOwner: string } | null;
  pushedAt: string | null;
  languages: { totalSize: number; edges: GQLLanguageEdge[] };
  repositoryTopics: { nodes: GQLTopicNode[] };
  pullRequests: {
    pageInfo: { hasNextPage: boolean };
    nodes: GQLPullRequestNode[];
    /** All the user's merges, when there is more than one page (see below). */
    authoredCount?: number;
  };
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
    // Only requested with the first page (see `withStats`).
    contributionsCollection?: GQLContributionsCollection;
  };
}

/* ------------------------------------------------------------------ */
/*  Query builder                                                      */
/* ------------------------------------------------------------------ */

/** Repositories fetched in total, and per request. */
const REPO_LIMIT = 50;
const REPO_PAGE_SIZE = 10;
const PR_LIMIT = 20;
/**
 * Merged pull requests read from other people's projects. The second number
 * is asked for when GitHub runs out of time on the first.
 */
const OUTSIDE_PR_LIMITS = [100, 50];

/**
 * Time the repository scan may take. The analysis is one request, and
 * Netlify cuts responses off at about 26 seconds, so a scan that walks all 50
 * repositories of a busy account (forks of huge projects take GitHub several
 * seconds each) used to end in an error page instead of a result. Repositories
 * come newest-pushed first, so stopping early keeps the most relevant ones.
 */
const FETCH_BUDGET_MS = 20_000;
/** GitHub gives a GraphQL query about 10 seconds before answering 502. */
const PAGE_TIMEOUT_MS = 11_000;
/** Don't start a page with less time than this left. */
const MIN_PAGE_MS = 3_000;

const PR_FIELDS = `
  number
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
`;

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
 * login. Truncated mixed-author windows get an author-scoped search below.
 */
const CONTRIBUTION_QUERY = `
query CvContributions($login: String!, $authorId: ID!, $first: Int!, $after: String, $withStats: Boolean!) {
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
        parent { nameWithOwner }
        pushedAt
        visibility
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          totalSize
          edges { size node { name } }
        }
        repositoryTopics(first: 10) {
          nodes { topic { name } }
        }
        pullRequests(
          first: ${PR_LIMIT}
          states: MERGED
          orderBy: { field: UPDATED_AT, direction: DESC }
        ) {
          pageInfo { hasNextPage }
          nodes { ${PR_FIELDS} }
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
    contributionsCollection @include(if: $withStats) {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      totalPullRequestReviewContributions
      contributionCalendar { totalContributions }
    }
  }
}`;

/**
 * The user's merged pull requests in projects they don't own. Most open
 * source work goes fork, pull request, merge, and those projects have none of
 * the affiliations asked for above. Their languages and topics are left out:
 * they describe the project, not what the user wrote in it.
 */
const OUTSIDE_PRS_QUERY = `
query CvOutsidePRs($search: String!, $first: Int!) {
  search(query: $search, type: ISSUE, first: $first) {
    nodes { ... on PullRequest {
      ${PR_FIELDS}
      repository {
        name
        nameWithOwner
        description
        url
        stargazerCount
        forkCount
        isFork
        visibility
      }
    } }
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

/** Just the cursor past one repository, to step over one GitHub cannot load. */
const REPO_CURSOR_QUERY = `
query CvRepoCursor($login: String!, $after: String) {
  user(login: $login) {
    repositories(
      first: 1
      after: $after
      privacy: PUBLIC
      orderBy: { field: PUSHED_AT, direction: DESC }
      ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]
    ) {
      pageInfo { hasNextPage endCursor }
    }
  }
}`;

interface GQLRepoCursorResponse {
  user: {
    repositories: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
    };
  } | null;
}

/** GitHub ran out of time on the query (502/503/504), or we stopped waiting. */
function isSlowQuery(err: unknown): boolean {
  if (err instanceof GitHubApiError)
    return err.status === 502 || err.status === 503 || err.status === 504;
  return (
    err instanceof Error &&
    (err.name === "TimeoutError" || err.name === "AbortError")
  );
}

/** Stops waiting once GitHub, or the whole scan, has run out of time. */
function timeoutBy(deadline: number): AbortSignal {
  return AbortSignal.timeout(
    Math.max(MIN_PAGE_MS, Math.min(PAGE_TIMEOUT_MS, deadline - Date.now()))
  );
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
  return (
    pr.state === "MERGED" &&
    pr.author?.login.toLowerCase() === login.toLowerCase()
  );
}

type SearchPR = GQLPullRequestNode & {
  repository: Pick<GQLRepositoryNode, "nameWithOwner" | "visibility">;
};

type PRSearchResults = Record<
  string,
  { issueCount: number; nodes?: (SearchPR | null)[] }
>;

/**
 * A repository's newest merges can all belong to teammates. For truncated
 * windows only, ask for the applicant's first 20 merges per repository. One
 * aliased query per repository page avoids both N+1 requests and an unbounded
 * walk through unrelated history. These are samples, so the total is asked for
 * as well, and on its own when the sample is already full.
 */
async function backfillAuthoredPRs(
  repositories: GQLRepositoryNode[],
  login: string,
  token: string
): Promise<void> {
  const authored = (repo: GQLRepositoryNode) =>
    repo.pullRequests.nodes.filter((pr) => isAuthoredBy(pr, login));
  const busy = repositories.filter(
    (repo) => repo.pullRequests.pageInfo?.hasNextPage
  );
  if (!busy.length) return;

  const variables: Record<string, string> = {};
  const fields = busy.map((repo, i) => {
    variables[`q${i}`] =
      `is:pr is:merged is:public author:${login} repo:${repo.nameWithOwner} sort:updated-desc`;
    const nodes = `nodes { ... on PullRequest {
        ${PR_FIELDS}
        repository { nameWithOwner visibility }
      } }`;
    return `r${i}: search(query: $q${i}, type: ISSUE, first: ${PR_LIMIT}) {
      issueCount
      ${authored(repo).length < PR_LIMIT ? nodes : ""}
    }`;
  });
  const params = busy.map((_, i) => `$q${i}: String!`).join(", ");
  const result = await githubGraphQL<PRSearchResults>(
    `query CvAuthoredPRs(${params}) { ${fields.join("\n")} }`,
    token,
    variables
  );

  busy.forEach((repo, i) => {
    // The search index can lag. Keep the fresher direct results first;
    // PR numbers are unique within this repository, not across repositories.
    const byNumber = new Map(authored(repo).map((pr) => [pr.number, pr]));
    const { issueCount, nodes = [] } = result[`r${i}`];
    for (const pr of nodes) {
      if (
        pr?.repository?.visibility === "PUBLIC" &&
        pr.repository.nameWithOwner === repo.nameWithOwner &&
        isAuthoredBy(pr, login) &&
        !byNumber.has(pr.number)
      ) {
        byNumber.set(pr.number, pr);
      }
    }
    repo.pullRequests.authoredCount = Math.max(issueCount, byNumber.size);
    repo.pullRequests.nodes = [...byNumber.values()].slice(0, PR_LIMIT);
  });
}

type OutsidePR = GQLPullRequestNode & { repository: GQLRepositoryInfo };

/**
 * Runs OUTSIDE_PRS_QUERY. It only adds to the scan, so a search that fails
 * finds nothing, except when the token or its rate limit is the problem.
 */
async function fetchOutsidePRs(
  login: string,
  token: string,
  deadline: number
): Promise<OutsidePR[]> {
  for (const first of OUTSIDE_PR_LIMITS) {
    try {
      const { search } = await githubGraphQL<{
        search: { nodes: (OutsidePR | null)[] };
      }>(
        OUTSIDE_PRS_QUERY,
        token,
        {
          search: `is:pr is:merged is:public author:${login} -user:${login} sort:updated-desc`,
          first,
        },
        { retries: 0, signal: timeoutBy(deadline) }
      );
      return search.nodes.filter(
        (pr): pr is OutsidePR => pr?.repository?.visibility === "PUBLIC"
      );
    } catch (err) {
      if (err instanceof GitHubAuthError || err instanceof GitHubRateLimitError)
        throw err;
      if (!isSlowQuery(err)) break;
    }
  }
  return [];
}

/**
 * Adds the projects behind `outsidePRs` to the scanned repositories. The
 * result stays newest first, by the user's last merge in those projects: the
 * results page and the prompts for custom roles use only the first few.
 */
function addOutsideRepositories(
  scanned: GQLRepositoryNode[],
  outsidePRs: OutsidePR[]
): GQLRepositoryNode[] {
  const scannedNames = new Set(scanned.map((repo) => repo.nameWithOwner));
  const outside = new Map<string, GQLRepositoryNode>();
  const newestFirst = [...outsidePRs].sort((a, b) =>
    (b.mergedAt ?? "").localeCompare(a.mergedAt ?? "")
  );
  for (const { repository, ...pr } of newestFirst) {
    const name = repository.nameWithOwner;
    if (scannedNames.has(name)) continue;
    const added = outside.get(name);
    if (added) {
      added.pullRequests.nodes.push(pr);
      continue;
    }
    outside.set(name, {
      ...repository,
      parent: null,
      pushedAt: pr.mergedAt,
      languages: { totalSize: 0, edges: [] },
      repositoryTopics: { nodes: [] },
      pullRequests: { pageInfo: { hasNextPage: false }, nodes: [pr] },
      defaultBranchRef: null,
    });
  }

  // The user's fork of such a project usually holds the same work again.
  // Keep it only if it has more of their commits than the project merged.
  const repeatsOriginal = (repo: GQLRepositoryNode) => {
    const original = outside.get(repo.parent?.nameWithOwner ?? "");
    const commits = repo.defaultBranchRef?.target?.history?.totalCount ?? 0;
    return !!original && commits <= original.pullRequests.nodes.length;
  };
  return [
    ...scanned.filter((repo) => !repeatsOriginal(repo)),
    ...outside.values(),
  ].sort((a, b) => (b.pushedAt ?? "").localeCompare(a.pushedAt ?? ""));
}

/** Maps a raw GraphQL repository node to the application type, keeping only
 *  pull requests the user opened. */
function mapRepository(repo: GQLRepositoryNode, login: string): RepositoryData {
  const commits: CommitData[] =
    repo.defaultBranchRef?.target?.history?.nodes?.map(mapCommit) ?? [];

  const pullRequests = repo.pullRequests.nodes
    .filter((pr) => isAuthoredBy(pr, login))
    .map(mapPullRequest);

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
    pullRequests,
    mergedPRCount: repo.pullRequests.authoredCount ?? pullRequests.length,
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
 * recent commit history, and global contribution statistics. A search running
 * alongside adds merged pull requests from other people's public projects.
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
  let repositoryNodes: GQLRepositoryNode[] = [];
  try {
    const idResult = await githubGraphQL<GQLUserIdResponse>(
      USER_ID_QUERY,
      token,
      { login: username }
    );
    const authorId = idResult?.user?.id;
    let after: string | null = null;
    const deadline = Date.now() + FETCH_BUDGET_MS;
    let pageSize = REPO_PAGE_SIZE;
    const outsidePRs = fetchOutsidePRs(username, token, deadline);
    // A failed page ends the scan before this is awaited below.
    outsidePRs.catch(() => {});
    // No ID means no such user; the not-found check below reports it.
    while (authorId && repositoryNodes.length < REPO_LIMIT) {
      const remaining = deadline - Date.now();
      // Out of time: keep what we have. With nothing yet, still try once so
      // the user gets an answer or a real error.
      if (remaining < MIN_PAGE_MS && data) break;
      let page: GQLUserResponse;
      try {
        page = await githubGraphQL<GQLUserResponse>(
          CONTRIBUTION_QUERY,
          token,
          {
            login: username,
            authorId,
            first: Math.min(pageSize, REPO_LIMIT - repositoryNodes.length),
            after,
            withStats: !data,
          },
          {
            // Re-sending a query GitHub just timed out on fails the same
            // way; a smaller page is the retry.
            retries: 0,
            signal: timeoutBy(deadline),
          }
        );
      } catch (err) {
        if (!isSlowQuery(err)) throw err;
        if (deadline - Date.now() < MIN_PAGE_MS) {
          if (data) break;
          throw err;
        }
        if (pageSize > 1) {
          pageSize = Math.ceil(pageSize / 2);
          continue;
        }
        // One repository is too slow on its own (usually a fork of a huge
        // project, whose history GitHub filters by author): step past it.
        const skip = await githubGraphQL<GQLRepoCursorResponse>(
          REPO_CURSOR_QUERY,
          token,
          { login: username, after }
        );
        const info = skip?.user?.repositories.pageInfo;
        if (!info?.hasNextPage || !info.endCursor) break;
        after = info.endCursor;
        continue;
      }
      data ??= page;
      if (!page?.user) break;
      // The query already asks for public repositories only; check each node
      // as well, so an internal or private repository never reaches the model
      // even if GitHub returns one.
      const publicRepos = (page.user.repositories?.nodes ?? []).filter(
        (repo) => repo?.visibility === "PUBLIC"
      );
      try {
        await backfillAuthoredPRs(publicRepos, page.user.login, token);
      } catch (err) {
        if (
          err instanceof GitHubAuthError ||
          err instanceof GitHubRateLimitError
        ) {
          throw err;
        }
        // Search only supplements the repository page. Keep the direct
        // results when it fails and continue fetching later pages.
      }
      repositoryNodes.push(...publicRepos);
      const info = page.user.repositories?.pageInfo;
      if (!info?.hasNextPage || !info.endCursor) break;
      after = info.endCursor;
      // Grow back after a slow stretch; later repositories are usually lighter.
      pageSize = Math.min(REPO_PAGE_SIZE, pageSize * 2);
    }
    repositoryNodes = addOutsideRepositories(repositoryNodes, await outsidePRs);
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

  // Membership is not authorship. Apply this after PR recovery and the
  // 50-repository scan cap, before metadata can influence skills or projects.
  const repositories = repositoryNodes
    .map((repo) => mapRepository(repo, user.login))
    .filter(
      (repo) =>
        repo.pullRequests.length > 0 ||
        repo.commits.length > 0 ||
        (repo.commitCount ?? 0) > 0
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
