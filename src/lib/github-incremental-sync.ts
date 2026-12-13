import "server-only";
import { logError } from "@/lib/error-handler";
import { githubRequest } from "@/lib/github-request";
import {
  type BackoffOptions,
  type RateLimitHeadersInfo,
  type SyncClock,
  type SyncErrorClassification,
  GitHubSyncError,
  classifyGitHubGraphQLErrors,
  computeBackoffDelayMs,
  executeWithRateLimitBackoff,
  parseRateLimitHeaders,
  sanitizeSyncErrorMessage,
} from "@/lib/github-sync-backoff";
import { conditionalGitHubGet } from "@/lib/github-conditional-fetch";
import {
  type SyncCheckpointRecord,
  type SyncCheckpointStore,
  type SyncScope,
  type SyncStatus,
  type SyncedCommitInput,
  defaultSyncCheckpointStore,
} from "@/lib/github-sync-store";

const GITHUB_API = "https://api.github.com";
const GITHUB_GRAPHQL_URL = "https://api.github.com/graphql";
const DEFAULT_LOOKBACK_DAYS = 365;
const DEFAULT_LEASE_SECONDS = 120;
const RELEASE_RETRY_DELAY_MS = 25;
const MAX_UNEXPECTED_ERROR_RETRIES = 3;
const BASE_UNEXPECTED_BACKOFF_MS = 30_000;
const MAX_UNEXPECTED_BACKOFF_MS = 15 * 60_000;
/**
 * Default overlap window subtracted from the persisted `since_timestamp` watermark
 * when starting a fresh incremental scan. This captures commits authored earlier
 * (e.g. on feature branches or offline work) that are merged or pushed after the
 * previous sync, while `github_synced_commits` SHA uniqueness avoids duplicates
 * without rescanning the full 365-day history.
 */
export const DEFAULT_SINCE_OVERLAP_MS = 7 * 86_400_000;

export type SyncFetchFn = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export interface IncrementalGraphQLPage<TItem> {
  items: TItem[];
  endCursor: string | null;
  hasNextPage: boolean;
  newestTimestamp?: string | null;
}

export interface IncrementalGraphQLSyncOptions<TItem> {
  scope: SyncScope;
  store: SyncCheckpointStore;
  token: string;
  query: string;
  variables?: Record<string, unknown>;
  extractPage: (data: unknown) => IncrementalGraphQLPage<TItem>;
  /**
   * Persist extracted items before advancing checkpoint. Must throw on failure
   * so the checkpoint cursor is never advanced past unprocessed data.
   */
  persistPage: (context: {
    items: TItem[];
    cursor: string | null;
    sinceTimestamp: string | null;
    leaseToken: string;
    rateLimit: RateLimitHeadersInfo;
  }) => Promise<number>;
  defaultSinceDays?: number;
  /**
   * Lookback overlap subtracted from persisted `sinceTimestamp` on a fresh window
   * (default: 7 days) so older-authored commits merged/pushed later are not missed.
   */
  sinceOverlapMs?: number;
  maxPages?: number;
  leaseSeconds?: number;
  timeBudgetMs?: number;
  backoff?: BackoffOptions;
  fetchFn?: SyncFetchFn;
  leaseTokenFactory?: () => string;
}

export interface IncrementalGraphQLSyncResult<TItem> {
  status: "completed" | "partial" | "already_syncing";
  items: TItem[];
  insertedCount: number;
  pagesFetched: number;
  checkpoint: SyncCheckpointRecord;
  rateLimit: RateLimitHeadersInfo;
}

const DEFAULT_CLOCK: SyncClock = { now: () => Date.now() };
const DEFAULT_SLEEP = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function maxIsoTimestamp(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

function normalizeOverlapMs(value: number | undefined): number {
  if (value === undefined) return DEFAULT_SINCE_OVERLAP_MS;
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

const SCAN_CURSOR_PREFIX = "dt_scan_v1:";

interface EncodedScanCursor {
  cursor: string;
  since: string;
}

function decodeScanCursor(raw: string | null): {
  cursor: string | null;
  scanSince: string | null;
} {
  if (!raw) return { cursor: null, scanSince: null };
  if (raw.startsWith(SCAN_CURSOR_PREFIX)) {
    try {
      const parsed = JSON.parse(
        raw.slice(SCAN_CURSOR_PREFIX.length)
      ) as Partial<EncodedScanCursor>;
      if (typeof parsed.cursor === "string" && parsed.cursor.length > 0) {
        const scanSince =
          typeof parsed.since === "string" &&
          Number.isFinite(Date.parse(parsed.since))
            ? parsed.since
            : null;
        return { cursor: parsed.cursor, scanSince };
      }
    } catch {
      return { cursor: null, scanSince: null };
    }
    return { cursor: null, scanSince: null };
  }
  return { cursor: raw, scanSince: null };
}

function encodeScanCursor(
  rawCursor: string | null,
  scanSince: string,
  includeScanWindow: boolean
): string | null {
  if (!rawCursor) return null;
  if (!includeScanWindow) return rawCursor;
  return `${SCAN_CURSOR_PREFIX}${JSON.stringify({
    cursor: rawCursor,
    since: scanSince,
  })}`;
}

async function parseGraphQLJsonResponse<
  TJson extends {
    data?: unknown;
    errors?: Array<{ type?: string; message?: string }>;
  },
>(
  res: Response,
  headersInfo: RateLimitHeadersInfo
): Promise<{ json: TJson } | { invalidJson: SyncErrorClassification }> {
  const text = await res.text();
  try {
    const json = (text ? JSON.parse(text) : {}) as TJson;
    return { json };
  } catch {
    return {
      invalidJson: {
        category: "permanent_error",
        retryable: false,
        statusCode: res.status,
        code: "GITHUB_INVALID_JSON",
        message: "GitHub GraphQL endpoint returned invalid JSON.",
        rateLimit: headersInfo,
      },
    };
  }
}

async function safeReleaseLease(
  store: SyncCheckpointStore,
  payload: Parameters<SyncCheckpointStore["releaseLease"]>[0],
  operation: string,
  sleepFn: (ms: number) => Promise<void> = DEFAULT_SLEEP
): Promise<{ released: boolean; checkpoint?: SyncCheckpointRecord }> {
  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await store.releaseLease(payload);
      if (!res.released) {
        // Lease ownership was lost or expired; never retry or force-release
        // so another worker's active lease/checkpoint cannot be overwritten.
        logError(new Error("Lease was no longer held during release"), {
          endpoint: "github-incremental-sync",
          operation,
          userId: payload.scope.userId,
          additionalContext: {
            repoFullName: payload.scope.repoFullName,
            released: false,
            reason: "lease_not_held",
          },
        });
        return { released: false, checkpoint: res.checkpoint };
      }
      return res;
    } catch (releaseErr) {
      if (attempt < maxAttempts) {
        await sleepFn(RELEASE_RETRY_DELAY_MS).catch(() => {});
        continue;
      }
      logError(new Error(sanitizeSyncErrorMessage(releaseErr)), {
        endpoint: "github-incremental-sync",
        operation,
        userId: payload.scope.userId,
        additionalContext: {
          repoFullName: payload.scope.repoFullName,
          released: false,
          attempts: attempt,
        },
      });
      return { released: false };
    }
  }
  return { released: false };
}

/**
 * Executes a cursor-paginated GitHub GraphQL incremental sync with:
 * - Concurrency-safe lease acquisition and guaranteed lease release
 * - Persistent cursor + `since_timestamp` watermark resumption
 * - Per-page transactional checkpoint updates ONLY after item persistence succeeds
 * - Rate-limit-aware exponential backoff with bounded jitter
 */
export async function runIncrementalGraphQLSync<TItem>(
  options: IncrementalGraphQLSyncOptions<TItem>
): Promise<IncrementalGraphQLSyncResult<TItem>> {
  const {
    scope,
    store,
    token,
    query,
    variables = {},
    extractPage,
    persistPage,
    defaultSinceDays = DEFAULT_LOOKBACK_DAYS,
    sinceOverlapMs = DEFAULT_SINCE_OVERLAP_MS,
    maxPages = 10,
    leaseSeconds = DEFAULT_LEASE_SECONDS,
    timeBudgetMs,
    backoff = {},
    fetchFn = githubRequest,
    leaseTokenFactory = () => crypto.randomUUID(),
  } = options;

  const clock = backoff.clock ?? DEFAULT_CLOCK;
  const random = backoff.random ?? Math.random;
  const sleep = backoff.sleep ?? DEFAULT_SLEEP;
  const minRemainingThreshold = backoff.minRemainingThreshold ?? 25;
  const baseDelayMs = backoff.baseDelayMs ?? 1_000;
  const maxDelayMs = backoff.maxDelayMs ?? 30_000;
  const minJitterRatio = backoff.minJitterRatio ?? 0.5;

  const leaseToken = leaseTokenFactory();
  const lease = await store.acquireLease(scope, leaseToken, leaseSeconds);

  if (!lease.acquired) {
    return {
      status: "already_syncing",
      items: [],
      insertedCount: 0,
      pagesFetched: 0,
      checkpoint: lease.checkpoint,
      rateLimit: {
        remaining: lease.checkpoint.rateLimitRemaining,
        resetAtEpoch: lease.checkpoint.rateLimitResetAt
          ? Math.ceil(Date.parse(lease.checkpoint.rateLimitResetAt) / 1000)
          : null,
        resetAt: lease.checkpoint.rateLimitResetAt
          ? new Date(lease.checkpoint.rateLimitResetAt)
          : null,
        retryAfterSeconds: null,
      },
    };
  }

  const startedAt = clock.now();
  let checkpoint = lease.checkpoint;
  const decodedCursor = decodeScanCursor(checkpoint.cursor);
  let cursor = decodedCursor.cursor;
  const safeOverlapMs = normalizeOverlapMs(sinceOverlapMs);
  const watermarkTimestamp =
    checkpoint.sinceTimestamp ??
    new Date(clock.now() - defaultSinceDays * 86_400_000).toISOString();
  const parsedWatermarkMs = Date.parse(watermarkTimestamp);
  // Preserve active scan lower bound (`scanSinceTimestamp`) across multi-page resumes while
  // keeping persisted `checkpoint.sinceTimestamp` as the monotonic high watermark.
  const scanSinceTimestamp =
    decodedCursor.scanSince ??
    (cursor === null &&
    checkpoint.sinceTimestamp !== null &&
    safeOverlapMs > 0 &&
    Number.isFinite(parsedWatermarkMs)
      ? new Date(Math.max(0, parsedWatermarkMs - safeOverlapMs)).toISOString()
      : watermarkTimestamp);
  const encodeWindowInCursor = scanSinceTimestamp !== watermarkTimestamp;

  let newestSeenTimestamp: string | null = watermarkTimestamp;
  const collected: TItem[] = [];
  let insertedCount = 0;
  let pagesFetched = 0;
  let completedWindow = false;
  let lastRateLimit: RateLimitHeadersInfo = {
    remaining: checkpoint.rateLimitRemaining,
    resetAtEpoch: checkpoint.rateLimitResetAt
      ? Math.ceil(Date.parse(checkpoint.rateLimitResetAt) / 1000)
      : null,
    resetAt: checkpoint.rateLimitResetAt
      ? new Date(checkpoint.rateLimitResetAt)
      : null,
    retryAfterSeconds: null,
  };

  let releasePayload: Parameters<SyncCheckpointStore["releaseLease"]>[0] = {
    scope,
    leaseToken,
    status: "idle",
    cursor: encodeScanCursor(cursor, scanSinceTimestamp, encodeWindowInCursor),
    sinceTimestamp: encodeWindowInCursor
      ? watermarkTimestamp
      : scanSinceTimestamp,
  };

  try {
    for (let page = 0; page < maxPages; page++) {
      if (
        timeBudgetMs !== undefined &&
        page > 0 &&
        clock.now() - startedAt >= timeBudgetMs
      ) {
        break;
      }

      const { value: extracted, rateLimit } = await executeWithRateLimitBackoff<
        IncrementalGraphQLPage<TItem>
      >(async () => {
        const response = await fetchFn(GITHUB_GRAPHQL_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Accept: "application/vnd.github+json",
          },
          body: JSON.stringify({
            query,
            variables: {
              ...variables,
              cursor,
              since: scanSinceTimestamp,
            },
          }),
          cache: "no-store",
          signal: backoff.signal,
        });

        return {
          response,
          parseSuccess: async (res) => {
            const headersInfo = parseRateLimitHeaders(res.headers, clock.now());
            const parsedBody = await parseGraphQLJsonResponse<{
              data?: unknown;
              errors?: Array<{ type?: string; message?: string }>;
            }>(res, headersInfo);
            if ("invalidJson" in parsedBody) {
              return { permanentError: parsedBody.invalidJson };
            }
            const { json } = parsedBody;

            if (json.errors?.length) {
              const classified = classifyGitHubGraphQLErrors(
                json.errors,
                res.headers,
                clock.now()
              );
              if (classified.retryable) {
                return { retryableError: classified };
              }
              if (!json.data) {
                return { permanentError: classified };
              }
            }

            if (json.data === undefined || json.data === null) {
              return {
                permanentError: {
                  category: "permanent_error",
                  retryable: false,
                  statusCode: res.status,
                  code: "GITHUB_EMPTY_GRAPHQL_DATA",
                  message: "GitHub GraphQL response contained no data.",
                  rateLimit: headersInfo,
                },
              };
            }

            return { value: extractPage(json.data) };
          },
        };
      }, backoff);

      lastRateLimit = rateLimit;
      pagesFetched++;

      const nextCursor =
        extracted.hasNextPage &&
        extracted.endCursor &&
        extracted.endCursor !== cursor
          ? extracted.endCursor
          : null;

      const nextNewestTimestamp = extracted.newestTimestamp
        ? maxIsoTimestamp(newestSeenTimestamp, extracted.newestTimestamp)
        : newestSeenTimestamp;
      const persistedCursor = encodeScanCursor(
        nextCursor,
        scanSinceTimestamp,
        encodeWindowInCursor
      );
      const persistedWatermark = encodeWindowInCursor
        ? (maxIsoTimestamp(watermarkTimestamp, nextNewestTimestamp) ??
          watermarkTimestamp)
        : scanSinceTimestamp;

      const newlyInserted = await persistPage({
        items: extracted.items,
        cursor: persistedCursor,
        sinceTimestamp: persistedWatermark,
        leaseToken,
        rateLimit,
      });

      newestSeenTimestamp = nextNewestTimestamp;

      insertedCount += newlyInserted;
      collected.push(...extracted.items);
      cursor = nextCursor;

      if (!extracted.hasNextPage || !nextCursor) {
        completedWindow = !extracted.hasNextPage || !extracted.endCursor;
        break;
      }

      if (
        rateLimit.remaining !== null &&
        rateLimit.remaining < minRemainingThreshold
      ) {
        const delayMs = computeBackoffDelayMs(
          0,
          baseDelayMs,
          maxDelayMs,
          random,
          minJitterRatio
        );
        const maxWait = backoff.maxInlineWaitMs ?? 15_000;
        if (delayMs <= maxWait) {
          await sleep(delayMs);
        } else {
          break;
        }
      }
    }

    const syncedAtIso = new Date(clock.now()).toISOString();
    const monotonicWatermark =
      maxIsoTimestamp(newestSeenTimestamp, watermarkTimestamp) ?? syncedAtIso;
    const nextSince = completedWindow
      ? monotonicWatermark
      : encodeWindowInCursor
        ? monotonicWatermark
        : scanSinceTimestamp;
    const finalCursor = completedWindow
      ? null
      : encodeScanCursor(cursor, scanSinceTimestamp, encodeWindowInCursor);

    releasePayload = {
      scope,
      leaseToken,
      status: completedWindow ? "completed" : "idle",
      cursor: finalCursor,
      clearCursor: completedWindow,
      sinceTimestamp: nextSince,
      retryCount: 0,
      nextRetryAt: null,
      lastError: null,
      lastErrorCode: null,
      rateLimitRemaining: lastRateLimit.remaining,
      rateLimitResetAt: lastRateLimit.resetAt?.toISOString() ?? null,
      lastSyncedAt: completedWindow ? syncedAtIso : null,
    };

    const released = await safeReleaseLease(
      store,
      releasePayload,
      "releaseRepoLeaseOnComplete",
      sleep
    );
    checkpoint = released.checkpoint ?? {
      ...checkpoint,
      status: releasePayload.status,
      cursor: releasePayload.clearCursor
        ? null
        : (releasePayload.cursor ?? checkpoint.cursor),
      sinceTimestamp:
        releasePayload.sinceTimestamp ?? checkpoint.sinceTimestamp,
      lastSyncedAt: releasePayload.lastSyncedAt ?? checkpoint.lastSyncedAt,
    };

    return {
      status: completedWindow ? "completed" : "partial",
      items: collected,
      insertedCount,
      pagesFetched,
      checkpoint,
      rateLimit: lastRateLimit,
    };
  } catch (error) {
    const syncError = error instanceof GitHubSyncError ? error : null;
    const isRateLimited =
      syncError?.category === "primary_rate_limit" ||
      syncError?.category === "secondary_rate_limit";

    const nextRetryCount = checkpoint.retryCount + 1;
    let computedNextRetryAt: string | null = null;
    if (syncError) {
      if (syncError.retryable) {
        computedNextRetryAt =
          syncError.nextRetryAt?.toISOString() ??
          syncError.rateLimit.resetAt?.toISOString() ??
          null;
      }
    } else if (nextRetryCount <= MAX_UNEXPECTED_ERROR_RETRIES) {
      const unexpectedDelayMs = Math.min(
        MAX_UNEXPECTED_BACKOFF_MS,
        BASE_UNEXPECTED_BACKOFF_MS * 2 ** Math.max(0, checkpoint.retryCount)
      );
      computedNextRetryAt = new Date(
        clock.now() + unexpectedDelayMs
      ).toISOString();
    }

    const effectiveRateLimit = syncError?.rateLimit ?? lastRateLimit;

    releasePayload = {
      scope,
      leaseToken,
      status: isRateLimited ? "rate_limited" : "error",
      cursor: encodeScanCursor(
        cursor,
        scanSinceTimestamp,
        encodeWindowInCursor
      ),
      sinceTimestamp: encodeWindowInCursor
        ? (maxIsoTimestamp(newestSeenTimestamp, watermarkTimestamp) ??
          watermarkTimestamp)
        : scanSinceTimestamp,
      retryCount: nextRetryCount,
      nextRetryAt: computedNextRetryAt,
      lastError: sanitizeSyncErrorMessage(error),
      lastErrorCode: syncError?.code ?? "SYNC_FAILED",
      rateLimitRemaining: effectiveRateLimit.remaining,
      rateLimitResetAt: effectiveRateLimit.resetAt?.toISOString() ?? null,
    };

    await safeReleaseLease(store, releasePayload, "releaseRepoLease", sleep);

    throw error;
  }
}

// ─── Repository Discovery & Commit Sync ─────────────────────────────────────

export const USER_IDENTITY_AND_REPOS_QUERY = `
  query SyncDiscovery($login: String!, $since: DateTime!) {
    user(login: $login) {
      id
      contributionsCollection(from: $since) {
        commitContributionsByRepository(maxRepositories: 100) {
          repository {
            nameWithOwner
            url
            description
            pushedAt
          }
        }
      }
    }
  }
`;

export const REPO_COMMIT_HISTORY_QUERY = `
  query SyncRepoCommitHistory(
    $owner: String!
    $name: String!
    $since: GitTimestamp!
    $authorId: ID!
    $cursor: String
  ) {
    repository(owner: $owner, name: $name) {
      nameWithOwner
      url
      description
      defaultBranchRef {
        target {
          ... on Commit {
            history(first: 100, since: $since, author: { id: $authorId }, after: $cursor) {
              pageInfo {
                hasNextPage
                endCursor
              }
              nodes {
                oid
                messageHeadline
                url
                authoredDate
              }
            }
          }
        }
      }
    }
  }
`;

interface RestRepoItem {
  full_name: string;
  html_url: string;
  description: string | null;
  pushed_at: string | null;
}

interface RepoHistoryPayload {
  repository: {
    nameWithOwner: string;
    url: string;
    description: string | null;
    defaultBranchRef: {
      target: {
        history?: {
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
          nodes: Array<{
            oid: string;
            messageHeadline: string;
            url: string;
            authoredDate: string;
          }>;
        };
      } | null;
    } | null;
  } | null;
}

export interface UserRepoSyncOptions {
  userId: string;
  githubAccountId: string;
  githubLogin: string;
  token: string;
  store?: SyncCheckpointStore;
  maxRepos?: number;
  maxPagesPerRepo?: number;
  timeBudgetMs?: number;
  sinceOverlapMs?: number;
  backoff?: BackoffOptions;
  fetchFn?: SyncFetchFn;
  leaseTokenFactory?: () => string;
}

interface PendingDiscoveryRepo {
  fullName: string;
  url: string;
  description: string | null;
  pushedAt: string | null;
}

function parsePendingDiscoveryCursor(
  raw: string | null
): PendingDiscoveryRepo[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingDiscoveryRepo =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as PendingDiscoveryRepo).fullName === "string" &&
        (item as PendingDiscoveryRepo).fullName.includes("/")
    );
  } catch {
    return [];
  }
}

function isFatalSyncError(err: GitHubSyncError | null): boolean {
  return (
    err?.category === "auth_error" ||
    err?.category === "primary_rate_limit" ||
    err?.category === "secondary_rate_limit"
  );
}

function isPermanentRepoErrorCheckpoint(cp: SyncCheckpointRecord): boolean {
  if (cp.status !== "error" || cp.nextRetryAt !== null) return false;
  if (
    cp.lastErrorCode === "SYNC_FAILED" &&
    cp.retryCount > MAX_UNEXPECTED_ERROR_RETRIES
  ) {
    return true;
  }
  const code = cp.lastErrorCode ?? "";
  if (!code || code === "SYNC_FAILED" || code === "NETWORK_ERROR") {
    return false;
  }
  if (code.startsWith("GITHUB_HTTP_5")) return false;
  if (code.includes("RATE_LIMIT") || code === "GITHUB_AUTH_ERROR") return false;
  return true;
}

export interface UserRepoSyncResult {
  notModified: boolean;
  reposChecked: number;
  reposSynced: number;
  reposSkipped?: number;
  reposFailed?: number;
  reposPending?: number;
  commitsInserted: number;
  partial: boolean;
  alreadySyncing: boolean;
  rateLimit: RateLimitHeadersInfo;
  errors: Array<{ repo: string; code: string; message: string }>;
}

/**
 * Runs an incremental sync for a user's GitHub account:
 * 1. Conditionally fetches `/user/repos` using ETag/`If-None-Match` (`304 Not Modified` short-circuit).
 * 2. Discovers contributed repos via GraphQL `contributionsCollection` since the oldest active checkpoint.
 * 3. Incrementally pages each repository's commit history via GraphQL cursors & `since_timestamp`.
 */
export async function syncUserGitHubIncremental(
  options: UserRepoSyncOptions
): Promise<UserRepoSyncResult> {
  const {
    userId,
    githubAccountId,
    githubLogin,
    token,
    store = defaultSyncCheckpointStore,
    maxRepos = 15,
    maxPagesPerRepo = 5,
    timeBudgetMs = 18_000,
    sinceOverlapMs = DEFAULT_SINCE_OVERLAP_MS,
    backoff = {},
    fetchFn = githubRequest,
    leaseTokenFactory = () => crypto.randomUUID(),
  } = options;

  const clock = backoff.clock ?? DEFAULT_CLOCK;
  const sleep = backoff.sleep ?? DEFAULT_SLEEP;
  const startedAt = clock.now();

  const discoveryScope: SyncScope = {
    userId,
    githubAccountId,
    repoFullName: "__repositories__",
    resourceType: "repositories",
  };

  const discoveryLeaseToken = leaseTokenFactory();
  const discoveryLease = await store.acquireLease(
    discoveryScope,
    discoveryLeaseToken,
    DEFAULT_LEASE_SECONDS
  );

  if (!discoveryLease.acquired) {
    return {
      notModified: false,
      reposChecked: 0,
      reposSynced: 0,
      commitsInserted: 0,
      partial: false,
      alreadySyncing: true,
      rateLimit: {
        remaining: discoveryLease.checkpoint.rateLimitRemaining,
        resetAtEpoch: null,
        resetAt: null,
        retryAfterSeconds: null,
      },
      errors: [],
    };
  }

  let latestRateLimit: RateLimitHeadersInfo = {
    remaining: discoveryLease.checkpoint.rateLimitRemaining,
    resetAtEpoch: null,
    resetAt: null,
    retryAfterSeconds: null,
  };

  const repoMeta = new Map<
    string,
    { url: string; description: string | null; pushedAt: string | null }
  >();
  const pendingFromPrevious = parsePendingDiscoveryCursor(
    discoveryLease.checkpoint.cursor
  );
  const pendingFullNames = new Set(pendingFromPrevious.map((r) => r.fullName));
  for (const pending of pendingFromPrevious) {
    repoMeta.set(pending.fullName, {
      url: pending.url,
      description: pending.description,
      pushedAt: pending.pushedAt,
    });
  }
  let notModified = false;
  let discoveryReleased = false;

  try {
    const restResult = await conditionalGitHubGet<RestRepoItem[]>({
      url: `${GITHUB_API}/user/repos?visibility=all&sort=pushed&direction=desc&per_page=100`,
      token,
      etag: discoveryLease.checkpoint.etag,
      lastModified: discoveryLease.checkpoint.lastModified,
      backoff,
      fetchFn,
    });

    latestRateLimit = restResult.rateLimit;
    notModified = restResult.notModified;

    if (!restResult.notModified && Array.isArray(restResult.data)) {
      for (const repo of restResult.data) {
        if (!repo.full_name) continue;
        repoMeta.set(repo.full_name, {
          url: repo.html_url ?? `https://github.com/${repo.full_name}`,
          description: repo.description ?? null,
          pushedAt: repo.pushed_at ?? null,
        });
      }
    }

    const safeOverlapMs = normalizeOverlapMs(sinceOverlapMs);
    const discoveryWatermark =
      discoveryLease.checkpoint.sinceTimestamp ??
      new Date(clock.now() - DEFAULT_LOOKBACK_DAYS * 86_400_000).toISOString();
    const parsedDiscoveryWatermarkMs = Date.parse(discoveryWatermark);
    const discoverySinceIso =
      discoveryLease.checkpoint.sinceTimestamp &&
      safeOverlapMs > 0 &&
      Number.isFinite(parsedDiscoveryWatermarkMs)
        ? new Date(
            Math.max(0, parsedDiscoveryWatermarkMs - safeOverlapMs)
          ).toISOString()
        : discoveryWatermark;

    const { value: discoveryGraphQL, rateLimit: gqlLimit } =
      await executeWithRateLimitBackoff<{
        authorId: string;
        contributedRepos: Array<{
          nameWithOwner: string;
          url: string;
          description: string | null;
          pushedAt: string | null;
        }>;
      }>(async () => {
        const response = await fetchFn(GITHUB_GRAPHQL_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Accept: "application/vnd.github+json",
          },
          body: JSON.stringify({
            query: USER_IDENTITY_AND_REPOS_QUERY,
            variables: {
              login: githubLogin.toLowerCase(),
              since: discoverySinceIso,
            },
          }),
          cache: "no-store",
          signal: backoff.signal,
        });

        return {
          response,
          parseSuccess: async (res) => {
            const headersInfo = parseRateLimitHeaders(res.headers, clock.now());
            const parsedBody = await parseGraphQLJsonResponse<{
              data?: {
                user?: {
                  id: string;
                  contributionsCollection?: {
                    commitContributionsByRepository?: Array<{
                      repository: {
                        nameWithOwner: string;
                        url: string;
                        description: string | null;
                        pushedAt: string | null;
                      };
                    }>;
                  };
                } | null;
              };
              errors?: Array<{ type?: string; message?: string }>;
            }>(res, headersInfo);
            if ("invalidJson" in parsedBody) {
              return { permanentError: parsedBody.invalidJson };
            }
            const { json } = parsedBody;

            if (json.errors?.length) {
              const classified = classifyGitHubGraphQLErrors(
                json.errors,
                res.headers,
                clock.now()
              );
              if (classified.retryable) return { retryableError: classified };
              if (!json.data?.user) return { permanentError: classified };
            }

            if (!json.data?.user?.id) {
              return {
                permanentError: {
                  category: "permanent_error",
                  retryable: false,
                  statusCode: res.status,
                  code: "GITHUB_USER_NOT_FOUND",
                  message: "GitHub user profile could not be resolved.",
                  rateLimit: headersInfo,
                },
              };
            }

            const contributedRepos = (
              json.data.user.contributionsCollection
                ?.commitContributionsByRepository ?? []
            ).map((entry) => entry.repository);

            return {
              value: {
                authorId: json.data.user.id,
                contributedRepos,
              },
            };
          },
        };
      }, backoff);

    latestRateLimit = gqlLimit;

    for (const repo of discoveryGraphQL.contributedRepos) {
      if (!repo.nameWithOwner) continue;
      repoMeta.set(repo.nameWithOwner, {
        url: repo.url,
        description: repo.description ?? null,
        pushedAt: repo.pushedAt ?? null,
      });
    }

    const existingCheckpoints = await store.listUserCheckpoints(
      userId,
      githubAccountId
    );
    const checkpointByRepo = new Map(
      existingCheckpoints
        .filter((cp) => cp.resourceType === "commits")
        .map((cp) => [cp.repoFullName, cp])
    );

    const deferredRetryRepos: string[] = [];
    let reposSkipped = 0;
    const allEligibleEntries = Array.from(repoMeta.entries()).filter(
      ([fullName, meta]) => {
        const cp = checkpointByRepo.get(fullName);
        if (!cp) return true;
        if (cp.cursor) return true; // Resume interrupted pagination.
        if (cp.status === "rate_limited" || cp.status === "error") {
          if (cp.nextRetryAt && Date.parse(cp.nextRetryAt) > clock.now()) {
            deferredRetryRepos.push(fullName);
            return false;
          }
          if (isPermanentRepoErrorCheckpoint(cp)) {
            if (
              meta.pushedAt &&
              Number.isFinite(Date.parse(meta.pushedAt)) &&
              Date.parse(meta.pushedAt) > Date.parse(cp.updatedAt)
            ) {
              return true;
            }
            reposSkipped++;
            return false;
          }
          return true;
        }
        if (pendingFullNames.has(fullName)) return true;
        if (meta.pushedAt && cp.lastSyncedAt) {
          const pushedAfterSync =
            Date.parse(meta.pushedAt) > Date.parse(cp.lastSyncedAt);
          if (!pushedAfterSync) reposSkipped++;
          return pushedAfterSync;
        }
        return true;
      }
    );

    const candidateRepos = allEligibleEntries.slice(0, maxRepos);
    const remainingAfterSlice = allEligibleEntries
      .slice(maxRepos)
      .map(([fullName]) => fullName);
    const unfinishedFromBatch: string[] = [];

    const serializePending = (
      repoNames: string[]
    ): { serialized: string | null; count: number } => {
      const seen = new Set<string>();
      const list: PendingDiscoveryRepo[] = [];
      for (const fullName of repoNames) {
        if (seen.has(fullName)) continue;
        seen.add(fullName);
        const meta = repoMeta.get(fullName);
        if (!meta) continue;
        list.push({
          fullName,
          url: meta.url,
          description: meta.description,
          pushedAt: meta.pushedAt,
        });
      }
      return {
        serialized: list.length > 0 ? JSON.stringify(list) : null,
        count: list.length,
      };
    };

    let reposSynced = 0;
    let commitsInserted = 0;
    let partial = false;
    const errors: Array<{ repo: string; code: string; message: string }> = [];

    for (let idx = 0; idx < candidateRepos.length; idx++) {
      const [repoFullName] = candidateRepos[idx];
      const elapsed = clock.now() - startedAt;
      if (elapsed >= timeBudgetMs) {
        partial = true;
        for (let rest = idx; rest < candidateRepos.length; rest++) {
          unfinishedFromBatch.push(candidateRepos[rest][0]);
        }
        break;
      }

      const parts = repoFullName.split("/");
      if (parts.length !== 2 || !parts[0] || !parts[1]) continue;
      const [owner, name] = parts;

      try {
        const repoResult = await runIncrementalGraphQLSync<SyncedCommitInput>({
          scope: {
            userId,
            githubAccountId,
            repoFullName,
            resourceType: "commits",
          },
          store,
          token,
          query: REPO_COMMIT_HISTORY_QUERY,
          variables: {
            owner,
            name,
            authorId: discoveryGraphQL.authorId,
          },
          extractPage: (data) => {
            const payload = data as RepoHistoryPayload;
            const repo = payload.repository;
            const history = repo?.defaultBranchRef?.target?.history;
            if (!repo || !history) {
              return {
                items: [],
                endCursor: null,
                hasNextPage: false,
                newestTimestamp: null,
              };
            }

            const items: SyncedCommitInput[] = history.nodes.map((node) => ({
              sha: node.oid,
              authoredAt: node.authoredDate,
              messageHeadline: node.messageHeadline,
              htmlUrl: node.url,
              repoUrl: repo.url,
              repoDescription: repo.description,
            }));

            const newestTimestamp = items.reduce<string | null>(
              (maxTs, item) => maxIsoTimestamp(maxTs, item.authoredAt),
              null
            );

            return {
              items,
              endCursor: history.pageInfo.endCursor,
              hasNextPage: history.pageInfo.hasNextPage,
              newestTimestamp,
            };
          },
          persistPage: async ({
            items,
            cursor,
            sinceTimestamp,
            leaseToken,
            rateLimit,
          }) => {
            const commitRes = await store.commitPage({
              scope: {
                userId,
                githubAccountId,
                repoFullName,
                resourceType: "commits",
              },
              leaseToken,
              commits: items,
              cursor,
              sinceTimestamp,
              rateLimitRemaining: rateLimit.remaining,
              rateLimitResetAt: rateLimit.resetAt?.toISOString() ?? null,
            });
            if (!commitRes.committed) {
              throw new Error("Sync lease lost while persisting page");
            }
            return commitRes.inserted;
          },
          maxPages: maxPagesPerRepo,
          sinceOverlapMs: safeOverlapMs,
          timeBudgetMs: Math.max(1_000, timeBudgetMs - elapsed),
          backoff,
          fetchFn,
          leaseTokenFactory,
        });

        latestRateLimit = repoResult.rateLimit;
        commitsInserted += repoResult.insertedCount;
        if (repoResult.status === "completed") {
          reposSynced++;
        } else {
          partial = true;
          unfinishedFromBatch.push(repoFullName);
        }
      } catch (err) {
        const syncErr = err instanceof GitHubSyncError ? err : null;
        errors.push({
          repo: repoFullName,
          code: syncErr?.code ?? "SYNC_FAILED",
          message: sanitizeSyncErrorMessage(err),
        });

        if (isFatalSyncError(syncErr)) {
          for (let rest = idx; rest < candidateRepos.length; rest++) {
            unfinishedFromBatch.push(candidateRepos[rest][0]);
          }
          const { serialized: pendingCursor } = serializePending([
            ...unfinishedFromBatch,
            ...remainingAfterSlice,
            ...deferredRetryRepos,
          ]);
          const isRateLimited =
            syncErr?.category === "primary_rate_limit" ||
            syncErr?.category === "secondary_rate_limit";
          const effectiveRateLimit = syncErr?.rateLimit ?? latestRateLimit;

          discoveryReleased = true;
          await safeReleaseLease(
            store,
            {
              scope: discoveryScope,
              leaseToken: discoveryLeaseToken,
              status: isRateLimited ? "rate_limited" : "error",
              cursor: pendingCursor,
              clearCursor: pendingCursor === null,
              etag: restResult.etag,
              lastModified: restResult.lastModified,
              sinceTimestamp: null,
              retryCount: discoveryLease.checkpoint.retryCount + 1,
              nextRetryAt: syncErr?.retryable
                ? (syncErr.nextRetryAt?.toISOString() ??
                  syncErr.rateLimit.resetAt?.toISOString() ??
                  null)
                : null,
              lastError: sanitizeSyncErrorMessage(err),
              lastErrorCode: syncErr?.code ?? "SYNC_FAILED",
              rateLimitRemaining: effectiveRateLimit.remaining,
              rateLimitResetAt:
                effectiveRateLimit.resetAt?.toISOString() ?? null,
              lastSyncedAt: null,
            },
            "releaseDiscoveryLeaseOnFatal",
            sleep
          );
          throw err;
        }

        // Retain retryable GitHub errors and unexpected failures within the
        // retry budget so transient DB issues recover across 304s without looping forever.
        if (syncErr?.retryable) {
          unfinishedFromBatch.push(repoFullName);
        } else if (!syncErr) {
          const priorRetries =
            checkpointByRepo.get(repoFullName)?.retryCount ?? 0;
          if (priorRetries + 1 <= MAX_UNEXPECTED_ERROR_RETRIES) {
            unfinishedFromBatch.push(repoFullName);
          }
        }
      }
    }

    const nowIso = new Date(clock.now()).toISOString();
    const { serialized: pendingCursor, count: pendingCount } = serializePending(
      [...unfinishedFromBatch, ...remainingAfterSlice, ...deferredRetryRepos]
    );
    const discoveryComplete = pendingCursor === null && !partial;

    discoveryReleased = true;
    await safeReleaseLease(
      store,
      {
        scope: discoveryScope,
        leaseToken: discoveryLeaseToken,
        status: discoveryComplete ? "completed" : "idle",
        cursor: pendingCursor,
        clearCursor: discoveryComplete,
        etag: restResult.etag,
        lastModified: restResult.lastModified,
        sinceTimestamp: discoveryComplete ? nowIso : null,
        retryCount: 0,
        nextRetryAt: null,
        // Isolated non-fatal repo errors stay on their repo checkpoints so they
        // do not poison the account-wide discovery status once sync completes.
        lastError: null,
        lastErrorCode: null,
        rateLimitRemaining: latestRateLimit.remaining,
        rateLimitResetAt: latestRateLimit.resetAt?.toISOString() ?? null,
        lastSyncedAt: discoveryComplete ? nowIso : null,
      },
      "releaseDiscoveryLease",
      sleep
    );

    return {
      notModified,
      reposChecked: candidateRepos.length,
      reposSynced,
      reposSkipped,
      reposFailed: errors.length,
      reposPending: pendingCount,
      commitsInserted,
      partial: partial || pendingCursor !== null,
      alreadySyncing: false,
      rateLimit: latestRateLimit,
      errors,
    };
  } catch (error) {
    if (!discoveryReleased) {
      const syncError = error instanceof GitHubSyncError ? error : null;
      const isRateLimited =
        syncError?.category === "primary_rate_limit" ||
        syncError?.category === "secondary_rate_limit";

      await safeReleaseLease(
        store,
        {
          scope: discoveryScope,
          leaseToken: discoveryLeaseToken,
          status: isRateLimited ? "rate_limited" : "error",
          retryCount: discoveryLease.checkpoint.retryCount + 1,
          nextRetryAt:
            syncError?.nextRetryAt?.toISOString() ??
            syncError?.rateLimit.resetAt?.toISOString() ??
            null,
          lastError: sanitizeSyncErrorMessage(error),
          lastErrorCode: syncError?.code ?? "SYNC_FAILED",
          rateLimitRemaining:
            syncError?.rateLimit.remaining ?? latestRateLimit.remaining,
          rateLimitResetAt:
            syncError?.rateLimit.resetAt?.toISOString() ??
            latestRateLimit.resetAt?.toISOString() ??
            null,
        },
        "releaseDiscoveryLeaseOnCatch",
        sleep
      );
    }

    throw error;
  }
}

export interface SyncStatusCheckpointSummary {
  repoFullName: string;
  resourceType: string;
  status: SyncStatus;
  itemsSynced: number;
  lastSyncedAt: string | null;
  nextRetryAt: string | null;
  lastError: string | null;
  lastErrorCode: string | null;
  hasCursor: boolean;
  hasEtag: boolean;
}

export interface SyncStatusSummary {
  status: SyncStatus;
  inProgress: boolean;
  lastSyncedAt: string | null;
  nextRetryAt: string | null;
  rateLimitRemaining: number | null;
  rateLimitResetAt: string | null;
  lastError: string | null;
  lastErrorCode: string | null;
  totalItemsSynced: number;
  syncedReposCount?: number;
  failedReposCount?: number;
  pendingReposCount?: number;
  checkpointsCount: number;
  checkpoints: SyncStatusCheckpointSummary[];
}

/**
 * Aggregates a user's persistent sync checkpoints into a safe, UI-ready status summary.
 * Never exposes lease tokens, OAuth tokens, or internal database IDs.
 */
export async function getUserSyncStatusSummary(
  userId: string,
  store: SyncCheckpointStore = defaultSyncCheckpointStore,
  githubAccountId?: string,
  nowMs: number = Date.now()
): Promise<SyncStatusSummary> {
  const checkpoints = await store.listUserCheckpoints(userId, githubAccountId);

  if (checkpoints.length === 0) {
    return {
      status: "idle",
      inProgress: false,
      lastSyncedAt: null,
      nextRetryAt: null,
      rateLimitRemaining: null,
      rateLimitResetAt: null,
      lastError: null,
      lastErrorCode: null,
      totalItemsSynced: 0,
      syncedReposCount: 0,
      failedReposCount: 0,
      pendingReposCount: 0,
      checkpointsCount: 0,
      checkpoints: [],
    };
  }

  const discoveryCps = checkpoints.filter(
    (cp) =>
      cp.repoFullName === "__repositories__" ||
      cp.resourceType === "repositories"
  );
  const repoCps = checkpoints.filter(
    (cp) =>
      cp.repoFullName !== "__repositories__" &&
      cp.resourceType !== "repositories"
  );

  const activeSyncing = checkpoints.some(
    (cp) =>
      cp.status === "syncing" &&
      cp.leaseUntil !== null &&
      Date.parse(cp.leaseUntil) > nowMs
  );

  const discoveryRateLimited =
    discoveryCps.find((cp) => cp.status === "rate_limited") ?? null;
  const discoveryLastSynced = discoveryCps.reduce<string | null>(
    (maxTs, cp) =>
      cp.lastSyncedAt ? maxIsoTimestamp(maxTs, cp.lastSyncedAt) : maxTs,
    null
  );
  const activeRepoRateLimited =
    repoCps.find(
      (cp) =>
        cp.status === "rate_limited" &&
        (!discoveryLastSynced ||
          Date.parse(cp.updatedAt) >= Date.parse(discoveryLastSynced))
    ) ?? null;
  const rateLimitedCp = discoveryRateLimited ?? activeRepoRateLimited;

  const discoveryError =
    discoveryCps.find((cp) => cp.status === "error") ?? null;
  const errorRepoCps = repoCps.filter((cp) => cp.status === "error");

  let repoLastSyncedAt: string | null = null;
  for (const cp of repoCps) {
    if (cp.lastSyncedAt) {
      repoLastSyncedAt = maxIsoTimestamp(repoLastSyncedAt, cp.lastSyncedAt);
    }
  }

  // Only treat discovery completion as overall sync completion when no repos
  // exist; otherwise require at least one repository sync success timestamp so
  // all-repo failures never masquerade as "completed".
  const hasRepositorySuccess = repoLastSyncedAt !== null;
  const hasEmptyCompletedDiscovery =
    repoCps.length === 0 && discoveryLastSynced !== null;
  const lastSyncedAt = hasRepositorySuccess
    ? (maxIsoTimestamp(repoLastSyncedAt, discoveryLastSynced) ??
      repoLastSyncedAt)
    : hasEmptyCompletedDiscovery
      ? discoveryLastSynced
      : null;

  let status: SyncStatus = "idle";
  if (activeSyncing) {
    status = "syncing";
  } else if (rateLimitedCp) {
    status = "rate_limited";
  } else if (discoveryError) {
    status = "error";
  } else if (hasRepositorySuccess || hasEmptyCompletedDiscovery) {
    // Healthy repo completions stay completed even if an isolated repo
    // checkpoint carries a permanent error (visible in `checkpoints`).
    status = "completed";
  } else if (errorRepoCps.length > 0) {
    status = "error";
  }

  const accountIssueCp =
    status === "rate_limited"
      ? rateLimitedCp
      : status === "error"
        ? (discoveryError ?? errorRepoCps[0] ?? null)
        : null;
  const mostRecentRateLimitCp = checkpoints.find(
    (cp) => cp.rateLimitRemaining !== null || cp.rateLimitResetAt !== null
  );

  const totalItemsSynced = checkpoints
    .filter((cp) => cp.resourceType === "commits")
    .reduce((sum, cp) => sum + cp.itemsSynced, 0);

  const pendingRepoNames = new Set<string>();
  for (const cp of discoveryCps) {
    for (const pending of parsePendingDiscoveryCursor(cp.cursor)) {
      pendingRepoNames.add(pending.fullName);
    }
  }
  for (const cp of repoCps) {
    if (cp.cursor) {
      pendingRepoNames.add(cp.repoFullName);
    }
  }

  const prioritizedCheckpoints = [
    ...checkpoints.filter((cp) => cp.status !== "completed"),
    ...checkpoints.filter((cp) => cp.status === "completed"),
  ];

  return {
    status,
    inProgress: activeSyncing,
    lastSyncedAt,
    nextRetryAt: accountIssueCp?.nextRetryAt ?? null,
    rateLimitRemaining: mostRecentRateLimitCp?.rateLimitRemaining ?? null,
    rateLimitResetAt: mostRecentRateLimitCp?.rateLimitResetAt ?? null,
    lastError: accountIssueCp?.lastError ?? null,
    lastErrorCode: accountIssueCp?.lastErrorCode ?? null,
    totalItemsSynced,
    syncedReposCount: repoCps.filter((cp) => cp.status === "completed").length,
    failedReposCount: errorRepoCps.length,
    pendingReposCount: pendingRepoNames.size,
    checkpointsCount: checkpoints.length,
    checkpoints: prioritizedCheckpoints.slice(0, 20).map((cp) => ({
      repoFullName: cp.repoFullName,
      resourceType: cp.resourceType,
      status: cp.status,
      itemsSynced: cp.itemsSynced,
      lastSyncedAt: cp.lastSyncedAt,
      nextRetryAt: cp.nextRetryAt,
      lastError: cp.lastError,
      lastErrorCode: cp.lastErrorCode,
      hasCursor: Boolean(cp.cursor),
      hasEtag: Boolean(cp.etag),
    })),
  };
}
