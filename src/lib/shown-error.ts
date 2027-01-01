/** An error whose message was written for the reader, not by the browser. */
export class ShownError extends Error {}

/**
 * What to tell the reader. A lost connection, say, rejects with the browser's
 * own "Failed to fetch", so anything but a ShownError gives the fallback.
 */
export function shownMessage(error: unknown, fallback: string): string {
  return error instanceof ShownError ? error.message : fallback;
}
