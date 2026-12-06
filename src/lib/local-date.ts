/**
 * Dependency-free calendar helpers for "today" values that belong to the
 * user's local clock. Kept separate from `date-utils.ts` so client components
 * can import them without pulling in date-fns.
 */

/**
 * Returns true when `value` is a real calendar date in YYYY-MM-DD form.
 * Rejects impossible dates such as 2026-02-30 and values with extra text.
 */
export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;

  const [, year, month, day] = match;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() + 1 === Number(month) &&
    date.getUTCDate() === Number(day)
  );
}

/**
 * Returns the YYYY-MM-DD calendar date immediately before `date`.
 * @throws {Error} If `date` is not a valid YYYY-MM-DD string.
 */
export function previousDateString(date: string): string {
  if (!isValidDateString(date)) {
    throw new Error("Invalid date");
  }
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Formats a Date as YYYY-MM-DD in the runtime's local timezone.
 * Use this for "today" values that belong to the user's clock rather than UTC.
 */
export function toLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
