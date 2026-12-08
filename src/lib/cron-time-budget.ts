/**
 * How long a scheduled job may work before it saves its cursor and returns.
 *
 * Netlify's edge drops a request that sends no bytes for 30 seconds
 * ("Inactivity Timeout", 504) even though the function itself may run for
 * 60, and Vercel Hobby allows 300. Jobs stop at 20 seconds and leave the
 * rest for the next call. A job cut off mid-run keeps its lease for 5
 * minutes and skips the calls in between, so the margin matters more than
 * the extra rows.
 */
export const CRON_TIME_BUDGET_MS = 20_000;
