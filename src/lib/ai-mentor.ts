import { toDateStr, utcToLocalDate } from "@/lib/date-utils";

const DAY_MS = 86_400_000;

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
    /** Days with commits in the last 90 days. */
    activeDays: number;
  };

  repos: { name: string; commits: number }[];
  // Commits across every repo; `repos` may hold only the top few.
  totalRepoCommits?: number;
}

export interface Insight {
  id: string;
  type: "productivity" | "habit" | "recommendation" | "milestone";
  title: string;
  description: string;
  severity: "positive" | "neutral" | "warning";
  /** Values for the client's translated copy of this insight; title and description stay as the English fallback. */
  params: Record<string, string | number>;
}

export function analyzePatterns(
  metrics: DeveloperMetrics,
  now: Date = new Date(),
  timeZone: string = "UTC"
): Insight[] {
  const insights: Insight[] = [];

  const totalCommits = metrics.commits.reduce((s, d) => s + d.count, 0);
  // Count distinct dates: merged sources can repeat a day, and counting
  // entries would inflate active-day figures past the calendar window.
  const daysWithCommits = new Set(
    metrics.commits.filter(({ count }) => count > 0).map(({ date }) => date)
  ).size;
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
      params: { avg: Math.round(avgCommitsPerActiveDay * 10) / 10 },
    });
  }

  // commits only holds days that had commits, so filter by date rather than
  // taking the last 30 entries (which can stretch back the whole 90-day window).
  const today = utcToLocalDate(now, timeZone);
  const windowStart = toDateStr(new Date(Date.parse(today) - 29 * DAY_MS));
  const activeDaysLast30 = new Set(
    metrics.commits
      .filter((d) => d.count > 0 && d.date >= windowStart && d.date <= today)
      .map((d) => d.date)
  ).size;

  if (activeDaysLast30 >= 20) {
    insights.push({
      id: "high-consistency",
      type: "milestone",
      title: "Excellent coding consistency",
      description: `You coded on ${activeDaysLast30} of the last 30 days. Consistent practice is one of the strongest predictors of long-term skill growth.`,
      severity: "positive",
      params: { activeDays: activeDaysLast30 },
    });
  } else if (activeDaysLast30 < 10) {
    insights.push({
      id: "low-consistency",
      type: "habit",
      title: "Coding consistency needs attention",
      description: `Only ${activeDaysLast30} active days in the last month. Even 20–30 minutes daily compounds significantly over time.`,
      severity: "warning",
      params: { activeDays: activeDaysLast30 },
    });
  }

  if (metrics.repos.length > 0) {
    const topRepo = metrics.repos[0];
    const repoTotal =
      metrics.totalRepoCommits ??
      metrics.repos.reduce((s, r) => s + r.commits, 0);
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
        params: { percent: Math.round(concentration), repo: topRepo.name },
      });
    }
  }

  // avgMergeTimeDays comes from a median rounded to whole hours, so merges
  // under 30 minutes read as 0. Whether any PR merged is what makes it valid.
  if (metrics.prs.merged > 0 && metrics.prs.avgMergeTimeDays < 2) {
    insights.push({
      id: "fast-prs",
      type: "productivity",
      title: "Fast PR turnaround",
      description: "Your PRs have a median merge time under 2 days.",
      severity: "positive",
      params: {},
    });
  }

  if (metrics.streak.current >= 7) {
    insights.push({
      id: "streak-milestone",
      type: "milestone",
      title: `${metrics.streak.current}-day coding streak 🔥`,
      description: `You've been coding every day for ${metrics.streak.current} days. Keep the momentum — streaks build habits.`,
      severity: "positive",
      params: { days: metrics.streak.current },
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
  /**
   * True when the window holds no commits at all. There is no trend to show
   * yet, so the widget leaves the line out instead of claiming a 0% rise.
   */
  noData?: boolean;
}

export function computeTrends(
  metrics: DeveloperMetrics,
  now: Date = new Date(),
  timeZone: string = "UTC"
): Trend {
  const commits = metrics.commits;

  // Compare two 45-day periods ending on the user's local date. The source can
  // also include the date 90 days ago, which falls outside both periods.
  const today = utcToLocalDate(now, timeZone);
  const todayMs = Date.parse(today);
  const split = toDateStr(new Date(todayMs - 45 * DAY_MS));
  const beforeWindow = toDateStr(new Date(todayMs - 90 * DAY_MS));
  const firstHalf = commits
    .filter((d) => d.date > beforeWindow && d.date <= split)
    .reduce((s, d) => s + d.count, 0);
  const secondHalf = commits
    .filter((d) => d.date > split && d.date <= today)
    .reduce((s, d) => s + d.count, 0);

  // Nothing to compare: no commits at all, or none in either period.
  if (firstHalf === 0 && secondHalf === 0) {
    return { direction: "up", percentage: 0, noData: true };
  }
  if (firstHalf === 0 && secondHalf > 0) {
    return { direction: "up", percentage: 0, fromZero: true };
  }
  const delta = secondHalf - firstHalf;
  // Round the magnitude so a 12.5% drop rounds the same way as a 12.5% gain.
  const percentage =
    firstHalf > 0 ? Math.round((Math.abs(delta) * 100) / firstHalf) : 0;

  return { direction: delta >= 0 ? "up" : "down", percentage };
}
