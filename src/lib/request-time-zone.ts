/**
 * Helpers for metrics routes that bucket commits by local clock time.
 *
 * GitHub returns commit timestamps as instants. Which hour or weekday that
 * instant falls on depends on the viewer's time zone, so routes accept a
 * `timeZone` query parameter (an IANA name such as "Asia/Kolkata") and fall
 * back to UTC. The caller sends `Intl.DateTimeFormat().resolvedOptions().timeZone`.
 */

export const DEFAULT_TIME_ZONE = "UTC";

/** Shifts a YYYY-MM-DD calendar key by a number of UTC days. */
export function shiftDateKey(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Calendar date (YYYY-MM-DD) of an instant on the clock of `timeZone`. */
export function getDateInTimezone(
  dateString: string,
  timezone: string
): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(dateString));
}

/**
 * Widens a custom range's UTC start date so the first requested local date is
 * fully covered. A local calendar day can overlap the preceding UTC day.
 */
export function customRangeSince(fromDate: string, timezone: string): string {
  const previousDay = shiftDateKey(fromDate, -1);
  const start = `${previousDay}T00:00:00Z`;
  const end = `${previousDay}T23:59:59.999Z`;

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    timeZoneName: "longOffset",
  });

  const offsetAt = (timestamp: string) =>
    formatter
      .formatToParts(new Date(timestamp))
      .find((part) => part.type === "timeZoneName")?.value;

  // Keep conservative padding across timezone offset transitions.
  if (offsetAt(start) !== offsetAt(end)) {
    return previousDay;
  }

  // Only collect the preceding UTC day when it overlaps the
  // requested local calendar range.
  return getDateInTimezone(end, timezone) >= fromDate ? previousDay : fromDate;
}

/** Returns `raw` when it names a valid IANA time zone, otherwise UTC. */
export function parseTimeZoneParam(raw: string | null | undefined): string {
  const value = raw?.trim();
  if (!value) return DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return value;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/** Hour of day (0-23) of `date` on the clock of `timeZone`. */
export function hourInTimeZone(date: Date, timeZone: string): number {
  if (Number.isNaN(date.getTime())) return 0;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  return Number.isNaN(hour) ? 0 : hour % 24;
}

/** Weekday (0=Sunday … 6=Saturday) of `date` on the clock of `timeZone`. */
export function weekdayInTimeZone(date: Date, timeZone: string): number {
  if (Number.isNaN(date.getTime())) return 0;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
  }).formatToParts(date);
  const name = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
  return WEEKDAY_INDEX[name] ?? 0;
}
