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
  const daysWithCommits = metrics.commits.filter(
    ({ count }) => count > 0
  ).length;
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
  const activeDaysLast30 = metrics.commits.filter(
    (d) => d.count > 0 && d.date >= windowStart && d.date <= today
  ).length;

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
   * Calendar days in the represented span: 0 when no valid entry falls in
   * the capped window, 1 for a single represented day (no trend yet), and
   * >= 2 when a percentage/fromZero trend was computed over that span.
   */
  spanDays: number;
}

/** Shared trend label for the route and eval mirror; never "-0%" or "over 0/1 days". */
export function formatTrendLabel(trend: Trend): string {
  if (!Number.isFinite(trend.spanDays) || trend.spanDays < 2) {
    return "no trend yet";
  }
  if (trend.fromZero) return `up from zero commits over ${trend.spanDays} days`;
  if (trend.percentage === 0) return `+0% over ${trend.spanDays} days`;
  return trend.direction === "up"
    ? `+${trend.percentage}% over ${trend.spanDays} days`
    : `-${trend.percentage}% over ${trend.spanDays} days`;
}

export function computeTrends(
  metrics: DeveloperMetrics,
  now: Date = new Date(),
  timeZone: string = "UTC"
): Trend {
  if (!Number.isFinite(now.getTime())) {
    return { direction: "up", percentage: 0, spanDays: 0 };
  }

  let today: string;
  try {
    today = utcToLocalDate(now, timeZone);
  } catch {
    today = utcToLocalDate(now, "UTC");
  }
  const todayMs = Date.parse(today);
  const yesterdayMs = todayMs - DAY_MS;

  // Dates are calendar dates (YYYY-MM-DD), parsed as UTC midnights, so day
  // offsets stay integral across DST. Reject rollover dates such as
  // 2026-02-31, non-finite/negative counts, and future-dated entries beyond local today (clock skew must not extend the span).
  const datedCommits = metrics.commits
    .map((d) => ({ date: d.date, time: Date.parse(d.date), count: d.count }))
    .filter(
      (d) =>
        /^\d{4}-\d{2}-\d{2}$/.test(d.date) &&
        Number.isFinite(d.time) &&
        new Date(d.time).toISOString().slice(0, 10) === d.date &&
        Number.isFinite(d.count) &&
        d.count >= 0 &&
        d.time <= todayMs
    );
  if (datedCommits.length === 0) return { direction: "up", percentage: 0, spanDays: 0 };

  // Semantics (maintainer confirmation still pending on #4095): compare
  // per-day rates over the two halves of the represented span, capped to
  // the last 90 calendar days. The span starts at the earliest
  // represented date inside the cap, so a 31-day steady history is not
  // compared against 45 fixed days it never had. Production input is
  // sparse (active days only), so fromZero is normally unreachable there:
  // the earliest active day puts activity in the first half. A caller that
  // zero-pads represented days explicitly extends the span, and only then
  // can a zero first half legitimately report fromZero.
  // End at yesterday unless today already has activity: counting a
  // partial today (unrepresented, or zero-padded with count 0) as a full
  // silent day phantom-declines every morning, while local-today activity
  // (the route's near-midnight timezone case) must not be dropped.
  // Trailing inactivity through yesterday still counts. Single-pass loops,
  // not Math.max/min spread, so huge inputs cannot overflow the call stack.
  let latestActiveMs = Number.NEGATIVE_INFINITY;
  for (const d of datedCommits) {
    if (d.count > 0 && d.time > latestActiveMs) latestActiveMs = d.time;
  }
  const endMs = Math.max(yesterdayMs, latestActiveMs);
  const windowStartMs = endMs - 89 * DAY_MS;
  const inWindow: typeof datedCommits = [];
  let startMs = Number.POSITIVE_INFINITY;
  for (const d of datedCommits) {
    if (d.time >= windowStartMs && d.time <= endMs) {
      inWindow.push(d);
      if (d.time < startMs) startMs = d.time;
    }
  }
  if (inWindow.length === 0) return { direction: "up", percentage: 0, spanDays: 0 };
  const calendarDays = Math.round((endMs - startMs) / DAY_MS) + 1;
  if (calendarDays <= 1) {
    return { direction: "up", percentage: 0, spanDays: calendarDays };
  }

  // Split symmetrically: each half represents calendarDays / 2 days, and
  // the middle day of an odd span is allocated fractionally to both halves.
  // Integer halves made sparse activity phantom-decline (1 event per half
  // over 11 days read -17%, over 3 days -50%); fractional allocation makes
  // equal sparse activity and steady odd spans read stable.
  const halfDays = calendarDays / 2;
  let firstTotal = 0;
  let secondTotal = 0;
  for (const d of inWindow) {
    const offset = Math.round((d.time - startMs) / DAY_MS);
    const firstShare = Math.min(Math.max(halfDays - offset, 0), 1);
    firstTotal += d.count * firstShare;
    secondTotal += d.count * (1 - firstShare);
  }
  const firstHalf = firstTotal / halfDays;
  const secondHalf = secondTotal / halfDays;

  if (firstHalf === 0 && secondHalf > 0) {
    return { direction: "up", percentage: 0, fromZero: true, spanDays: calendarDays };
  }
  const delta = secondHalf - firstHalf;
  // Round the magnitude so a 12.5% drop rounds the same way as a 12.5% gain.
  const percentage =
    firstHalf > 0 ? Math.round((Math.abs(delta) * 100) / firstHalf) : 0;

  return {
    direction: delta >= 0 ? "up" : "down",
    percentage,
    spanDays: calendarDays,
  };
}
