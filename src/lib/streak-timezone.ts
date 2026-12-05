/**
 * Resolve the calendar timezone used for streak boundaries.
 *
 * A saved non-UTC preference is authoritative (for example, while travelling).
 * Browser timezone is only used when the account has no preference or still
 * has the default UTC value.
 */
export function resolveStreakTimeZone(
  savedTimeZone: string | null | undefined,
  browserTimeZone: string | null | undefined
): string {
  if (savedTimeZone && savedTimeZone !== "UTC") {
    try {
      new Intl.DateTimeFormat("en", { timeZone: savedTimeZone });
      return savedTimeZone;
    } catch {
      // Invalid legacy settings should not prevent the browser fallback.
    }
  }

  if (browserTimeZone) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: browserTimeZone });
      return browserTimeZone;
    } catch {
      throw new RangeError("Invalid browser timezone");
    }
  }

  return "UTC";
}
