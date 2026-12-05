import { toDateStr } from "@/lib/date-utils";

export interface DeveloperMetrics {
  commits: { date: string; count: number }[];

  prs: {
    merged: number;
    open: number;
    avgMergeTimeDays: number;
  };

  streak: {
    current: number;
    longest: number;
    activeDays: number;
  };

  repos: { name: string; commits: number }[];
}

export interface Insight {
  id: string;
  type: "productivity" | "habit" | "recommendation" | "milestone";
  title: string;
  description: string;
  severity: "positive" | "neutral" | "warning";
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function toUtcDateKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Turns the sparse `{ "YYYY-MM-DD": count }` map returned by the
 * contributions API (which only has keys for days with commits) into a dense,
 * date-ordered series of exactly `days` entries, filling idle days with 0.
 *
 * `computeTrends` splits the series in half by position, so on a sparse
 * series it compares the older and newer halves of the *active days*, not
 * the older and newer halves of the window.
 *
 * The window ends on `today` (UTC), or on the latest commit date if that is
 * later (commit dates are in the user's timezone, which can be ahead of UTC).
 */
export function buildDailyCommitSeries(
  commitsByDay: Record<string, number>,
  days: number,
  today: Date = new Date()
): { date: string; count: number }[] {
  const windowDays = Math.max(0, Math.floor(days));
  if (windowDays === 0) return [];

  let endKey = toUtcDateKey(today.getTime());
  for (const key of Object.keys(commitsByDay)) {
    if (DATE_KEY.test(key) && key > endKey) endKey = key;
  }

  const endMs = Date.parse(`${endKey}T00:00:00Z`);
  const series: { date: string; count: number }[] = [];
  for (let offset = windowDays - 1; offset >= 0; offset--) {
    const date = toUtcDateKey(endMs - offset * MS_PER_DAY);
    const count = commitsByDay[date];
    series.push({
      date,
      count: typeof count === "number" && Number.isFinite(count) ? count : 0,
    });
  }
  return series;
}

export function analyzePatterns(
  metrics: DeveloperMetrics,
  now: Date = new Date()
): Insight[] {
  const insights: Insight[] = [];

  const totalCommits = metrics.commits.reduce((s, d) => s + d.count, 0);
  const daysWithCommits = metrics.commits.filter(({ count }) => count > 0).length;
  const avgCommitsPerActiveDay = totalCommits / Math.max(daysWithCommits, 1);

  if (avgCommitsPerActiveDay > 8) {
    insights.push({
      id: "large-commits",
      type: "recommendation",
      title: "High commit frequency",
      description: `On days you commit, you average ${avgCommitsPerActiveDay.toFixed(
        1
      )} commits.`,
      severity: "neutral",
    });
  }

  // commits may only hold days that had commits, so filter by date rather than
  // taking the last 30 entries (which can stretch back the whole 90-day window).
  const windowStart = toDateStr(new Date(now.getTime() - 29 * 86_400_000));
  const activeDaysLast30 = metrics.commits.filter(
    (d) => d.count > 0 && d.date >= windowStart
  ).length;

  if (activeDaysLast30 >= 20) {
    insights.push({
      id: "high-consistency",
      type: "milestone",
      title: "Excellent coding consistency",
      description: `You coded on ${activeDaysLast30} of the last 30 days. Consistent practice is one of the strongest predictors of long-term skill growth.`,
      severity: "positive",
    });
  } else if (activeDaysLast30 < 10) {
    insights.push({
      id: "low-consistency",
      type: "habit",
      title: "Coding consistency needs attention",
      description: `Only ${activeDaysLast30} active days in the last month. Even 20–30 minutes daily compounds significantly over time.`,
      severity: "warning",
    });
  }

  if (metrics.repos.length > 0) {
    const topRepo = metrics.repos[0];
    const repoTotal = metrics.repos.reduce((s, r) => s + r.commits, 0);
    const concentration =
      repoTotal > 0 ? (topRepo.commits / repoTotal) * 100 : 0;

    if (concentration > 80) {
      insights.push({
        id: "repo-concentration",
        type: "recommendation",
        title: "Most activity concentrated in one repo",
        description: `${concentration.toFixed(0)}% of your commits are in "${
          topRepo.name
        }". Diversifying across projects or open source can broaden your skill set.`,
        severity: "neutral",
      });
    }
  }

  if (metrics.prs.avgMergeTimeDays > 0 && metrics.prs.avgMergeTimeDays < 2) {
    insights.push({
      id: "fast-prs",
      type: "productivity",
      title: "Fast PR turnaround",
      description:
        "Your PRs are merging in under 2 days on average — a sign of good scoping and clear commit messages.",
      severity: "positive",
    });
  }

  if (metrics.streak.current >= 7) {
    insights.push({
      id: "streak-milestone",
      type: "milestone",
      title: `${metrics.streak.current}-day coding streak 🔥`,
      description: `You've been coding every day for ${metrics.streak.current} days. Keep the momentum — streaks build habits.`,
      severity: "positive",
    });
  }

  return insights;
}

export interface Trend {
  direction: "up" | "down";
  percentage: number;
  /**
   * True when the prior period had no commits but the recent one does. A
   * percentage change from zero is undefined, so callers should say "new
   * activity" rather than showing `percentage` (which is 0 in this case).
   */
  fromZero?: boolean;
}

export function computeTrends(metrics: DeveloperMetrics): Trend {
  const commits = metrics.commits;
  if (commits.length === 0) return { direction: "up", percentage: 0 };

  const mid = Math.floor(commits.length / 2);
  const firstHalf = commits.slice(0, mid).reduce((s, d) => s + d.count, 0);
  const secondHalf = commits.slice(mid).reduce((s, d) => s + d.count, 0);

  if (firstHalf === 0 && secondHalf > 0) {
    return { direction: "up", percentage: 0, fromZero: true };
  }
  const trendPercent =
    firstHalf > 0 ? ((secondHalf - firstHalf) / firstHalf) * 100 : 0;

  return {
    direction: trendPercent >= 0 ? "up" : "down",
    percentage: Math.abs(Math.round(trendPercent)),
  };
}
