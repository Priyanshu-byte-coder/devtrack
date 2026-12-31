import {
  getActiveDays,
  getAverageGoalProgress,
  getBestCommitDay,
  getExportInsights,
  getGoalStatusSummary,
  getHighestCommitsInOneDay,
  getMonthlySummary,
  getTotalCommits,
} from "./summary";
import type { ExportData } from "./types";

/** `databaseRecords` is the user's database export, or null without one. */
export function buildJson(
  { reportName, generatedAt, prData, goalsData, contribData }: ExportData,
  databaseRecords: unknown
): string {
  const jsonData = {
    generatedAt,
    githubUser: reportName || "unknown",
    summary: {
      totalCommits: getTotalCommits(contribData),
      activeCodingDays: getActiveDays(contribData),
      bestCommitDay: getBestCommitDay(contribData)?.day || null,
      highestCommitsInOneDay: getHighestCommitsInOneDay(contribData),
      totalGoals: goalsData.length,
      averageGoalProgress: getAverageGoalProgress(goalsData),
    },
    prMetrics: prData,
    insights: getExportInsights(goalsData, contribData),
    goals: goalsData,
    monthlySummary: getMonthlySummary(contribData),
    commitActivity: contribData,
    goalStatusOverview: getGoalStatusSummary(goalsData),
    databaseRecords,
  };

  return JSON.stringify(jsonData, null, 2);
}
