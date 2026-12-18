import "server-only";
import { githubRequest } from "@/lib/github-request";
import { GitHubAuthError } from "@/lib/github-fetch";
import { throwIfGitHubRateLimited } from "@/lib/github-rate-limit";
import {
  isBotLogin,
  type ImpactActivityEvent,
  type ImpactCollaboratorMeta,
  type ImpactMapDataset,
  type ImpactRepoMeta,
} from "@/lib/impact-map";

const GITHUB_GRAPHQL = "https://api.github.com/graphql";
const LOOKBACK_DAYS = 365;

export const IMPACT_MAP_QUERY = `
query ImpactMap($login: String!, $from: DateTime!) {
  user(login: $login) {
    login
    name
    avatarUrl
    url
    contributionsCollection(from: $from) {
      pullRequestContributions(first: 50, orderBy: { direction: DESC }) {
        nodes {
          occurredAt
          pullRequest {
            number
            title
            url
            state
            createdAt
            mergedAt
            repository {
              nameWithOwner
              url
              stargazerCount
              isPrivate
              owner { login }
              primaryLanguage { name color }
            }
            reviews(first: 10) {
              nodes {
                submittedAt
                author {
                  login
                  avatarUrl
                  url
                }
              }
            }
          }
        }
      }
      pullRequestReviewContributions(first: 50, orderBy: { direction: DESC }) {
        nodes {
          occurredAt
          pullRequestReview {
            state
            submittedAt
          }
          repository {
            nameWithOwner
            url
            stargazerCount
            isPrivate
            owner { login }
            primaryLanguage { name color }
          }
          pullRequest {
            number
            title
            url
            author {
              login
              avatarUrl
              url
            }
          }
        }
      }
      issueContributions(first: 50, orderBy: { direction: DESC }) {
        nodes {
          occurredAt
          issue {
            number
            title
            url
            state
            createdAt
            repository {
              nameWithOwner
              url
              stargazerCount
              isPrivate
              owner { login }
              primaryLanguage { name color }
            }
            author {
              login
              avatarUrl
              url
            }
            participants(first: 8) {
              nodes {
                login
                avatarUrl
                url
              }
            }
          }
        }
      }
      commitContributionsByRepository(maxRepositories: 25) {
        contributions {
          totalCount
        }
        repository {
          nameWithOwner
          url
          stargazerCount
          isPrivate
          owner { login }
          primaryLanguage { name color }
          defaultBranchRef {
            target {
              ... on Commit {
                history(first: 12) {
                  nodes {
                    committedDate
                    author {
                      user {
                        login
                        avatarUrl
                        url
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}`;

interface GraphQLActor {
  login?: string | null;
  avatarUrl?: string | null;
  url?: string | null;
}

interface GraphQLRepo {
  nameWithOwner?: string | null;
  url?: string | null;
  stargazerCount?: number | null;
  isPrivate?: boolean | null;
  owner?: { login?: string | null } | null;
  primaryLanguage?: { name?: string | null; color?: string | null } | null;
  defaultBranchRef?: {
    target?: {
      history?: {
        nodes?: Array<{
          committedDate?: string | null;
          author?: { user?: GraphQLActor | null } | null;
        } | null> | null;
      } | null;
    } | null;
  } | null;
}

export interface ImpactGraphQLPayload {
  data?: {
    user?: {
      login?: string | null;
      name?: string | null;
      avatarUrl?: string | null;
      url?: string | null;
      contributionsCollection?: {
        pullRequestContributions?: {
          nodes?: Array<{
            occurredAt?: string | null;
            pullRequest?: {
              number?: number | null;
              title?: string | null;
              url?: string | null;
              state?: string | null;
              createdAt?: string | null;
              mergedAt?: string | null;
              repository?: GraphQLRepo | null;
              reviews?: {
                nodes?: Array<{
                  submittedAt?: string | null;
                  author?: GraphQLActor | null;
                } | null> | null;
              } | null;
            } | null;
          } | null> | null;
        } | null;
        pullRequestReviewContributions?: {
          nodes?: Array<{
            occurredAt?: string | null;
            pullRequestReview?: {
              state?: string | null;
              submittedAt?: string | null;
            } | null;
            repository?: GraphQLRepo | null;
            pullRequest?: {
              number?: number | null;
              title?: string | null;
              url?: string | null;
              author?: GraphQLActor | null;
            } | null;
          } | null> | null;
        } | null;
        issueContributions?: {
          nodes?: Array<{
            occurredAt?: string | null;
            issue?: {
              number?: number | null;
              title?: string | null;
              url?: string | null;
              state?: string | null;
              createdAt?: string | null;
              repository?: GraphQLRepo | null;
              author?: GraphQLActor | null;
              participants?: {
                nodes?: Array<GraphQLActor | null> | null;
              } | null;
            } | null;
          } | null> | null;
        } | null;
        commitContributionsByRepository?: Array<{
          contributions?: { totalCount?: number | null } | null;
          repository?: GraphQLRepo | null;
        } | null> | null;
      } | null;
    } | null;
  } | null;
  errors?: Array<{ message?: string }>;
}

export interface ImpactScope {
  orgName?: string | null;
  excludedOrgs?: string[];
}

function repoInScope(repoName: string, scope: ImpactScope): boolean {
  const owner = repoName.split("/")[0]?.toLowerCase() ?? "";
  if (!owner) return false;
  if (scope.orgName) {
    return owner === scope.orgName.toLowerCase();
  }
  if (scope.excludedOrgs && scope.excludedOrgs.length > 0) {
    const excluded = new Set(scope.excludedOrgs.map((o) => o.toLowerCase()));
    return !excluded.has(owner);
  }
  return true;
}

function registerRepo(
  repositories: Record<string, ImpactRepoMeta>,
  repo: GraphQLRepo | null | undefined
): string | null {
  const nameWithOwner = repo?.nameWithOwner;
  if (!nameWithOwner) return null;
  if (!repositories[nameWithOwner]) {
    repositories[nameWithOwner] = {
      nameWithOwner,
      url: repo.url ?? `https://github.com/${nameWithOwner}`,
      stars: typeof repo.stargazerCount === "number" ? repo.stargazerCount : 0,
      primaryLanguage: repo.primaryLanguage?.name
        ? {
            name: repo.primaryLanguage.name,
            color: repo.primaryLanguage.color ?? null,
          }
        : null,
      isPrivate: Boolean(repo.isPrivate),
      ownerLogin:
        repo.owner?.login ?? nameWithOwner.split("/")[0] ?? nameWithOwner,
    };
  }
  return nameWithOwner;
}

function registerCollaborator(
  collaborators: Record<string, ImpactCollaboratorMeta>,
  actor: GraphQLActor | null | undefined,
  devLoginLower: string
): string | null {
  const login = actor?.login;
  if (!login) return null;
  if (login.toLowerCase() === devLoginLower) return null;
  if (isBotLogin(login)) return null;

  if (!collaborators[login]) {
    collaborators[login] = {
      login,
      avatarUrl:
        actor.avatarUrl ??
        `https://avatars.githubusercontent.com/${encodeURIComponent(login)}`,
      url: actor.url ?? `https://github.com/${encodeURIComponent(login)}`,
    };
  }
  return login;
}

/**
 * Pure parser for GitHub GraphQL ImpactMap response.
 * Handles incomplete, null, or partially errored responses gracefully.
 */
export function parseImpactGraphQLResponse(
  payload: ImpactGraphQLPayload,
  fallbackLogin: string,
  scope: ImpactScope = {},
  now: Date = new Date()
): ImpactMapDataset {
  const user = payload.data?.user;
  const login = user?.login || fallbackLogin;
  const loginLower = login.toLowerCase();

  const repositories: Record<string, ImpactRepoMeta> = {};
  const collaborators: Record<string, ImpactCollaboratorMeta> = {};
  const events: ImpactActivityEvent[] = [];
  const partial = Boolean(payload.errors && payload.errors.length > 0) || !user;

  const cc = user?.contributionsCollection;

  // 1. Pull Requests & Reviewers
  for (const item of cc?.pullRequestContributions?.nodes ?? []) {
    const pr = item?.pullRequest;
    if (!pr?.url || !pr.repository?.nameWithOwner) continue;
    if (!repoInScope(pr.repository.nameWithOwner, scope)) continue;

    const repoName = registerRepo(repositories, pr.repository);
    if (!repoName) continue;

    const type = pr.state === "MERGED" || pr.mergedAt ? "merged_pr" : "pr";
    const occurredAt =
      pr.mergedAt ?? item?.occurredAt ?? pr.createdAt ?? now.toISOString();
    const title = pr.title || `PR #${pr.number ?? ""}`.trim();

    const reviewers = new Set<string>();
    for (const rev of pr.reviews?.nodes ?? []) {
      const collabLogin = registerCollaborator(
        collaborators,
        rev?.author,
        loginLower
      );
      if (collabLogin) reviewers.add(collabLogin);
    }

    if (reviewers.size === 0) {
      events.push({
        id: `pr:${repoName}:${pr.number ?? pr.url}:self`,
        type,
        occurredAt,
        repo: repoName,
        collaborator: null,
        title,
        url: pr.url,
      });
    } else {
      for (const collab of reviewers) {
        events.push({
          id: `pr:${repoName}:${pr.number ?? pr.url}:${collab}`,
          type,
          occurredAt,
          repo: repoName,
          collaborator: collab,
          title,
          url: pr.url,
        });
      }
    }
  }

  // 2. Code Reviews given by the developer
  for (const item of cc?.pullRequestReviewContributions?.nodes ?? []) {
    if (!item?.repository?.nameWithOwner) continue;
    if (!repoInScope(item.repository.nameWithOwner, scope)) continue;

    const repoName = registerRepo(repositories, item.repository);
    if (!repoName) continue;

    const prUrl = item.pullRequest?.url ?? repositories[repoName].url;
    const prTitle =
      item.pullRequest?.title ??
      `Review in ${repoName}${item.pullRequest?.number ? ` #${item.pullRequest.number}` : ""}`;
    const occurredAt =
      item.pullRequestReview?.submittedAt ??
      item.occurredAt ??
      now.toISOString();

    const collab = registerCollaborator(
      collaborators,
      item.pullRequest?.author,
      loginLower
    );

    events.push({
      id: `review:${repoName}:${item.pullRequest?.number ?? prUrl}:${occurredAt}:${collab ?? "self"}`,
      type: "review",
      occurredAt,
      repo: repoName,
      collaborator: collab,
      title: prTitle,
      url: prUrl,
    });
  }

  // 3. Issues & Participants
  for (const item of cc?.issueContributions?.nodes ?? []) {
    const issue = item?.issue;
    if (!issue?.url || !issue.repository?.nameWithOwner) continue;
    if (!repoInScope(issue.repository.nameWithOwner, scope)) continue;

    const repoName = registerRepo(repositories, issue.repository);
    if (!repoName) continue;

    const occurredAt = item?.occurredAt ?? issue.createdAt ?? now.toISOString();
    const title = issue.title || `Issue #${issue.number ?? ""}`.trim();

    const participants = new Set<string>();
    const authorCollab = registerCollaborator(
      collaborators,
      issue.author,
      loginLower
    );
    if (authorCollab) participants.add(authorCollab);

    for (const p of issue.participants?.nodes ?? []) {
      const pCollab = registerCollaborator(collaborators, p, loginLower);
      if (pCollab) participants.add(pCollab);
    }

    if (participants.size === 0) {
      events.push({
        id: `issue:${repoName}:${issue.number ?? issue.url}:self`,
        type: "issue",
        occurredAt,
        repo: repoName,
        collaborator: null,
        title,
        url: issue.url,
      });
    } else {
      for (const collab of participants) {
        events.push({
          id: `issue:${repoName}:${issue.number ?? issue.url}:${collab}`,
          type: "issue",
          occurredAt,
          repo: repoName,
          collaborator: collab,
          title,
          url: issue.url,
        });
      }
    }
  }

  // 4. Commit Contributions by Repository + shared commit collaborators
  for (const item of cc?.commitContributionsByRepository ?? []) {
    const repo = item?.repository;
    const totalCount = item?.contributions?.totalCount ?? 0;
    if (!repo?.nameWithOwner || totalCount <= 0) continue;
    if (!repoInScope(repo.nameWithOwner, scope)) continue;

    const repoName = registerRepo(repositories, repo);
    if (!repoName) continue;

    const repoUrl = repositories[repoName].url;
    const historyNodes = repo.defaultBranchRef?.target?.history?.nodes ?? [];
    const latestCommitDate =
      historyNodes.find((n) => n?.committedDate)?.committedDate ??
      now.toISOString();

    events.push({
      id: `commit:${repoName}:self`,
      type: "commit",
      occurredAt: latestCommitDate,
      repo: repoName,
      collaborator: null,
      title: `${totalCount} commits to ${repoName}`,
      url: repoUrl,
      count: totalCount,
    });

    const commitCollabs = new Set<string>();
    for (const h of historyNodes) {
      const collab = registerCollaborator(
        collaborators,
        h?.author?.user,
        loginLower
      );
      if (collab) commitCollabs.add(collab);
    }

    for (const collab of commitCollabs) {
      events.push({
        id: `commit:${repoName}:shared:${collab}`,
        type: "commit",
        occurredAt: latestCommitDate,
        repo: repoName,
        collaborator: collab,
        title: `Shared repository commits in ${repoName}`,
        url: repoUrl,
        count: totalCount,
      });
    }
  }

  events.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  return {
    developer: {
      login,
      name: user?.name ?? null,
      avatarUrl:
        user?.avatarUrl ??
        `https://avatars.githubusercontent.com/${encodeURIComponent(login)}`,
      url: user?.url ?? `https://github.com/${encodeURIComponent(login)}`,
    },
    repositories,
    collaborators,
    events,
    fetchedAt: now.toISOString(),
    partial,
    note: partial
      ? "Some GitHub contribution details were unavailable or truncated."
      : undefined,
  };
}

export async function fetchImpactMapForAccount(
  token: string,
  login: string,
  scope: ImpactScope = {}
): Promise<ImpactMapDataset> {
  const from = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString();

  const res = await githubRequest(GITHUB_GRAPHQL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: IMPACT_MAP_QUERY,
      variables: { login, from },
    }),
  });

  if (!res.ok) {
    if (res.status === 401) throw new GitHubAuthError();
    throwIfGitHubRateLimited(res);
    throw new Error(`GitHub GraphQL failed: ${res.status}`);
  }

  const json = (await res.json()) as ImpactGraphQLPayload;
  if (!json.data && json.errors?.length) {
    throw new Error(
      json.errors[0]?.message || "GitHub returned no impact data"
    );
  }

  return parseImpactGraphQLResponse(json, login, scope);
}
