export interface WeeklyIssue {
  created_at: string;
  closed_at?: string | null;
  state: string;
  state_reason?: string | null;
}

export interface WeeklyIssueCounts {
  thisWeek: { opened: number; closed: number };
  lastWeek: { opened: number; closed: number };
}

export function countWeeklyIssueActivity(
  openedIssues: WeeklyIssue[],
  closedIssues: WeeklyIssue[],
  currentWeekStart: Date,
  previousWeekStart: Date,
  previousWeekEnd: Date
): WeeklyIssueCounts {
  const counts: WeeklyIssueCounts = {
    thisWeek: { opened: 0, closed: 0 },
    lastWeek: { opened: 0, closed: 0 },
  };

  const bucketFor = (date: Date) => {
    if (Number.isNaN(date.getTime())) return null;
    if (date >= currentWeekStart) return counts.thisWeek;
    if (date >= previousWeekStart && date <= previousWeekEnd) {
      return counts.lastWeek;
    }
    return null;
  };

  for (const issue of openedIssues) {
    const bucket = bucketFor(new Date(issue.created_at));
    if (bucket) bucket.opened++;
  }

  for (const issue of closedIssues) {
    if (issue.state !== "closed" || issue.state_reason !== "completed") {
      continue;
    }
    if (!issue.closed_at) continue;
    const bucket = bucketFor(new Date(issue.closed_at));
    if (bucket) bucket.closed++;
  }

  return counts;
}
