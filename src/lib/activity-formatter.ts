/**
 * Activity formatter utilities extracted from the metrics/activity route.
 *
 * Keeping these in a standalone module allows unit tests to import the
 * pure formatting logic without pulling in Next.js route machinery (which
 * only permits the HTTP-verb exports GET/POST/etc. from route files).
 */

export type ActivityType =
  | "push"
  | "pull_request"
  | "issue"
  | "release"
  | "discussion"
  | "star"
  | "review"
  | "create"
  | "other";

export interface ActivityItem {
  id: string;
  type: ActivityType;
  createdAt: string;
  title: string;
  subtitle: string;
  repo: string;
  url: string;
}

export interface RawEvent {
  id: string;
  type: string;
  created_at: string;
  repo?: { name?: string };
  payload?: {
    ref_type?: string;
    ref?: string;
    head?: string;
    action?: string;
    commits?: Array<{ sha?: string }>;
    pull_request?: {
      html_url?: string;
      number?: number;
      title?: string;
      merged?: boolean;
    };
    issue?: {
      html_url?: string;
      number?: number;
      title?: string;
    };
    release?: {
      html_url?: string;
      tag_name?: string;
      name?: string;
    };
    discussion?: {
      html_url?: string;
      number?: number;
      title?: string;
    };
  };
}

export const SUPPORTED_EVENT_TYPES = new Set([
  "PushEvent",
  "PullRequestEvent",
  "IssuesEvent",
  "ReleaseEvent",
  "DiscussionEvent",
  "DiscussionCommentEvent",
  "WatchEvent",
  "PullRequestReviewEvent",
  "CreateEvent",
]);

function getRepoUrl(repoName: string): string {
  return `https://github.com/${repoName}`;
}

/** The item's own page: GitHub's link, else one built from its number. */
function itemUrl(
  repoName: string,
  path: "pull" | "issues" | "discussions",
  item?: { html_url?: string; number?: number }
): string {
  if (item?.html_url) return item.html_url;
  return item?.number
    ? `${getRepoUrl(repoName)}/${path}/${item.number}`
    : getRepoUrl(repoName);
}

function capitalize(value: string): string {
  return value.length > 0 ? value[0].toUpperCase() + value.slice(1) : "Updated";
}

export function formatActivity(event: RawEvent): ActivityItem | null {
  const repoName = event.repo?.name;

  if (!repoName || !SUPPORTED_EVENT_TYPES.has(event.type)) {
    return null;
  }

  if (event.type === "PushEvent") {
    const commitCount = event.payload?.commits?.length;
    const rawRef = event.payload?.ref ?? "";
    const tagPrefix = "refs/tags/";
    const tag = rawRef.startsWith(tagPrefix)
      ? rawRef.slice(tagPrefix.length)
      : "";
    const branch = rawRef.replace(/^refs\/heads\//, "") || "default branch";
    const action =
      commitCount === undefined
        ? "Pushed"
        : `Pushed ${commitCount} commit${commitCount === 1 ? "" : "s"}`;

    return {
      id: event.id,
      type: "push",
      createdAt: event.created_at,
      title: tag ? `Pushed tag ${tag}` : `${action} to ${branch}`,
      subtitle: repoName,
      repo: repoName,
      url: event.payload?.head
        ? `https://github.com/${repoName}/commit/${event.payload.head}`
        : getRepoUrl(repoName),
    };
  }

  if (event.type === "PullRequestEvent") {
    const action = event.payload?.action ?? "updated";
    const pr = event.payload?.pull_request;
    const number = pr?.number ? `#${pr.number}` : "PR";
    const wasMerged = action === "closed" && pr?.merged === true;
    const actionText = wasMerged ? "Merged" : capitalize(action);

    return {
      id: event.id,
      type: "pull_request",
      createdAt: event.created_at,
      title: `${actionText} pull request ${number}`,
      subtitle: pr?.title ?? repoName,
      repo: repoName,
      url: itemUrl(repoName, "pull", pr),
    };
  }

  if (event.type === "IssuesEvent") {
    const action = event.payload?.action ?? "updated";
    const issue = event.payload?.issue;
    const number = issue?.number ? `#${issue.number}` : "Issue";
    const actionText = capitalize(action);

    return {
      id: event.id,
      type: "issue",
      createdAt: event.created_at,
      title: `${actionText} issue ${number}`,
      subtitle: issue?.title ?? repoName,
      repo: repoName,
      url: itemUrl(repoName, "issues", issue),
    };
  }

  if (event.type === "ReleaseEvent") {
    const action = event.payload?.action ?? "published";
    const release = event.payload?.release;
    const tag = release?.tag_name ?? "release";
    const actionText = capitalize(action);

    return {
      id: event.id,
      type: "release",
      createdAt: event.created_at,
      title: `${actionText} ${tag}`,
      subtitle: release?.name ?? repoName,
      repo: repoName,
      url: release?.html_url ?? getRepoUrl(repoName),
    };
  }
  if (event.type === "DiscussionEvent") {
    const action = event.payload?.action ?? "opened";
    const discussion = event.payload?.discussion;
    const number = discussion?.number ? `#${discussion.number}` : "Discussion";
    const actionText = capitalize(action);

    return {
      id: event.id,
      type: "discussion",
      createdAt: event.created_at,
      title: `${actionText} discussion ${number}`,
      subtitle: discussion?.title ?? repoName,
      repo: repoName,
      url: itemUrl(repoName, "discussions", discussion),
    };
  }

  if (event.type === "DiscussionCommentEvent") {
    const discussion = event.payload?.discussion;
    const number = discussion?.number ? `#${discussion.number}` : "Discussion";

    return {
      id: event.id,
      type: "discussion",
      createdAt: event.created_at,
      title: `Commented on discussion ${number}`,
      subtitle: discussion?.title ?? repoName,
      repo: repoName,
      url: itemUrl(repoName, "discussions", discussion),
    };
  }

  if (event.type === "WatchEvent") {
    return {
      id: event.id,
      type: "star",
      createdAt: event.created_at,
      title: `Starred ${repoName}`,
      subtitle: repoName,
      repo: repoName,
      url: getRepoUrl(repoName),
    };
  }

  if (event.type === "PullRequestReviewEvent") {
    const pr = event.payload?.pull_request;
    const number = pr?.number ? `#${pr.number}` : "a PR";
    return {
      id: event.id,
      type: "review",
      createdAt: event.created_at,
      title: `Reviewed PR ${number}`,
      subtitle: pr?.title ?? repoName,
      repo: repoName,
      url: itemUrl(repoName, "pull", pr),
    };
  }

  if (event.type === "CreateEvent") {
    const refType = event.payload?.ref_type ?? "branch";
    const ref = event.payload?.ref ? ` "${event.payload.ref}"` : "";
    return {
      id: event.id,
      type: "create",
      createdAt: event.created_at,
      title: `Created ${refType}${ref}`,
      subtitle: repoName,
      repo: repoName,
      url: getRepoUrl(repoName),
    };
  }

  return null;
}

// ─── GraphQL discussion types ─────────────────────────────────────────────────

/**
 * A single node from the `viewer.repositoryDiscussionComments` GraphQL query.
 * Represents a discussion comment authored by the authenticated user.
 */
export interface GraphQLDiscussionCommentNode {
  createdAt: string;
  url: string;
  discussion: {
    title: string;
    number: number;
    url: string;
    repository: {
      nameWithOwner: string;
    };
  };
}

/**
 * Normalize a GitHub GraphQL discussion comment node into the shared
 * ActivityItem format consumed by the RecentActivity widget.
 *
 * The item URL points to the discussion (not the individual comment) so
 * users land on the full context rather than a deep anchor.
 */
export function formatGraphQLDiscussionComment(
  node: GraphQLDiscussionCommentNode
): ActivityItem {
  return {
    id: `gql-disc-${node.url}`,
    type: "discussion",
    createdAt: node.createdAt,
    title: `Commented on discussion #${node.discussion.number}`,
    subtitle: node.discussion.title,
    repo: node.discussion.repository.nameWithOwner,
    url: node.discussion.url,
  };
}

/**
 * Merge REST events and GraphQL discussion comments, newest first.
 */
export function mergeActivityItems(
  restItems: ActivityItem[],
  discussionItems: ActivityItem[]
): ActivityItem[] {
  const remainingEvents = [
    ...new Map(restItems.map((item) => [item.id, item])).values(),
  ];
  const comments = new Map(discussionItems.map((item) => [item.id, item]));

  // The feeds use different IDs for the same comment. Pair each GraphQL
  // comment with at most one REST event so same-second siblings survive.
  for (const comment of comments.values()) {
    const match = remainingEvents.findIndex(
      (event) =>
        event.type === "discussion" &&
        event.repo === comment.repo &&
        event.createdAt === comment.createdAt &&
        event.title === comment.title
    );
    if (match !== -1) remainingEvents.splice(match, 1);
  }

  return [...remainingEvents, ...comments.values()].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}
