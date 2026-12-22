import { dateDiffDays, utcToLocalDate } from "@/lib/date-utils";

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

function todayAndYesterday(timeZone: string): {
  today: string;
  yesterday: string;
} {
  const fmt = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const p = fmt.formatToParts(new Date());
  const yStr = p.find((x) => x.type === "year")?.value ?? "0000";
  const mStr = p.find((x) => x.type === "month")?.value ?? "00";
  const dStr = p.find((x) => x.type === "day")?.value ?? "00";

  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  const d = parseInt(dStr, 10);

  const todayStr = `${yStr}-${mStr}-${dStr}`;

  const yesterdayDate = new Date(Date.UTC(y, m - 1, d - 1));
  const yYesterday = yesterdayDate.getUTCFullYear();
  const mYesterday = yesterdayDate.getUTCMonth() + 1;
  const dYesterday = yesterdayDate.getUTCDate();

  const yesterdayStr = `${String(yYesterday).padStart(4, "0")}-${String(mYesterday).padStart(2, "0")}-${String(dYesterday).padStart(2, "0")}`;

  return {
    today: todayStr,
    yesterday: yesterdayStr,
  };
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
  const { today, yesterday } = todayAndYesterday(timeZone);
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
  const runs: { start: string; end: string; length: number }[] = [];
  let runStart = commitDays[0];

  for (let i = 1; i < commitDays.length; i += 1) {
    const diff = dateDiffDays(commitDays[i - 1], commitDays[i]);

    if (diff === 1) {
      currentRun += 1;
      longestStreak = Math.max(longestStreak, currentRun);
      continue;
    }

    runs.push({
      start: runStart,
      end: commitDays[i - 1],
      length: currentRun,
    });
    runStart = commitDays[i];
    currentRun = 1;
  }

  runs.push({
    start: runStart,
    end: commitDays[commitDays.length - 1],
    length: currentRun,
  });

  const lastRun = runs[runs.length - 1];
  const currentStreak =
    lastRun.end === today || lastRun.end === yesterday ? lastRun.length : 0;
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

// Lightweight wrapper for callers that only need the current streak number.
// Accepts raw ISO timestamp strings or pre-deduplicated YYYY-MM-DD strings.
export function calculateCurrentStreak(
  dates: Set<string> | string[],
  timeZone = "UTC"
): number {
  const values = Array.from(dates);
  const dateSet = new Set(
    values.map((value) =>
      /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? value
        : utcToLocalDate(value, timeZone)
    )
  );
  return calculateStreakFromDates(dateSet, new Set(), timeZone).current;
}

// Adapter for callers that pass Date objects.
export function calculateStreak(
  commitDates: Date[],
  timeZone = "UTC"
): DateStreakResult {
  const dateSet = new Set(
    commitDates.map((date) => utcToLocalDate(date, timeZone))
  );
  const result = calculateStreakFromDates(dateSet, new Set(), timeZone);
  return { currentStreak: result.current, longestStreak: result.longest };
}
