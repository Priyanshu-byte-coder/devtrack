

export interface SyncCheckpoint {
  /** GraphQL cursor of the last page already processed, null on first sync. */
  cursor: string | null;
  /** ETag of the last response, sent back as If-None-Match. */
  etag: string | null;
  /** ISO timestamp of the last successful sync, null on first sync. */
  lastSyncedAt: string | null;
}

export const emptyCheckpoint: SyncCheckpoint = {
  cursor: null,
  etag: null,
  lastSyncedAt: null,
};

export interface SyncPage<T> {
  items: T[];
  /** Cursor to resume after this page, null when there are no more pages. */
  nextCursor: string | null;
  etag: string | null;
  /** True when GitHub answered 304 Not Modified. */
  notModified: boolean;
  rateLimit: RateLimitState;
}

export interface RateLimitState {
  remaining: number | null;
  /** Unix seconds when the rate-limit window resets. */
  resetAt: number | null;
}

export type PageFetcher<T> = (request: {
  cursor: string | null;
  etag: string | null;
}) => Promise<SyncPage<T>>;

export interface SyncResult<T> {
  items: T[];
  checkpoint: SyncCheckpoint;
  /** Pages actually fetched in this run. */
  pages: number;
  /** True when the run stopped early because the rate limit ran low. */
  stoppedForRateLimit: boolean;
}

/** Stop starting new pages when fewer than this many calls remain. */
export const RATE_LIMIT_FLOOR = 5;

/**
 * How long to wait before the next call, in milliseconds.
 *
 * Exponential backoff with full jitter: the wait doubles per attempt and a
 * random share of it is actually slept, so many workers do not retry in
 * lockstep. When the rate-limit window is nearly empty, the wait stretches
 * to the reset time instead, because retrying before the reset only burns
 * the calls that are left.
 */
export function backoffMs(
  attempt: number,
  rateLimit: RateLimitState,
  now: number = Date.now(),
  random: () => number = Math.random
): number {
  if (
    rateLimit.remaining !== null &&
    rateLimit.remaining <= RATE_LIMIT_FLOOR &&
    rateLimit.resetAt !== null
  ) {
    const untilReset = rateLimit.resetAt * 1000 - now;
    if (untilReset > 0) return untilReset;
  }
  const ceiling = Math.min(30_000, 500 * 2 ** attempt);
  return Math.floor(random() * ceiling);
}

/**
 * Run one incremental sync.
 *
 * Pages are fetched from the checkpoint cursor until GitHub says there are
 * no more, answers 304, or the rate limit runs low. The returned checkpoint
 * always points at the last page that was fully processed, so an
 * interrupted run resumes where it stopped instead of starting over or
 * skipping events.
 */
export async function incrementalSync<T>(
  checkpoint: SyncCheckpoint,
  fetchPage: PageFetcher<T>,
  now: () => Date = () => new Date()
): Promise<SyncResult<T>> {
  const items: T[] = [];
  let cursor = checkpoint.cursor;
  let etag = checkpoint.etag;
  let pages = 0;
  let stoppedForRateLimit = false;

  for (;;) {
    const page = await fetchPage({ cursor, etag });
    pages += 1;

    if (page.notModified) {
      // Nothing changed since the checkpoint. Keep cursor and ETag as they
      // were; only the sync time moves.
      break;
    }

    items.push(...page.items);
    if (page.etag) etag = page.etag;

    if (page.nextCursor === null) {
      cursor = null;
      break;
    }
    cursor = page.nextCursor;

    if (
      page.rateLimit.remaining !== null &&
      page.rateLimit.remaining <= RATE_LIMIT_FLOOR
    ) {
      // Leave the rest for the next run. The checkpoint already holds the
      // cursor of the next unprocessed page.
      stoppedForRateLimit = true;
      break;
    }
  }

  return {
    items,
    checkpoint: {
      cursor,
      etag,
      lastSyncedAt: now().toISOString(),
    },
    pages,
    stoppedForRateLimit,
  };
}