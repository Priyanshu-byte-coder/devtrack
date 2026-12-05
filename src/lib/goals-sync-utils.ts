// Valid GitHub repository identifier: owner/repo
//
// owner: 1–39 chars, alphanumeric + hyphens, cannot start or end with a hyphen
// repo:  1–100 chars, alphanumeric + dots + hyphens + underscores
// exactly one slash between them — no extra path segments or operators
const REPO_IDENTIFIER_RE =
  /^([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?)\/([a-zA-Z0-9._-]{1,100})$/;

/**
 * Goal units that goal sync counts from GitHub on its own. Progress on these
 * can't be edited by hand: `PATCH /api/goals/[id]` rejects it.
 */
export const GOAL_SYNC_UNITS = [
  "commits",
  "prs",
  "reviews",
  "issues_closed",
  "issues_opened",
  "open_source_prs",
] as const;

export type GoalSyncUnit = (typeof GOAL_SYNC_UNITS)[number];

export function isGoalSyncUnit(unit: string): unit is GoalSyncUnit {
  return (GOAL_SYNC_UNITS as readonly string[]).includes(unit);
}

/**
 * The GitHub search that counts a synced unit over `range`
 * ("<iso>..<iso>"). Same qualifiers as goal sync, so anything that sets a
 * target from these counts is judged by the same yardstick later.
 */
export function goalSearchRequest(
  unit: GoalSyncUnit,
  login: string,
  range: string,
  repo?: string | null
): { endpoint: "commits" | "issues"; q: string } {
  const qualifiers: Record<GoalSyncUnit, string> = {
    commits: `author:${login} author-date:${range}`,
    prs: `author:${login} type:pr is:merged merged:${range}`,
    reviews: `reviewed-by:${login} type:pr updated:${range}`,
    issues_closed: `assignee:${login} type:issue state:closed closed:${range}`,
    issues_opened: `author:${login} type:issue created:${range}`,
    open_source_prs: `author:${login} type:pr is:merged merged:${range} -user:${login}`,
  };
  return {
    endpoint: unit === "commits" ? "commits" : "issues",
    q: qualifiers[unit] + (repo ? ` repo:${repo}` : ""),
  };
}

export interface ActivityGoal {
  id: string;
  unit: string;
  repo: string | null;
  repository?: string | null;
  repo_name?: string | null;
}

/**
 * Reads the optional repository filter from a goal row and validates it.
 *
 * Returns a safe "owner/repo" string when the stored value is a valid GitHub
 * repository identifier, or null when it is absent, empty, or malformed.
 */
export function extractValidRepoFromGoal(goal: ActivityGoal): string | null {
  const raw = goal.repo ?? goal.repository ?? goal.repo_name;
  if (!raw || typeof raw !== "string") return null;

  const trimmed = raw.trim();
  const match = REPO_IDENTIFIER_RE.exec(trimmed);
  if (!match) return null;

  const [, owner, repoName] = match;
  if (repoName === "." || repoName === "..") return null;

  return `${owner}/${repoName}`;
}
