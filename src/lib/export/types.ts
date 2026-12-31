export interface PRData {
  open: number;
  merged: number;
  avgReviewHours: number;
  mergeRate: string;
}

export interface DayData {
  day: string;
  commits: number;
}

export interface Goal {
  id: string;
  title: string;
  target: number;
  current: number;
}

export interface MonthlySummary {
  month: string;
  totalCommits: number;
  activeDays: number;
  bestDay: string;
}

export interface GoalStatusSummary {
  completed: number;
  inProgress: number;
  notStarted: number;
}

/** Everything a report is built from, whatever its format. */
export interface ExportData {
  /** GitHub login or display name, or an empty string when unknown. */
  reportName: string;
  generatedAt: string;
  prData: PRData | null;
  goalsData: Goal[];
  contribData: DayData[];
}
