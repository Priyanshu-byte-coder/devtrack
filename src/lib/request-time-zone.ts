/**
 * Helpers for metrics routes that bucket commits by local clock time.
 *
 * GitHub returns commit timestamps as instants. Which hour or weekday that
 * instant falls on depends on the viewer's time zone, so routes accept a
 * `timeZone` query parameter (an IANA name such as "Asia/Kolkata") and fall
 * back to UTC. The caller sends `Intl.DateTimeFormat().resolvedOptions().timeZone`.
 */

export const DEFAULT_TIME_ZONE = "UTC";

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
