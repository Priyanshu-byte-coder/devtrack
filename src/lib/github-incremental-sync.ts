import {
  GitHubRateLimitError,
  getGitHubRateLimitDetails,
} from "@/lib/github-rate-limit";

export interface SyncCheckpoint {
  key: string;
  cursor: string | null;
  etag: string | null;
  lastSyncedAt: string;
  itemsSynced: number;
}

export interface SyncCheckpointStore {
  get(key: string): Promise<SyncCheckpoint | null>;
  set(checkpoint: SyncCheckpoint): Promise<void>;
}

/**
 * In-memory checkpoint store suitable for tests and single-instance fallback.
 */
export class InMemorySyncCheckpointStore implements SyncCheckpointStore {
  private readonly store = new Map<string, SyncCheckpoint>();

  async get(key: string): Promise<SyncCheckpoint | null> {
    return this.store.get(key) ?? null;
  }

  async set(checkpoint: SyncCheckpoint): Promise<void> {
    this.store.set(checkpoint.key, checkpoint);
  }
}

export interface RateLimitBackoffOptions {
  /** Minimum remaining quota before proactive backoff triggers (default: 50). */
  minRemainingThreshold?: number;
  /** Base delay in ms for exponential backoff (default: 1000). */
  baseDelayMs?: number;
  /** Maximum delay in ms (default: 60000). */
  maxDelayMs?: number;
  /** Maximum retry attempts on rate-limit responses (default: 3). */
  maxRetries?: number;
  /** Optional custom sleep function (useful for deterministic tests). */
  sleep?: (ms: number) => Promise<void>;
  /** Optional random function returning [0, 1) for jitter. */
  random?: () => number;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Computes exponential backoff with full jitter.
 */
export function computeBackoffDelayMs(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  random: () => number = Math.random
): number {
  const exp = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
  return Math.floor(random() * exp);
}

/**
 * Extracts X-RateLimit-Remaining from response headers, or null if absent.
 */
export function parseRemainingQuota(headers: Headers): number | null {
  const raw = headers.get("x-ratelimit-remaining");
  if (raw === null) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface IncrementalGraphQLSyncOptions<TPage> {
  /** Unique checkpoint key, e.g. `user:${login}:repo:${owner}/${name}`. */
  checkpointKey: string;
  /** Checkpoint persistence store. */
  store: SyncCheckpointStore;
  /** GitHub OAuth / installation token. */
  token: string;
  /** GraphQL query string accepting `$cursor: String` and optional `$since: DateTime`. */
  query: string;
  /** Additional static GraphQL variables. */
  variables?: Record<string, unknown>;
  /** Extracts page items, next cursor, and hasNextPage from the GraphQL `data` payload. */
  extractPage: (data: unknown) => {
    items: TPage[];
    endCursor: string | null;
    hasNextPage: boolean;
  };
  /** Maximum pages to fetch in one sync run (default: 10). */
  maxPages?: number;
  /** Rate-limit backoff configuration. */
  backoff?: RateLimitBackoffOptions;
  /** Optional fetch implementation (defaults to global `fetch`). */
  fetchFn?: typeof fetch;
}

export interface IncrementalSyncResult<TPage> {
  items: TPage[];
  notModified: boolean;
  checkpoint: SyncCheckpoint;
  pagesFetched: number;
  rateLimitRemaining: number | null;
}

const GITHUB_GRAPHQL_URL = "https://api.github.com/graphql";

/**
 * Executes an incremental GitHub GraphQL sync with:
 * - Stored cursor resumption (`after` cursor)
 * - Conditional `If-None-Match` ETag caching (`304 Not Modified` short-circuit)
 * - Exponential backoff with jitter on rate-limit responses and low remaining quota
 */
export async function runIncrementalGraphQLSync<TPage>(
  options: IncrementalGraphQLSyncOptions<TPage>
): Promise<IncrementalSyncResult<TPage>> {
  const {
    checkpointKey,
    store,
    token,
    query,
    variables = {},
    extractPage,
    maxPages = 10,
    backoff = {},
    fetchFn = fetch,
  } = options;

  const {
    minRemainingThreshold = 50,
    baseDelayMs = 1000,
    maxDelayMs = 60_000,
    maxRetries = 3,
    sleep = defaultSleep,
    random = Math.random,
  } = backoff;

  const existing = await store.get(checkpointKey);
  let cursor: string | null = existing?.cursor ?? null;
  let latestEtag: string | null = existing?.etag ?? null;
  const collected: TPage[] = [];
  let pagesFetched = 0;
  let rateLimitRemaining: number | null = null;
  let notModified = false;

  for (let page = 0; page < maxPages; page++) {
    let attempt = 0;
    let response: Response | null = null;

    while (attempt <= maxRetries) {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/vnd.github+json",
      };

      // Send ETag on the first page request when we have a stored ETag.
      if (page === 0 && latestEtag) {
        headers["If-None-Match"] = latestEtag;
      }

      response = await fetchFn(GITHUB_GRAPHQL_URL, {
        method: "POST",
        headers,
        body: JSON.stringify({
          query,
          variables: {
            ...variables,
            cursor,
          },
        }),
      });

      const remaining = parseRemainingQuota(response.headers);
      if (remaining !== null) {
        rateLimitRemaining = remaining;
      }

      const rateLimitDetails = getGitHubRateLimitDetails(response);
      if (rateLimitDetails) {
        if (attempt >= maxRetries) {
          throw new GitHubRateLimitError(rateLimitDetails);
        }
        const delayMs = computeBackoffDelayMs(
          attempt,
          baseDelayMs,
          maxDelayMs,
          random
        );
        await sleep(delayMs);
        attempt++;
        continue;
      }

      break;
    }

    if (!response) {
      break;
    }

    if (response.status === 304) {
      notModified = true;
      break;
    }

    if (!response.ok) {
      throw new Error(`GitHub GraphQL sync failed with status ${response.status}`);
    }

    const responseEtag = response.headers.get("etag");
    if (page === 0 && responseEtag) {
      latestEtag = responseEtag;
    }

    const json = (await response.json()) as {
      data?: unknown;
      errors?: Array<{ message: string }>;
    };

    if (json.errors?.length) {
      throw new Error(
        `GitHub GraphQL error: ${json.errors.map((e) => e.message).join("; ")}`
      );
    }

    pagesFetched++;
    const extracted = extractPage(json.data);
    collected.push(...extracted.items);

    if (extracted.endCursor) {
      cursor = extracted.endCursor;
    }

    if (!extracted.hasNextPage) {
      break;
    }

    // Proactive backoff when approaching rate-limit threshold before next page.
    if (
      rateLimitRemaining !== null &&
      rateLimitRemaining < minRemainingThreshold
    ) {
      const delayMs = computeBackoffDelayMs(0, baseDelayMs, maxDelayMs, random);
      await sleep(delayMs);
    }
  }

  const checkpoint: SyncCheckpoint = {
    key: checkpointKey,
    cursor,
    etag: latestEtag,
    lastSyncedAt: new Date().toISOString(),
    itemsSynced: (existing?.itemsSynced ?? 0) + collected.length,
  };

  await store.set(checkpoint);

  return {
    items: collected,
    notModified,
    checkpoint,
    pagesFetched,
    rateLimitRemaining,
  };
}
