import { formatDateLabel, formatProgressValue } from "./format";
import {
  getActiveDays,
  getAverageGoalProgress,
  getBestCommitDay,
  getExportInsights,
  getGoalProgress,
  getGoalStatus,
  getGoalStatusSummary,
  getHighestCommitsInOneDay,
  getMonthlySummary,
  getTotalCommits,
} from "./summary";
import type { ExportData } from "./types";

export function escapeCsvCell(value: string | number): string {
  const text = String(value);

  if (/[,"\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

export function appendCsvRow(cells: Array<string | number>): string {
  return `${cells.map(escapeCsvCell).join(",")}\n`;
}

export function buildCsv({
  reportName,
  generatedAt,
  prData,
  goalsData,
  contribData,
}: ExportData): string {
  const totalCommits = getTotalCommits(contribData);
  const activeDays = getActiveDays(contribData);
  const bestDay = getBestCommitDay(contribData);
  const highestCommits = getHighestCommitsInOneDay(contribData);
  const averageGoalProgress = getAverageGoalProgress(goalsData);
  const monthlySummary = getMonthlySummary(contribData);
  const insights = getExportInsights(goalsData, contribData);
  const goalStatusSummary = getGoalStatusSummary(goalsData);

  let csv = "Report Summary\n";
  csv += appendCsvRow(["Generated on", generatedAt]);
  if (reportName) {
    csv += appendCsvRow(["GitHub user", `@${reportName}`]);
  }
  csv += appendCsvRow(["Total commits", totalCommits]);
  csv += appendCsvRow(["Active coding days", activeDays]);
  csv += appendCsvRow([
    "Best commit day",
    bestDay ? formatDateLabel(bestDay.day) : "-",
  ]);
  csv += appendCsvRow(["Highest commits in one day", highestCommits]);
  csv += appendCsvRow(["Total goals", goalsData.length]);
  csv += appendCsvRow([
    "Average goal progress",
    `${averageGoalProgress.toFixed(1)}%`,
  ]);

  csv += "\nPR Metrics\n";
  csv += appendCsvRow([
    "Open",
    "Merged",
    "Median Hours to Merge",
    "Merge Rate",
  ]);
  if (prData) {
    csv += appendCsvRow([
      prData.open,
      prData.merged,
      prData.avgReviewHours,
      prData.mergeRate,
    ]);
  }

  csv += "\nInsights\n";
  csv += appendCsvRow(["Insight"]);
  insights.forEach((insight) => {
    csv += appendCsvRow([insight]);
  });

  if (goalsData.length > 0) {
    csv += "\nGoals Tracker\n";
    csv += appendCsvRow([
      "Goal Title",
      "Current",
      "Target",
      "Progress (%)",
      "Status",
    ]);
    goalsData.forEach((goal) => {
      csv += appendCsvRow([
        goal.title,
        goal.current,
        goal.target,
        formatProgressValue(getGoalProgress(goal)),
        getGoalStatus(goal),
      ]);
    });
  }

  if (contribData.length > 0) {
    csv += "\nCommit Activity\n";
    csv += appendCsvRow(["Date", "Commits"]);
    contribData.forEach((day) => {
      csv += appendCsvRow([formatDateLabel(day.day), day.commits]);
    });
  }

  if (monthlySummary.length > 0) {
    csv += "\nMonthly Summary\n";
    csv += appendCsvRow(["Month", "Total Commits", "Active Days", "Best Day"]);
    monthlySummary.forEach((entry) => {
      csv += appendCsvRow([
        entry.month,
        entry.totalCommits,
        entry.activeDays,
        entry.bestDay,
      ]);
    });
  }

  csv += "\nGoal Status Overview\n";
  csv += appendCsvRow(["Completed", "In Progress", "Not Started"]);
  csv += appendCsvRow([
    goalStatusSummary.completed,
    goalStatusSummary.inProgress,
    goalStatusSummary.notStarted,
  ]);

  return csv;
}
