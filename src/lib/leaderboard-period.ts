import { toDateStr } from "@/lib/date-utils";

/** UTC start of the seven calendar days shown on the weekly board. */
export function leaderboardWeekStart(now: number = Date.now()): string {
  return toDateStr(new Date(now - 6 * 86_400_000));
}

const WEEK_RANGE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "numeric",
  month: "long",
  year: "numeric",
});

/**
 * The seven UTC days the weekly board covers, as a readable range such as
 * "15–21 December 2026" or "28 December 2026–3 January 2027". ICU versions
 * differ on spacing around the range dash, so it is normalised to read the
 * same on every runtime.
 */
export function leaderboardWeekLabel(now: number = Date.now()): string {
  const start = new Date(`${leaderboardWeekStart(now)}T00:00:00Z`);
  const end = new Date(`${toDateStr(new Date(now))}T00:00:00Z`);
  return WEEK_RANGE_FORMAT.formatRange(start, end).replace(/\s*–\s*/, "–");
}
