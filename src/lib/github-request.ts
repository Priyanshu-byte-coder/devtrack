import "server-only";
import {
  GitHubRateLimitError,
  getGitHubRateLimitDetails,
} from "@/lib/github-rate-limit";
import { cacheGet, cacheGetMany, cacheSet } from "@/lib/metrics-cache";

type StoredResponse = {
  body: string;
  status: number;
  headers: [string, string][];
  savedAt: number;
};
type Resource = "core" | "graphql" | "search";
const flights = new Map<string, Promise<StoredResponse>>();
const slots = new Map<string, { active: number; waiting: Array<() => void> }>();
const cooldowns = new Map<string, number>();
// Cooldowns set by other instances live in Redis. Reading them on every
// request cost two Upstash commands per GitHub call, almost always to find
// nothing, so each bucket's answer (a miss included) is reused briefly.
// This instance's own cooldowns are in `cooldowns` and apply at once.
const SHARED_COOLDOWN_RECHECK_MS = 10_000;
const MAX_SHARED_COOLDOWN_ENTRIES = 1000;
const sharedCooldowns = new Map<string, { until: number; checkedAt: number }>();

async function sharedCooldown(
  cooldownKey: string,
  secondaryKey: string
): Promise<number> {
  const seen = sharedCooldowns.get(cooldownKey);
  if (seen && Date.now() - seen.checkedAt < SHARED_COOLDOWN_RECHECK_MS)
    return seen.until;
  let until = 0;
  try {
    const [primary, secondary] = await cacheGetMany<number>([
      cooldownKey,
      secondaryKey,
    ]);
    until = Math.max(Number(primary) || 0, Number(secondary) || 0);
  } catch {
    // Redis down: this instance's own cooldowns still apply.
  }
  if (sharedCooldowns.size >= MAX_SHARED_COOLDOWN_ENTRIES)
    sharedCooldowns.clear();
  sharedCooldowns.set(cooldownKey, { until, checkedAt: Date.now() });
  return until;
}
const REQUEST_TIMEOUT_MS = 12_000;
// Search allows 30 requests/minute; its data also changes slowly, so it is
// cached longest. Callers force revalidation with `cache: "no-cache"`.
const FRESH_MS: Record<Resource, number> = {
  core: 30_000,
  graphql: 120_000,
  search: 300_000,
};
// A forced refresh fans out to every dashboard widget at once; widgets sharing
// a query reuse one revalidation instead of each spending a search.
const REVALIDATED_MS = 15_000;
// Only a response with an ETag is worth keeping past its fresh window: a
// conditional request then costs no rate limit. GraphQL and most search
// responses have none, and keeping them for a day filled Redis for nothing.
const ETAG_RETENTION_SECONDS = 6 * 60 * 60;
// Upstash's free plan holds 256 MB and rejects every write once full, which
// also breaks cooldowns and the leaderboard's last-good stats. One commit
// search page can be ~300 KB, so large bodies aren't worth a slot.
const MAX_CACHED_BODY_BYTES = 256 * 1024;

function retentionSeconds(resource: Resource, stored: StoredResponse): number {
  const hasEtag = stored.headers.some(
    ([name]) => name.toLowerCase() === "etag"
  );
  return hasEtag
    ? ETAG_RETENTION_SECONDS
    : Math.ceil(FRESH_MS[resource] / 1000);
}
// Bounded per-credential concurrency keeps well under GitHub's secondary
// limits without letting cheap REST calls queue behind slow search pages.
const CONCURRENCY: Record<Resource, number> = {
  core: 4,
  graphql: 2,
  search: 1,
};

function acquireSlot(key: string, limit: number, timeoutMs: number) {
  let slot = slots.get(key);
  if (!slot) {
    slot = { active: 0, waiting: [] };
    slots.set(key, slot);
  }
  const held = slot;
  const release = () => {
    held.active--;
    const next = held.waiting.shift();
    if (next) next();
    else if (held.active === 0 && slots.get(key) === held) slots.delete(key);
  };
  if (held.active < limit) {
    held.active++;
    return Promise.resolve(release);
  }
  return new Promise<() => void>((resolve, reject) => {
    const grant = () => {
      clearTimeout(timer);
      held.active++;
      resolve(release);
    };
    const timer = setTimeout(() => {
      const index = held.waiting.indexOf(grant);
      if (index >= 0) held.waiting.splice(index, 1);
      reject(new Error("GitHub request queue timed out"));
    }, timeoutMs);
    held.waiting.push(grant);
  });
}

async function hash(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
}
function asResponse(value: StoredResponse) {
  const response = new Response(
    [204, 205, 304].includes(value.status) ? null : value.body,
    { status: value.status, headers: value.headers }
  );
  const details = getGitHubRateLimitDetails(response);
  if (details)
    throw new GitHubRateLimitError(
      details,
      Number(response.headers.get("retry-after")) || 60
    );
  return response;
}
function retrySeconds(response: Response, body: string): number | null {
  if (![403, 429].includes(response.status)) return null;
  const rawRetry = response.headers.get("retry-after");
  const remaining = response.headers.get("x-ratelimit-remaining");
  if (
    response.status !== 429 &&
    rawRetry === null &&
    remaining !== "0" &&
    !/secondary rate limit|rate limit exceeded|exceeded a secondary/i.test(body)
  )
    return null;
  const numeric = rawRetry === null ? NaN : Number(rawRetry);
  const dateDelay = rawRetry ? (Date.parse(rawRetry) - Date.now()) / 1000 : NaN;
  if (Number.isFinite(numeric)) return Math.max(1, Math.ceil(numeric));
  if (Number.isFinite(dateDelay)) return Math.max(1, Math.ceil(dateDelay));
  if (remaining === "0") {
    const reset = Number(response.headers.get("x-ratelimit-reset"));
    if (Number.isFinite(reset) && reset > Date.now() / 1000)
      return Math.ceil(reset - Date.now() / 1000);
  }
  return 60;
}
function limited(until: number): StoredResponse {
  const seconds = Math.max(1, Math.ceil((until - Date.now()) / 1000));
  return {
    status: 429,
    body: JSON.stringify({
      message: "GitHub API rate limit exceeded. Retry after the cooldown.",
    }),
    savedAt: Date.now(),
    headers: [
      ["content-type", "application/json"],
      ["retry-after", String(seconds)],
      ["x-ratelimit-reset", String(Math.ceil(until / 1000))],
      ["x-ratelimit-remaining", "0"],
    ],
  };
}

function abortable<T>(
  work: Promise<T>,
  signal?: AbortSignal | null
): Promise<T> {
  if (!signal) return work;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

/** All GitHub callers share credential-scoped cache, in-flight work and cooldowns.
 * A cooldown returns immediately: it never sleeps through a serverless request.
 * Other providers are passed through untouched. Tokens never enter Redis keys.
 */
export async function githubRequest(
  input: string | URL | Request,
  init: RequestInit = {}
): Promise<Response> {
  const url = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url
  );
  if (url.origin !== "https://api.github.com") return fetch(input, init);
  const headers = new Headers(
    input instanceof Request ? input.headers : undefined
  );
  new Headers(init.headers).forEach((value, name) => headers.set(name, value));
  if (!headers.has("accept"))
    headers.set("accept", "application/vnd.github+json");
  const credential = await hash(headers.get("authorization") ?? "anonymous");
  const resource: Resource = url.pathname.startsWith("/search/")
    ? "search"
    : url.pathname === "/graphql"
      ? "graphql"
      : "core";
  const bucket = `${credential}:${resource}`;
  const cooldownKey = `github:cooldown:${bucket}`;
  const secondaryBucket = `${credential}:secondary`;
  const secondaryKey = `github:cooldown:${secondaryBucket}`;
  const method = (
    init.method ?? (input instanceof Request ? input.method : "GET")
  ).toUpperCase();
  const callerConditional =
    headers.has("if-none-match") || headers.has("if-modified-since");
  const requestCacheMode =
    init.cache ?? (input instanceof Request ? input.cache : undefined);
  const noStore = requestCacheMode === "no-store";
  const cacheable =
    !callerConditional &&
    !noStore &&
    (method === "GET" ||
      (url.pathname === "/graphql" &&
        method === "POST" &&
        typeof init.body === "string" &&
        !/\bmutation\b/.test(init.body)));
  const key =
    "github:response:" +
    (await hash(
      `${credential}:${method}:${url.href}:${headers.get("accept")}:${headers.get("x-github-api-version") ?? ""}:${cacheable ? (init.body ?? "") : ""}`
    ));
  if (init.signal?.aborted) throw init.signal.reason;
  let cached: StoredResponse | null = null;
  const revalidate = init.cache === "no-cache" || init.cache === "reload";
  if (cacheable) {
    cached = await cacheGet<StoredResponse>(key);
    const freshFor = revalidate ? REVALIDATED_MS : FRESH_MS[resource];
    if (cached && Date.now() - cached.savedAt < freshFor)
      return asResponse(cached);
    const existing = flights.get(key);
    if (existing) return asResponse(await abortable(existing, init.signal));
  }
  const startedAt = Date.now();
  const work = (async () => {
    // Deadline includes queue time, so busy accounts cannot occupy a request indefinitely.
    const release = await acquireSlot(
      bucket,
      CONCURRENCY[resource],
      REQUEST_TIMEOUT_MS
    );
    try {
      const until = Math.max(
        cooldowns.get(bucket) ?? 0,
        cooldowns.get(secondaryBucket) ?? 0,
        await sharedCooldown(cooldownKey, secondaryKey)
      );
      if (until > Date.now()) return limited(until);
      if (cached) {
        const etag = new Headers(cached.headers).get("etag");
        if (etag) headers.set("if-none-match", etag);
      }
      const remainingTime = Math.max(
        1,
        REQUEST_TIMEOUT_MS - (Date.now() - startedAt)
      );
      const timeout = AbortSignal.timeout(remainingTime);
      const signal =
        !cacheable && init.signal
          ? AbortSignal.any([init.signal, timeout])
          : timeout;
      let target = input;
      let response: Response;
      for (let redirects = 0; ; redirects++) {
        response = await fetch(target, {
          ...init,
          headers,
          redirect: "manual",
          cache: "no-store",
          signal,
        });
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        const location = response.headers.get("location");
        if (!location || redirects >= 3 || !["GET", "HEAD"].includes(method))
          throw new Error("Unsupported GitHub redirect");
        const redirected = new URL(
          location,
          typeof target === "string"
            ? target
            : target instanceof URL
              ? target.href
              : target.url
        );
        if (
          redirected.origin !== "https://api.github.com" ||
          redirected.username ||
          redirected.password
        )
          throw new Error("Unsafe GitHub redirect");
        await response.body?.cancel();
        target = redirected;
      }
      if (response.status === 304 && cached) {
        const refreshed = { ...cached, savedAt: Date.now() };
        await cacheSet(key, refreshed, retentionSeconds(resource, refreshed));
        return refreshed;
      }
      const body = await response.text();
      const graphLimited =
        resource === "graphql" && /"type"\s*:\s*"RATE_LIMITED"/.test(body);
      const retry = graphLimited
        ? (retrySeconds(
            new Response(null, { status: 403, headers: response.headers }),
            body
          ) ?? 60)
        : retrySeconds(response, body);
      if (retry !== null) {
        const reset = Date.now() + retry * 1000;
        // GitHub answers an exhausted primary quota with 403 or 429 and
        // remaining=0; only that resource waits. Anything else is a secondary
        // limit, which applies to the whole credential.
        const secondary =
          response.headers.get("x-ratelimit-remaining") !== "0" &&
          (graphLimited ||
            response.status === 429 ||
            response.headers.has("retry-after") ||
            /secondary rate limit|exceeded a secondary/i.test(body));
        cooldowns.set(secondary ? secondaryBucket : bucket, reset);
        await cacheSet(secondary ? secondaryKey : cooldownKey, reset, retry);
        return limited(reset);
      }
      if (response.headers.get("x-ratelimit-remaining") === "0") {
        const reset = Number(response.headers.get("x-ratelimit-reset")) * 1000;
        if (reset > Date.now()) {
          cooldowns.set(bucket, reset);
          await cacheSet(
            cooldownKey,
            reset,
            Math.ceil((reset - Date.now()) / 1000)
          );
        }
      }
      const stored: StoredResponse = {
        body,
        status: response.status,
        headers: Array.from(response.headers.entries()),
        savedAt: Date.now(),
      };
      if (
        cacheable &&
        response.ok &&
        !(resource === "graphql" && /"errors"\s*:/.test(body)) &&
        body.length < MAX_CACHED_BODY_BYTES
      )
        await cacheSet(key, stored, retentionSeconds(resource, stored));
      return stored;
    } finally {
      release();
      for (const [key, until] of cooldowns)
        if (until <= Date.now()) cooldowns.delete(key);
    }
  })();
  if (cacheable) {
    flights.set(key, work);
    void work
      .finally(() => {
        if (flights.get(key) === work) flights.delete(key);
      })
      .catch(() => {});
  }
  return asResponse(await abortable(work, init.signal));
}

/** Test isolation without weakening production behavior. */
export function resetGitHubRequestState() {
  flights.clear();
  slots.clear();
  cooldowns.clear();
  sharedCooldowns.clear();
}
