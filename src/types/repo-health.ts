export interface RepoHealthSignals {
  commitFrequency: number;
  prMergeRate: number | null; // null when no PR was opened in the window
  avgPrOpenTimeHours: number | null; // null when no PR in the window has closed
  prStatsSampled?: boolean; // true when the page limit was reached
  prStatsIncomplete?: boolean; // true when pagination could not cover the window
  openIssuesCount: number;
  daysSinceLastCommit: number;
  contributorCount: number | null;
  documentationScore: number | null; // 0-100, or null when not measured
}

export interface RepoHealthScore {
  repo: string; // "owner/repo"
  score: number; // 0-100 composite
  signals: RepoHealthSignals;
  grade: "green" | "yellow" | "red"; // green 70+, yellow 40-69, red <40
}

export interface RepoHealthResponse {
  repos: RepoHealthScore[];
}
