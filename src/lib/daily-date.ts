const DAY_MS = 24 * 60 * 60 * 1000;
const PAST_DAYS = 7;
const FUTURE_DAYS = 1;

/**
 * Whether a daily note or goal may be written under `date` (a valid
 * YYYY-MM-DD). Without a window one account could fill the database with a
 * row for every calendar day. One day ahead covers timezones east of UTC; the
 * week back covers a tab left open over several days.
 */
export function isWritableDate(date: string, now = Date.now()): boolean {
  const day = (offset: number) =>
    new Date(now + offset * DAY_MS).toISOString().slice(0, 10);
  return date >= day(-PAST_DAYS) && date <= day(FUTURE_DAYS);
}
