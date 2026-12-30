/**
 * What the API said went wrong. It only speaks English, so in any other
 * language the reader gets the caller's translated message instead.
 */
export function serverMessage(
  locale: string,
  message: unknown,
  fallback: string
): string {
  return locale === "en" && typeof message === "string" && message
    ? message
    : fallback;
}
