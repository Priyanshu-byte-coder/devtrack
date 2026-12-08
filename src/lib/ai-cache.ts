import "server-only";
import { createHash } from "node:crypto";
import { cacheGet, cacheSet } from "@/lib/metrics-cache";

/**
 * Caches LLM output by what was asked, not by when.
 *
 * The key is a hash of the exact model request (messages and parameters), so:
 * - the same input returns the stored answer and never reaches the provider,
 * - any change to the input (new numbers, an edited README, a reworded
 *   prompt in a later PR) is a different key, so there is nothing to
 *   invalidate and nothing goes stale.
 *
 * The TTL only bounds storage; correctness never depends on it.
 * Stored in Redis when configured, otherwise in the shared in-process cache.
 */

/** How long an answer is kept. Freshness comes from the key, not from this. */
export const AI_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Bump to drop every stored answer at once (e.g. a change in how output is parsed). */
const KEY_VERSION = "v1";

/** JSON with object keys sorted, so equal requests always hash the same. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
    .join(",")}}`;
}

/**
 * Cache key for one model request.
 * @param feature - Which feature asked, e.g. "tutor-analyze". Keeps features apart.
 * @param request - Everything that shapes the answer: messages, max_tokens, temperature.
 * @param scope - A user id for per-user answers; omit only for answers built
 *   purely from public data, which every player may share.
 */
export function aiCacheKey(
  feature: string,
  request: unknown,
  scope = "shared"
): string {
  const digest = createHash("sha256")
    .update(stableStringify(request))
    .digest("hex");
  return `ai:${KEY_VERSION}:${feature}:${scope}:${digest}`;
}

/** The stored answer for `key`, or null. Never throws. */
export async function readAiCache<T>(key: string): Promise<T | null> {
  try {
    return await cacheGet<T>(key, AI_CACHE_TTL_SECONDS);
  } catch {
    return null;
  }
}

/** An answer worth showing now but not worth keeping. See showOnce(). */
class ShowOnce<T> {
  constructor(readonly value: T | null) {}
}

/**
 * Wrap what `generate` returns to give it to every caller waiting on this
 * request without storing it, e.g. a reply cut off at max_tokens that is
 * still readable once but shouldn't be served again for days.
 */
export function showOnce<T>(value: T | null): ShowOnce<T> {
  return new ShowOnce(value);
}

type Generated<T> = T | null | ShowOnce<T>;

// Identical requests that arrive together (a double-click, two tabs) share
// one provider call instead of each paying for it.
const flights = new Map<string, Promise<unknown>>();
// Serializes cold-miss admission (flight lookup, cache re-check, allowCall,
// and flight registration) per key so concurrent callers never double-charge
// quota during an asynchronous cache read or quota check.
const admissions = new Map<string, Promise<void>>();

async function withAdmissionLock<R>(
  key: string,
  fn: () => Promise<R>
): Promise<R> {
  const prev = admissions.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = prev.then(() => gate);
  admissions.set(key, tail);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (admissions.get(key) === tail) {
      admissions.delete(key);
    }
  }
}

function startFlight<T>(
  key: string,
  generate: () => Promise<Generated<T>>
): Promise<T | null> {
  const existing = flights.get(key);
  if (existing) return existing as Promise<T | null>;

  const work = (async () => {
    const out = await generate();
    if (out instanceof ShowOnce) return out.value;
    if (out !== null) await cacheSet(key, out, AI_CACHE_TTL_SECONDS);
    return out;
  })();
  flights.set(key, work);
  const cleanup = () => {
    if (flights.get(key) === work) flights.delete(key);
  };
  void work.then(cleanup, cleanup);
  return work;
}

/**
 * Runs `generate` once per key at a time and stores what it returns.
 * Return null from `generate` for anything that must not be reused (a failed
 * call, empty or unparseable output); null is never stored. Return
 * showOnce(value) to hand a value to every waiting caller without storing it.
 * Errors are passed to every waiting caller and nothing is stored.
 */
export async function generateAndCache<T>(
  key: string,
  generate: () => Promise<Generated<T>>
): Promise<T | null> {
  return startFlight(key, generate);
}

export interface CachedAnswer<T> {
  value: T | null;
  /** True when no provider call was made for this answer. */
  cached: boolean;
  /** True when `allowCall` said no, so nothing was generated. */
  refused: boolean;
}

/**
 * The stored answer when there is one, otherwise a fresh one (then stored).
 * `refresh` skips the read, for an explicit "regenerate", and still stores
 * the new answer so the next identical request reuses it.
 * `allowCall` runs only when a provider call is needed (the AI quota check),
 * so a stored or in-flight answer never uses up extra quota.
 */
export async function getOrGenerate<T>(options: {
  key: string;
  generate: () => Promise<Generated<T>>;
  refresh?: boolean;
  allowCall?: () => Promise<boolean>;
}): Promise<CachedAnswer<T>> {
  if (!options.refresh) {
    const existing = flights.get(options.key);
    if (existing) {
      return {
        value: await (existing as Promise<T | null>),
        cached: false,
        refused: false,
      };
    }
    const hit = await readAiCache<T>(options.key);
    if (hit !== null) return { value: hit, cached: true, refused: false };
  }

  const outcome = await withAdmissionLock(
    options.key,
    async (): Promise<
      | { kind: "cached"; value: T }
      | { kind: "refused" }
      | { kind: "flight"; work: Promise<T | null> }
    > => {
      const existing = flights.get(options.key);
      if (existing) {
        return { kind: "flight", work: existing as Promise<T | null> };
      }
      if (!options.refresh) {
        const hit = await readAiCache<T>(options.key);
        if (hit !== null) {
          return { kind: "cached", value: hit };
        }
      }
      if (options.allowCall && !(await options.allowCall())) {
        return { kind: "refused" };
      }
      return {
        kind: "flight",
        work: startFlight(options.key, options.generate),
      };
    }
  );

  if (outcome.kind === "cached") {
    return { value: outcome.value, cached: true, refused: false };
  }
  if (outcome.kind === "refused") {
    return { value: null, cached: false, refused: true };
  }
  return {
    value: await outcome.work,
    cached: false,
    refused: false,
  };
}
