import { formatDateLabel } from "./format";
import type { DayData, Goal, GoalStatusSummary, MonthlySummary } from "./types";

export function getGoalProgress(goal: Goal): number {
  if (goal.target <= 0) {
    return 0;
  }

  return Math.min((goal.current / goal.target) * 100, 100);
}

export function getGoalStatus(goal: Goal): string {
  const progress = getGoalProgress(goal);

  if (progress >= 100) {
    return "Completed";
  }

  if (goal.current > 0) {
    return "In Progress";
  }

  return "Not Started";
}

export function getTotalCommits(commitActivity: DayData[]): number {
  return commitActivity.reduce((total, day) => total + day.commits, 0);
}

export function getActiveDays(commitActivity: DayData[]): number {
  return commitActivity.filter((day) => day.commits > 0).length;
}

export function getBestCommitDay(commitActivity: DayData[]): DayData | null {
  if (commitActivity.length === 0) {
    return null;
  }

  return commitActivity.reduce((best, current) => {
    if (current.commits > best.commits) {
      return current;
    }

    if (current.commits === best.commits && current.day < best.day) {
      return current;
    }

    return best;
  }, commitActivity[0]);
}

export function getHighestCommitsInOneDay(commitActivity: DayData[]): number {
  return getBestCommitDay(commitActivity)?.commits ?? 0;
}

export function getAverageGoalProgress(goals: Goal[]): number {
  if (goals.length === 0) {
    return 0;
  }

  const totalProgress = goals.reduce(
    (total, goal) => total + getGoalProgress(goal),
    0
  );

  return totalProgress / goals.length;
}

export function getGoalStatusSummary(goals: Goal[]): GoalStatusSummary {
  return goals.reduce(
    (summary, goal) => {
      const status = getGoalStatus(goal);

      if (status === "Completed") {
        summary.completed += 1;
      } else if (status === "In Progress") {
        summary.inProgress += 1;
      } else {
        summary.notStarted += 1;
      }

      return summary;
    },
    { completed: 0, inProgress: 0, notStarted: 0 }
  );
}

export function getMonthlySummary(commitActivity: DayData[]): MonthlySummary[] {
  const months = new Map<
    string,
    {
      totalCommits: number;
      activeDays: number;
      bestDay: DayData | null;
    }
  >();

  commitActivity.forEach((day) => {
    const monthKey = day.day.slice(0, 7);
    const existing = months.get(monthKey) ?? {
      totalCommits: 0,
      activeDays: 0,
      bestDay: null,
    };

    existing.totalCommits += day.commits;

    if (day.commits > 0) {
      existing.activeDays += 1;
    }

    if (!existing.bestDay || day.commits > existing.bestDay.commits) {
      existing.bestDay = day;
    }

    months.set(monthKey, existing);
  });

  return Array.from(months.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, value]) => {
      const monthDate = new Date(`${monthKey}-01T00:00:00`);

      return {
        month: monthDate.toLocaleDateString("en-US", {
          month: "short",
          year: "numeric",
        }),
        totalCommits: value.totalCommits,
        activeDays: value.activeDays,
        bestDay: value.bestDay ? formatDateLabel(value.bestDay.day) : "-",
      };
    });
}

export function getExportInsights(
  goals: Goal[],
  commitActivity: DayData[]
): string[] {
  const insights: string[] = [];
  const totalCommits = getTotalCommits(commitActivity);
  const activeDays = getActiveDays(commitActivity);
  const bestDay = getBestCommitDay(commitActivity);
  const goalSummary = getGoalStatusSummary(goals);

  if (bestDay) {
    insights.push(
      `Most productive day: ${formatDateLabel(bestDay.day)} with ${bestDay.commits} commits.`
    );
  }

  if (activeDays > 0) {
    insights.push(
      `You were active on ${activeDays} different days in this report.`
    );
  } else {
    insights.push("No active commit days were captured in this report.");
  }

  if (goals.length > 0) {
    if (
      goalSummary.notStarted >= goalSummary.inProgress &&
      goalSummary.notStarted >= goalSummary.completed
    ) {
      insights.push(
        `${goalSummary.notStarted} goals are currently not started.`
      );
    } else if (goalSummary.inProgress >= goalSummary.completed) {
      insights.push(
        `${goalSummary.inProgress} goals are currently in progress.`
      );
    } else {
      insights.push(`${goalSummary.completed} goals are already completed.`);
    }
  } else {
    insights.push("No goals were included in this export.");
  }

  if (totalCommits > 0 && insights.length < 3) {
    insights.push(
      `Total commit volume in this report: ${totalCommits} commits.`
    );
  }

  return insights.slice(0, 3);
}
