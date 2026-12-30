import { dateDiffDays, getLocalDateString, utcToLocalDate } from "@/lib/date-utils";

export interface StreakResult {
  current: number;
  longest: number;
  lastCommitDate: string | null;
  totalActiveDays: number;
  activeDays90d: number;
  freezeDates: string[];
}

export interface DateStreakResult {
  currentStreak: number;
  longestStreak: number;
}

const ACTIVE_WINDOW_DAYS = 90;

/**
 * Canonical streak calculation shared across all endpoints.
 * Freeze dates count as active days so they do not break the streak.
 * The streak is alive when the last active day is today or yesterday.
 * Days after today in `timeZone` are ignored: GitHub dates commits by the
 * author's clock, which can be a day ahead of it.
 */
export function calculateStreakFromDates(
  activeDates: Set<string>,
  freezeDates: Set<string> = new Set(),
  timeZone = "UTC"
): StreakResult {
  const today = getLocalDateString(timeZone);
  const actualActiveDays = Array.from(activeDates)
    .filter((day) => day <= today)
    .sort();
  const combinedDates = new Set<string>([
    ...actualActiveDays,
    ...Array.from(freezeDates).filter((day) => day <= today),
  ]);
  const commitDays = Array.from(combinedDates).sort();

  if (commitDays.length === 0) {
    return {
      current: 0,
      longest: 0,
      lastCommitDate: null,
      totalActiveDays: 0,
      activeDays90d: 0,
      freezeDates: Array.from(freezeDates),
    };
  }

  let longestStreak = 1;
  let currentRun = 1;

  for (let i = 1; i < commitDays.length; i++) {
    const gap = dateDiffDays(commitDays[i - 1], commitDays[i]);
    currentRun = gap === 1 ? currentRun + 1 : 1;
    longestStreak = Math.max(longestStreak, currentRun);
  }

  const lastDay = commitDays[commitDays.length - 1];
  const currentStreak = dateDiffDays(lastDay, today) <= 1 ? currentRun : 0;
  const activeDays90d = actualActiveDays.filter((day) => {
    const diff = dateDiffDays(day, today);
    return diff >= 0 && diff < ACTIVE_WINDOW_DAYS;
  }).length;

  return {
    current: currentStreak,
    longest: longestStreak,
    lastCommitDate:
      actualActiveDays.length > 0
        ? actualActiveDays[actualActiveDays.length - 1]
        : null,
    totalActiveDays: actualActiveDays.length,
    activeDays90d,
    freezeDates: Array.from(freezeDates),
  };
}

type StreakDates = Iterable<string | Date>;

// Calendar keys already represent local days. Only timestamps need conversion.
function streakForActivity(dates: StreakDates, timeZone: string) {
  const days = new Set<string>();
  for (const value of dates) {
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      days.add(value);
      continue;
    }
    const date = typeof value === "string" ? new Date(value) : value;
    if (Number.isFinite(date.getTime())) days.add(utcToLocalDate(date, timeZone));
  }
  return calculateStreakFromDates(days, new Set(), timeZone);
}

export function calculateCurrentStreak(
  dates: StreakDates | null,
  timeZone = "UTC"
): number {
  return streakForActivity(dates ?? [], timeZone).current;
}

export function calculateLongestStreak(
  dates: StreakDates,
  timeZone = "UTC"
): number {
  return streakForActivity(dates, timeZone).longest;
}

export function calculateStreak(
  commitDates: Date[],
  timeZone = "UTC"
): DateStreakResult {
  const result = streakForActivity(commitDates, timeZone);
  return { currentStreak: result.current, longestStreak: result.longest };
}
