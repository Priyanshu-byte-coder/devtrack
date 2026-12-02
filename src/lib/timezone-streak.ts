export interface ContributionEvent {
  id: string;
  occurredAt: string; // ISO-8601 timestamp
  count?: number;
}

export interface StreakCalculationResult {
  timeZone: string;
  currentStreak: number;
  longestStreak: number;
  totalActiveDays: number;
  activeDateKeys: string[];
}

/**
 * Validates whether a string is a supported IANA timezone identifier.
 */
export function isValidIanaTimezone(timeZone: string): boolean {
  if (!timeZone || typeof timeZone !== "string") return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Formats an ISO timestamp or Date into a `YYYY-MM-DD` date key in the target IANA timezone.
 */
export function toLocalDateKey(
  input: string | Date,
  timeZone: string
): string {
  if (!isValidIanaTimezone(timeZone)) {
    throw new Error(`Invalid IANA timezone: ${timeZone}`);
  }
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid timestamp: ${String(input)}`);
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;

  return `${year}-${month}-${day}`;
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d + deltaDays);
  const next = new Date(utc);
  const yy = next.getUTCFullYear();
  const mm = String(next.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(next.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * Calculates current and longest coding streaks using IANA timezone day boundaries.
 * Deduplicates multiple events on the same local calendar day.
 */
export function calculateTimezoneStreaks(
  events: ContributionEvent[],
  timeZone: string,
  referenceDate: Date = new Date()
): StreakCalculationResult {
  if (!isValidIanaTimezone(timeZone)) {
    throw new Error(`Invalid IANA timezone: ${timeZone}`);
  }

  const daySet = new Set<string>();
  for (const event of events) {
    if ((event.count ?? 1) <= 0) continue;
    daySet.add(toLocalDateKey(event.occurredAt, timeZone));
  }

  const activeDateKeys = Array.from(daySet).sort();
  if (activeDateKeys.length === 0) {
    return {
      timeZone,
      currentStreak: 0,
      longestStreak: 0,
      totalActiveDays: 0,
      activeDateKeys: [],
    };
  }

  let longestStreak = 1;
  let run = 1;
  for (let i = 1; i < activeDateKeys.length; i++) {
    const expectedNext = addDaysToDateKey(activeDateKeys[i - 1], 1);
    if (activeDateKeys[i] === expectedNext) {
      run++;
      if (run > longestStreak) longestStreak = run;
    } else {
      run = 1;
    }
  }

  const todayKey = toLocalDateKey(referenceDate, timeZone);
  const yesterdayKey = addDaysToDateKey(todayKey, -1);

  let currentStreak = 0;
  let cursorKey = daySet.has(todayKey)
    ? todayKey
    : daySet.has(yesterdayKey)
      ? yesterdayKey
      : null;

  while (cursorKey && daySet.has(cursorKey)) {
    currentStreak++;
    cursorKey = addDaysToDateKey(cursorKey, -1);
  }

  return {
    timeZone,
    currentStreak,
    longestStreak,
    totalActiveDays: activeDateKeys.length,
    activeDateKeys,
  };
}

/**
 * Deterministic, idempotent historical backfill when a user updates their timezone.
 */
export function backfillTimezoneStreaks(
  events: ContributionEvent[],
  newTimeZone: string,
  referenceDate: Date = new Date()
): StreakCalculationResult {
  return calculateTimezoneStreaks(events, newTimeZone, referenceDate);
}
