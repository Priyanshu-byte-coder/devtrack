import { utcToLocalDate } from "@/lib/date-utils";

/** Trailing calendar days the insights card and repo drawer both label as the window. */
export const CODING_ACTIVITY_WINDOW_DAYS = 90;

export interface CodingActivityHourlyCount {
  hour: number;
  count: number;
}

export interface CodingActivityInsightDayCount {
  day: string;
  count: number;
}

export interface CodingActivityInsight {
  timezone: string;
  hourlyCounts: CodingActivityHourlyCount[];
  mostActiveHour: {
    hour: number;
    count: number;
    label: string;
  };
  leastActiveHour: {
    hour: number;
    count: number;
    label: string;
  };
  mostActiveDay?: {
    day: string;
    count: number;
  };
  totalActivities: number;
  dayCounts?: CodingActivityInsightDayCount[];

  consistencyScore?: number;
  averageDailyCommits?: number;
  productivityLevel?: string;

  recommendations?: string[];

  weeklyTrend?: {
    direction: "up" | "down" | "stable";
    percentage: number;
  };

  summary?: string[];
  suggestedWeeklyTarget?: number;
}

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function formatClockHour(hour: number, locale = "en"): string {
  const normalizedHour = ((hour % 24) + 24) % 24;
  if (locale === "en") {
    const period = normalizedHour < 12 ? "AM" : "PM";
    const displayHour = normalizedHour % 12 === 0 ? 12 : normalizedHour % 12;
    return `${displayHour} ${period}`;
  }
  const d = new Date(2023, 0, 1, normalizedHour, 0);
  return new Intl.DateTimeFormat(locale, { hour: "numeric" }).format(d);
}

export function formatHourRange(hour: number, locale = "en"): string {
  return `${formatClockHour(hour, locale)} \u2013 ${formatClockHour(hour + 1, locale)}`;
}

export function getHourInTimeZone(date: Date, timeZone: string): number {
  if (isNaN(date.getTime())) {
    return 0;
  }

  // `hour12: false` is not the same thing as "hours 0-23": depending on the
  // ICU build it resolves to the h24 cycle, which formats local midnight as
  // "24". Node 20 does that, Node 22 does not, so the same commit landed in
  // bucket 24 on one runtime and bucket 0 on another. Ask for h23 explicitly
  // and fold a stray 24 back to 0, so the result is always an index into a
  // 24-slot hour array.
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone,
    }).format(date)
  );

  if (!Number.isFinite(hour)) {
    return 0;
  }

  return ((hour % 24) + 24) % 24;
}

function getDayNameInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
  }).formatToParts(date);

  const dayPart =
    parts.find((part) => part.type === "weekday")?.value ?? "Sunday";
  return DAY_NAMES.includes(dayPart) ? dayPart : "Sunday";
}

function normalizeOffsetLabel(value: string): string {
  const normalized = value.replace(/^GMT/, "UTC");
  return /^UTC[+-]/.test(normalized)
    ? normalized.replace(/^UTC/, "UTC ")
    : normalized;
}

export function formatTimeZoneLabel(timeZone: string): string {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "shortOffset",
    });
    const offset = formatter
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value;

    if (offset) {
      return normalizeOffsetLabel(offset);
    }
  } catch (e) {
    // Fallback to the raw zone name below.
  }

  return timeZone;
}

function pickHighestCount<T extends { count: number }>(items: T[]): T | null {
  if (items.length === 0) {
    return null;
  }

  return items.reduce((best, current) => {
    if (current.count > best.count) {
      return current;
    }

    return best;
  }, items[0]);
}

function pickLowestNonZeroCount<T extends { count: number }>(
  items: T[]
): T | null {
  const nonZeroItems = items.filter((item) => item.count > 0);

  if (nonZeroItems.length === 0) {
    return null;
  }

  return nonZeroItems.reduce((best, current) => {
    if (current.count < best.count) {
      return current;
    }

    return best;
  }, nonZeroItems[0]);
}

function calculateConsistencyScore(
  activeDays: number,
  windowDays: number
): number {
  if (windowDays <= 0) return 0;
  return Math.round((activeDays / windowDays) * 100);
}

function calculateAverageDailyCommits(
  totalActivities: number,
  windowDays: number
): number {
  if (windowDays <= 0) return 0;
  return Number((totalActivities / windowDays).toFixed(1));
}

function determineProductivityLevel(score: number): string {
  if (score >= 85) return "Excellent";
  if (score >= 70) return "Very Good";
  if (score >= 50) return "Good";
  if (score >= 30) return "Moderate";

  return "Low";
}

function generateRecommendations(
  consistencyScore: number,
  averageDailyCommits: number
): string[] {
  const recommendations: string[] = [];

  if (consistencyScore < 50) {
    recommendations.push(
      "Try contributing more consistently throughout the week."
    );
  }

  if (averageDailyCommits < 3) {
    recommendations.push(
      "Increase small daily commits to improve coding momentum."
    );
  }

  if (consistencyScore >= 80) {
    recommendations.push(
      "Excellent consistency! Maintain your current workflow."
    );
  }

  if (recommendations.length === 0) {
    recommendations.push("Your coding activity looks healthy and balanced.");
  }

  return recommendations;
}

function generateSummary(
  mostActiveDay: { day: string; count: number } | undefined,
  consistencyScore: number,
  productivityLevel: string
): string[] {
  const summary: string[] = [];

  if (mostActiveDay) {
    summary.push(
      `Your busiest weekday was ${mostActiveDay.day}, with ${mostActiveDay.count} commits in this period.`
    );
  }

  summary.push(`Your weekly consistency score is ${consistencyScore}%.`);

  summary.push(`Overall productivity level: ${productivityLevel}.`);

  return summary;
}

function sumCounts(counts: number[]): number {
  return counts.reduce((sum, count) => sum + count, 0);
}

/**
 * Compares the earlier half of the window with the later half.
 * Weekday buckets are the wrong axis for this: Sunday–Tuesday vs
 * Wednesday–Saturday describes the shape of the week, not whether
 * recent days are busier than older ones.
 */
function calculateWindowTrend(dailyCounts: number[]): {
  direction: "up" | "down" | "stable";
  percentage: number;
} {
  if (dailyCounts.length < 2) {
    return { direction: "stable", percentage: 0 };
  }

  const newerLength = Math.floor(dailyCounts.length / 2);
  const older = dailyCounts.slice(0, dailyCounts.length - newerLength);
  const newer = dailyCounts.slice(dailyCounts.length - newerLength);
  const olderRate = sumCounts(older) / older.length;
  const newerRate = sumCounts(newer) / newer.length;

  if (olderRate === newerRate) {
    return { direction: "stable", percentage: 0 };
  }

  if (newerRate > olderRate) {
    const percentage =
      olderRate === 0
        ? 100
        : Math.round(((newerRate - olderRate) / olderRate) * 100);
    return { direction: "up", percentage };
  }

  const percentage =
    newerRate === 0
      ? 100
      : Math.round(((olderRate - newerRate) / olderRate) * 100);
  return { direction: "down", percentage };
}

function resolveWindowDays(windowDays: number | undefined): number {
  if (windowDays === undefined) return CODING_ACTIVITY_WINDOW_DAYS;
  if (!Number.isFinite(windowDays) || windowDays < 1) {
    return CODING_ACTIVITY_WINDOW_DAYS;
  }
  return Math.floor(windowDays);
}

function shiftDateKey(dateKey: string, days: number): string {
  const utc = new Date(`${dateKey}T12:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

function trailingDateKeys(endKey: string, windowDays: number): string[] {
  const keys: string[] = [];
  let day = shiftDateKey(endKey, -(windowDays - 1));
  for (let i = 0; i < windowDays; i += 1) {
    keys.push(day);
    day = shiftDateKey(day, 1);
  }
  return keys;
}

function localDateKey(date: Date, timeZone: string): string | null {
  if (Number.isNaN(date.getTime())) return null;
  try {
    return utcToLocalDate(date, timeZone);
  } catch {
    return null;
  }
}

export function summarizeCodingActivity(
  timestamps: string[],
  timeZone: string,
  options: { windowDays?: number; now?: Date } = {}
): CodingActivityInsight {
  const windowDays = resolveWindowDays(options.windowDays);
  const now = options.now ?? new Date();
  const endKey = localDateKey(now, timeZone) ?? now.toISOString().slice(0, 10);
  const dateKeys = trailingDateKeys(endKey, windowDays);
  const windowStart = dateKeys[0];
  const commitsByDate = new Map<string, number>();

  const hourlyCounts = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    count: 0,
  }));
  const dayCounts = DAY_NAMES.map((day) => ({ day, count: 0 }));

  let totalActivities = 0;

  for (const timestamp of timestamps) {
    const date = new Date(timestamp);
    const dateKey = localDateKey(date, timeZone);
    // The card is "last N days", so a commit outside that calendar window
    // must not move the average, the trend, or the hourly chart. Neither
    // should a future author timestamp on the current local calendar day.
    if (
      !dateKey ||
      dateKey < windowStart ||
      dateKey > endKey ||
      date.getTime() > now.getTime()
    ) {
      continue;
    }

    totalActivities += 1;
    commitsByDate.set(dateKey, (commitsByDate.get(dateKey) ?? 0) + 1);
    const hour = getHourInTimeZone(date, timeZone);
    hourlyCounts[hour].count += 1;

    const dayName = getDayNameInTimeZone(date, timeZone);
    const dayIndex = DAY_NAMES.indexOf(dayName);
    if (dayIndex >= 0) {
      dayCounts[dayIndex].count += 1;
    }
  }

  const dailyCounts = dateKeys.map(
    (dateKey) => commitsByDate.get(dateKey) ?? 0
  );
  const activeDays = dailyCounts.filter((count) => count > 0).length;

  const mostActiveHour = pickHighestCount(hourlyCounts) ?? hourlyCounts[0];
  const leastActiveHour =
    pickLowestNonZeroCount(hourlyCounts) ?? hourlyCounts[0];
  const mostActiveDay = pickHighestCount(dayCounts);

  const consistencyScore = calculateConsistencyScore(activeDays, windowDays);

  const averageDailyCommits = calculateAverageDailyCommits(
    totalActivities,
    windowDays
  );

  const productivityLevel = determineProductivityLevel(consistencyScore);

  const recommendations = generateRecommendations(
    consistencyScore,
    averageDailyCommits
  );

  const weeklyTrend = calculateWindowTrend(dailyCounts);

  const summary = generateSummary(
    mostActiveDay && mostActiveDay.count > 0
      ? {
          day: mostActiveDay.day,
          count: mostActiveDay.count,
        }
      : undefined,
    consistencyScore,
    productivityLevel
  );

  // A little above the actual weekly rate (daily average × 7), not the
  // 90-day total mistaken for a single week.
  const suggestedWeeklyTarget = Math.min(
    Math.max(Math.round(averageDailyCommits * 7 * 1.2), 5),
    50
  );

  return {
    timezone: formatTimeZoneLabel(timeZone),
    hourlyCounts,
    mostActiveHour: {
      hour: mostActiveHour.hour,
      count: mostActiveHour.count,
      label: formatHourRange(mostActiveHour.hour),
    },
    leastActiveHour: {
      hour: leastActiveHour.hour,
      count: leastActiveHour.count,
      label: formatHourRange(leastActiveHour.hour),
    },
    mostActiveDay:
      mostActiveDay && mostActiveDay.count > 0
        ? { day: mostActiveDay.day, count: mostActiveDay.count }
        : undefined,
    totalActivities,
    dayCounts: dayCounts.some((item) => item.count > 0) ? dayCounts : undefined,

    consistencyScore,
    averageDailyCommits,
    productivityLevel,
    recommendations,

    weeklyTrend,

    summary,
    suggestedWeeklyTarget,
  };
}
