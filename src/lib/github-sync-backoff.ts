import "server-only";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

export type SyncErrorCategory =
  | "primary_rate_limit"
  | "secondary_rate_limit"
  | "auth_error"
  | "permanent_error"
  | "transient_error"
  | "network_error";

export interface RateLimitHeadersInfo {
  remaining: number | null;
  resetAtEpoch: number | null;
  resetAt: Date | null;
  retryAfterSeconds: number | null;
}

export interface SyncErrorClassification {
  category: SyncErrorCategory;
  retryable: boolean;
  statusCode: number | null;
  code: string;
  message: string;
  rateLimit: RateLimitHeadersInfo;
}

export interface SyncClock {
  now: () => number;
}

export interface BackoffOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
  minJitterRatio?: number;
  maxRetries?: number;
  maxInlineWaitMs?: number;
  minRemainingThreshold?: number;
  clock?: SyncClock;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
}

const DEFAULT_CLOCK: SyncClock = { now: () => Date.now() };
const DEFAULT_SLEEP = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const SECONDARY_RATE_LIMIT_RE =
  /secondary rate limit|rate limit exceeded|exceeded a secondary|abuse detection/i;

const TRANSIENT_HTTP_STATUSES = new Set([408, 425, 500, 502, 503, 504]);
const PERMANENT_HTTP_STATUSES = new Set([
  400, 404, 405, 406, 409, 410, 412, 422, 451,
]);

export class GitHubSyncError extends Error {
  readonly category: SyncErrorCategory;
  readonly retryable: boolean;
  readonly statusCode: number | null;
  readonly code: string;
  readonly rateLimit: RateLimitHeadersInfo;
  readonly nextRetryAt: Date | null;

  constructor(
    classification: SyncErrorClassification,
    nextRetryAt: Date | null = null
  ) {
    super(classification.message);
    this.name = "GitHubSyncError";
    this.category = classification.category;
    this.retryable = classification.retryable;
    this.statusCode = classification.statusCode;
    this.code = classification.code;
    this.rateLimit = classification.rateLimit;
    this.nextRetryAt = nextRetryAt;
  }
}

/**
 * Parses `Retry-After` header value as seconds (supports integer seconds or HTTP-date).
 */
export function parseRetryAfterHeader(
  rawRetryAfter: string | null,
  nowMs: number = Date.now()
): number | null {
  if (!rawRetryAfter) return null;
  const trimmed = rawRetryAfter.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds >= 0
      ? Math.max(1, Math.ceil(seconds))
      : null;
  }

  const parsedMs = Date.parse(trimmed);
  if (Number.isFinite(parsedMs)) {
    const diffSeconds = Math.ceil((parsedMs - nowMs) / 1000);
    return Math.max(1, diffSeconds);
  }

  return null;
}

/**
 * Extracts rate-limit headers from a GitHub HTTP response.
 */
export function parseRateLimitHeaders(
  headers: Pick<Headers, "get">,
  nowMs: number = Date.now()
): RateLimitHeadersInfo {
  const rawRemaining = headers.get("x-ratelimit-remaining");
  const rawReset = headers.get("x-ratelimit-reset");
  const rawRetryAfter = headers.get("retry-after");

  const parsedRemaining =
    rawRemaining !== null && rawRemaining.trim() !== ""
      ? Number(rawRemaining)
      : Number.NaN;
  const remaining =
    Number.isFinite(parsedRemaining) && parsedRemaining >= 0
      ? parsedRemaining
      : null;

  const parsedReset =
    rawReset !== null && rawReset.trim() !== "" ? Number(rawReset) : Number.NaN;
  const resetAtEpoch =
    Number.isFinite(parsedReset) && parsedReset > 0 ? parsedReset : null;

  const resetAt = resetAtEpoch !== null ? new Date(resetAtEpoch * 1000) : null;

  const retryAfterSeconds = parseRetryAfterHeader(rawRetryAfter, nowMs);

  return {
    remaining,
    resetAtEpoch,
    resetAt,
    retryAfterSeconds,
  };
}

/**
 * Computes exponential backoff with bounded jitter.
 * With default `minJitterRatio = 0.5`, delay is uniformly sampled in `[0.5 * exp, exp]`.
 */
export function computeBackoffDelayMs(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  random: () => number = Math.random,
  minJitterRatio: number = 0.5
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const safeBase = Math.max(0, baseDelayMs);
  const safeMax = Math.max(safeBase, maxDelayMs);
  const ratio = Math.min(1, Math.max(0, minJitterRatio));
  const r = Math.min(0.999999999, Math.max(0, random()));

  const exp = Math.min(safeMax, safeBase * Math.pow(2, safeAttempt));
  const minBound = exp * ratio;
  const span = exp - minBound;
  return Math.floor(minBound + r * span);
}

/**
 * Classifies an HTTP response (and optional response body text) into retryable vs permanent error categories.
 */
export function classifyGitHubHttpError(
  response: Pick<Response, "status" | "headers">,
  bodyText: string = "",
  nowMs: number = Date.now()
): SyncErrorClassification {
  const rateLimit = parseRateLimitHeaders(response.headers, nowMs);
  const status = response.status;

  if (status === 401) {
    return {
      category: "auth_error",
      retryable: false,
      statusCode: 401,
      code: "GITHUB_AUTH_ERROR",
      message: "GitHub authentication failed or token expired.",
      rateLimit,
    };
  }

  if (status === 429) {
    const isPrimary = rateLimit.remaining === 0;
    return {
      category: isPrimary ? "primary_rate_limit" : "secondary_rate_limit",
      retryable: true,
      statusCode: 429,
      code: isPrimary ? "GITHUB_RATE_LIMITED" : "GITHUB_SECONDARY_RATE_LIMIT",
      message: "GitHub API rate limit exceeded.",
      rateLimit,
    };
  }

  if (status === 403) {
    if (rateLimit.remaining === 0) {
      return {
        category: "primary_rate_limit",
        retryable: true,
        statusCode: 403,
        code: "GITHUB_RATE_LIMITED",
        message: "GitHub primary API rate limit exhausted.",
        rateLimit,
      };
    }

    if (
      rateLimit.retryAfterSeconds !== null ||
      SECONDARY_RATE_LIMIT_RE.test(bodyText)
    ) {
      return {
        category: "secondary_rate_limit",
        retryable: true,
        statusCode: 403,
        code: "GITHUB_SECONDARY_RATE_LIMIT",
        message: "GitHub secondary rate limit triggered.",
        rateLimit,
      };
    }

    return {
      category: "permanent_error",
      retryable: false,
      statusCode: 403,
      code: "GITHUB_FORBIDDEN",
      message: "GitHub API access forbidden for this resource.",
      rateLimit,
    };
  }

  if (TRANSIENT_HTTP_STATUSES.has(status)) {
    return {
      category: "transient_error",
      retryable: true,
      statusCode: status,
      code: `GITHUB_HTTP_${status}`,
      message: `GitHub API transient error (${status}).`,
      rateLimit,
    };
  }

  if (PERMANENT_HTTP_STATUSES.has(status) || (status >= 400 && status < 500)) {
    return {
      category: "permanent_error",
      retryable: false,
      statusCode: status,
      code: `GITHUB_HTTP_${status}`,
      message: `GitHub API request failed permanently (${status}).`,
      rateLimit,
    };
  }

  return {
    category: "transient_error",
    retryable: true,
    statusCode: status,
    code: `GITHUB_HTTP_${status}`,
    message: `GitHub API unexpected status (${status}).`,
    rateLimit,
  };
}

/**
 * Classifies GraphQL JSON `errors` payload (e.g. `RATE_LIMITED` vs schema/not-found errors).
 */
export function classifyGitHubGraphQLErrors(
  errors: Array<{ type?: string; message?: string }>,
  headers: Pick<Headers, "get">,
  nowMs: number = Date.now()
): SyncErrorClassification {
  const rateLimit = parseRateLimitHeaders(headers, nowMs);
  const hasRateLimited = errors.some(
    (err) =>
      err.type === "RATE_LIMITED" ||
      SECONDARY_RATE_LIMIT_RE.test(err.message ?? "")
  );

  if (hasRateLimited) {
    return {
      category: "primary_rate_limit",
      retryable: true,
      statusCode: 200,
      code: "GITHUB_RATE_LIMITED",
      message: "GitHub GraphQL rate limit exceeded.",
      rateLimit,
    };
  }

  const firstMsg = errors
    .map((e) => e.message)
    .filter(Boolean)
    .slice(0, 2)
    .join("; ");

  return {
    category: "permanent_error",
    retryable: false,
    statusCode: 200,
    code: "GITHUB_GRAPHQL_ERROR",
    message: firstMsg
      ? `GitHub GraphQL error: ${firstMsg.slice(0, 200)}`
      : "GitHub GraphQL error.",
    rateLimit,
  };
}

/**
 * Computes the wait delay in ms for a retryable classification, honoring `Retry-After`
 * and `X-RateLimit-Reset` headers when present, plus jittered exponential backoff.
 */
export function computeRetryDelayMs(
  classification: SyncErrorClassification,
  attempt: number,
  options: {
    baseDelayMs: number;
    maxDelayMs: number;
    minJitterRatio: number;
    nowMs: number;
    random: () => number;
  }
): number {
  const backoffMs = computeBackoffDelayMs(
    attempt,
    options.baseDelayMs,
    options.maxDelayMs,
    options.random,
    options.minJitterRatio
  );

  const { retryAfterSeconds, resetAtEpoch } = classification.rateLimit;
  let serverHintMs = 0;

  if (retryAfterSeconds !== null) {
    serverHintMs = retryAfterSeconds * 1000;
  } else if (
    classification.category === "primary_rate_limit" &&
    resetAtEpoch !== null
  ) {
    const resetMs = resetAtEpoch * 1000 - options.nowMs;
    if (resetMs > 0) {
      serverHintMs = resetMs;
    }
  }

  if (serverHintMs > 0) {
    // Add a small positive bounded jitter (up to 10% of baseDelayMs) to avoid retry storms on reset.
    const jitter = Math.floor(
      Math.min(0.999999999, Math.max(0, options.random())) *
        Math.min(1000, Math.max(100, options.baseDelayMs))
    );
    return Math.max(backoffMs, serverHintMs + jitter);
  }

  return backoffMs;
}

/**
 * Sanitizes an error message so tokens, bearer credentials, or URLs with embedded credentials
 * are never stored in DB checkpoints or returned to dashboard clients.
 */
export function sanitizeSyncErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error ? error.message : String(error ?? "Sync error");
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(
      /\b(gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)\b/g,
      "[REDACTED]"
    )
    .replace(/https?:\/\/[^@\s]+@/gi, "https://[REDACTED]@")
    .slice(0, 300);
}

/**
 * Executes an HTTP request operation with bounded, rate-limit-aware exponential backoff and jitter.
 * Calls `performAttempt` and classifies HTTP errors, network errors, and optional GraphQL payload errors.
 */
export async function executeWithRateLimitBackoff<T>(
  performAttempt: (attempt: number) => Promise<{
    response: Response;
    parseSuccess: (response: Response) => Promise<{
      value?: T;
      retryableError?: SyncErrorClassification;
      permanentError?: SyncErrorClassification;
    }>;
  }>,
  options: BackoffOptions = {}
): Promise<{
  value: T;
  rateLimit: RateLimitHeadersInfo;
  attempts: number;
}> {
  const {
    baseDelayMs = 1_000,
    maxDelayMs = 30_000,
    minJitterRatio = 0.5,
    maxRetries = 3,
    maxInlineWaitMs = 15_000,
    clock = DEFAULT_CLOCK,
    random = Math.random,
    sleep = DEFAULT_SLEEP,
    signal,
  } = options;

  let attempt = 0;

  while (true) {
    if (signal?.aborted) {
      throw new GitHubSyncError({
        category: "transient_error",
        retryable: false,
        statusCode: null,
        code: "SYNC_ABORTED",
        message: "Synchronization was aborted.",
        rateLimit: {
          remaining: null,
          resetAtEpoch: null,
          resetAt: null,
          retryAfterSeconds: null,
        },
      });
    }

    let response: Response;
    try {
      const result = await performAttempt(attempt);
      response = result.response;

      const rateLimit = parseRateLimitHeaders(response.headers, clock.now());

      if (response.status === 304 || response.ok) {
        const parsed = await result.parseSuccess(response);
        if (parsed.permanentError) {
          throw new GitHubSyncError(parsed.permanentError);
        }
        if (parsed.retryableError) {
          const classification = parsed.retryableError;
          const delayMs = computeRetryDelayMs(classification, attempt, {
            baseDelayMs,
            maxDelayMs,
            minJitterRatio,
            nowMs: clock.now(),
            random,
          });
          if (attempt >= maxRetries || delayMs > maxInlineWaitMs) {
            throw new GitHubSyncError(
              classification,
              new Date(clock.now() + delayMs)
            );
          }
          await sleep(delayMs);
          attempt++;
          continue;
        }
        return {
          value: parsed.value as T,
          rateLimit,
          attempts: attempt + 1,
        };
      }

      const bodyText = await response.text().catch(() => "");
      const classification = classifyGitHubHttpError(
        response,
        bodyText,
        clock.now()
      );

      if (!classification.retryable) {
        throw new GitHubSyncError(classification);
      }

      const delayMs = computeRetryDelayMs(classification, attempt, {
        baseDelayMs,
        maxDelayMs,
        minJitterRatio,
        nowMs: clock.now(),
        random,
      });

      if (attempt >= maxRetries || delayMs > maxInlineWaitMs) {
        throw new GitHubSyncError(
          classification,
          new Date(clock.now() + delayMs)
        );
      }

      await sleep(delayMs);
      attempt++;
    } catch (err) {
      if (err instanceof GitHubSyncError) {
        throw err;
      }

      if (err instanceof GitHubRateLimitError) {
        const nowMs = clock.now();
        const resetAtEpoch = err.details.resetAtEpoch ?? null;
        const resetAt =
          err.resetAt ??
          (resetAtEpoch !== null ? new Date(resetAtEpoch * 1000) : null);
        const retryAfterSeconds =
          err.retryAfter !== null && Number.isFinite(err.retryAfter)
            ? Math.max(1, Math.ceil(err.retryAfter))
            : null;
        const isPrimary = resetAtEpoch !== null;

        const classification: SyncErrorClassification = {
          category: isPrimary ? "primary_rate_limit" : "secondary_rate_limit",
          retryable: true,
          statusCode: 429,
          code: err.details.code || "GITHUB_RATE_LIMITED",
          message: sanitizeSyncErrorMessage(err),
          rateLimit: {
            remaining: 0,
            resetAtEpoch,
            resetAt,
            retryAfterSeconds,
          },
        };

        const delayMs = computeRetryDelayMs(classification, attempt, {
          baseDelayMs,
          maxDelayMs,
          minJitterRatio,
          nowMs,
          random,
        });

        // Do not sleep or retry repeatedly against an active cooldown whose wait exceeds maxInlineWaitMs.
        if (attempt >= maxRetries || delayMs > maxInlineWaitMs) {
          throw new GitHubSyncError(classification, new Date(nowMs + delayMs));
        }

        await sleep(delayMs);
        attempt++;
        continue;
      }

      if (err instanceof Error && err.name === "GitHubAuthError") {
        throw new GitHubSyncError({
          category: "auth_error",
          retryable: false,
          statusCode: 401,
          code: "GITHUB_AUTH_ERROR",
          message: "GitHub authentication failed or token expired.",
          rateLimit: {
            remaining: null,
            resetAtEpoch: null,
            resetAt: null,
            retryAfterSeconds: null,
          },
        });
      }

      const classification: SyncErrorClassification = {
        category: "network_error",
        retryable: true,
        statusCode: null,
        code: "NETWORK_ERROR",
        message: sanitizeSyncErrorMessage(err),
        rateLimit: {
          remaining: null,
          resetAtEpoch: null,
          resetAt: null,
          retryAfterSeconds: null,
        },
      };

      const delayMs = computeRetryDelayMs(classification, attempt, {
        baseDelayMs,
        maxDelayMs,
        minJitterRatio,
        nowMs: clock.now(),
        random,
      });

      if (attempt >= maxRetries || delayMs > maxInlineWaitMs) {
        throw new GitHubSyncError(
          classification,
          new Date(clock.now() + delayMs)
        );
      }

      await sleep(delayMs);
      attempt++;
    }
  }
}
