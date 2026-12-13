import "server-only";
import { githubRequest } from "@/lib/github-request";
import {
  type BackoffOptions,
  type RateLimitHeadersInfo,
  executeWithRateLimitBackoff,
} from "@/lib/github-sync-backoff";

export interface ConditionalGetOptions {
  url: string;
  token: string;
  etag?: string | null;
  lastModified?: string | null;
  headers?: Record<string, string>;
  backoff?: BackoffOptions;
  fetchFn?: (
    input: string | URL | Request,
    init?: RequestInit
  ) => Promise<Response>;
}

export interface ConditionalGetResult<T> {
  notModified: boolean;
  status: number;
  data: T | null;
  etag: string | null;
  lastModified: string | null;
  rateLimit: RateLimitHeadersInfo;
  attempts: number;
}

/**
 * Performs a conditional HTTP GET request against a GitHub REST endpoint using
 * `If-None-Match` (ETag) and optional `If-Modified-Since`.
 *
 * - HTTP 304 Not Modified returns `{ notModified: true, data: null }` without
 *   treating 304 as an error or reprocessing unchanged data.
 * - Do NOT use this for GitHub GraphQL `POST /graphql` queries, which do not
 *   support REST-style conditional 304 caching.
 */
export async function conditionalGitHubGet<T>(
  options: ConditionalGetOptions
): Promise<ConditionalGetResult<T>> {
  const {
    url,
    token,
    etag,
    lastModified,
    headers: extraHeaders = {},
    backoff = {},
    fetchFn = githubRequest,
  } = options;

  const { value, rateLimit, attempts } = await executeWithRateLimitBackoff<{
    notModified: boolean;
    status: number;
    data: T | null;
    etag: string | null;
    lastModified: string | null;
  }>(async () => {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      ...extraHeaders,
    };

    if (etag) {
      headers["If-None-Match"] = etag;
    }
    if (lastModified) {
      headers["If-Modified-Since"] = lastModified;
    }

    const response = await fetchFn(url, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: backoff.signal,
    });

    return {
      response,
      parseSuccess: async (res) => {
        const nextEtag = res.headers.get("etag") ?? etag ?? null;
        const nextLastModified =
          res.headers.get("last-modified") ?? lastModified ?? null;

        if (res.status === 304) {
          return {
            value: {
              notModified: true,
              status: 304,
              data: null,
              etag: nextEtag,
              lastModified: nextLastModified,
            },
          };
        }

        const text = await res.text();
        let data: T;
        try {
          data = text ? (JSON.parse(text) as T) : (null as T);
        } catch {
          return {
            permanentError: {
              category: "permanent_error",
              retryable: false,
              statusCode: res.status,
              code: "GITHUB_INVALID_JSON",
              message: "GitHub REST endpoint returned invalid JSON.",
              rateLimit: {
                remaining: null,
                resetAtEpoch: null,
                resetAt: null,
                retryAfterSeconds: null,
              },
            },
          };
        }

        return {
          value: {
            notModified: false,
            status: res.status,
            data,
            etag: nextEtag,
            lastModified: nextLastModified,
          },
        };
      },
    };
  }, backoff);

  return {
    ...value,
    rateLimit,
    attempts,
  };
}
