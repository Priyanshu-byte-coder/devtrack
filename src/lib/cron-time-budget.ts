/**
 * How long a scheduled job may work before it saves its cursor and returns.
 *
 * Netlify stops synchronous functions after 60 seconds and Vercel Hobby
 * allows 300, so jobs stop at 45 seconds and leave the rest for the next
 * call. A job killed mid-run would keep its lease for 5 minutes and skip the
 * calls in between, so the margin matters more than the extra rows.
 */
export const CRON_TIME_BUDGET_MS = 45_000;
