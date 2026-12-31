export interface JiraIssue {
  key: string;
  summary: string;
  status: string;
  statusCategory: string;
  created: string;
  updated: string;
  resolved: string | null;
  assignee: string | null;
  priority: string;
}

export function categorizeStatus(issue: JiraIssue): string {
  if (issue.statusCategory === "done") {
    return "Done";
  }
  if (issue.statusCategory === "indeterminate") {
    return "In Progress";
  }
  return "To Do";
}

export function calculateMetrics(issues: JiraIssue[]) {
  const toDo = issues.filter((i) => categorizeStatus(i) === "To Do").length;
  const inProgress = issues.filter(
    (i) => categorizeStatus(i) === "In Progress"
  ).length;
  const done = issues.filter((i) => categorizeStatus(i) === "Done").length;

  const closeDurationsMs = issues.reduce<number[]>((acc, issue) => {
    if (
      typeof issue.resolved !== "string" ||
      issue.resolved.trim() === "" ||
      typeof issue.created !== "string" ||
      issue.created.trim() === ""
    ) {
      return acc;
    }
    const created = new Date(issue.created).getTime();
    const resolved = new Date(issue.resolved).getTime();
    if (
      Number.isFinite(created) &&
      Number.isFinite(resolved) &&
      resolved >= created
    ) {
      acc.push(resolved - created);
    }
    return acc;
  }, []);

  let avgTimeToClose: number | null = null;
  if (closeDurationsMs.length > 0) {
    const totalMs = closeDurationsMs.reduce((sum, ms) => sum + ms, 0);
    avgTimeToClose = Math.round(totalMs / closeDurationsMs.length / 3600000);
  }

  return {
    total: issues.length,
    toDo,
    inProgress,
    done,
    avgTimeToClose,
  };
}
