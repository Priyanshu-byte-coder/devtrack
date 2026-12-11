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

type FlightResult<T> = {
  value: T | null;
  ephemeral: boolean;
};

// Identical requests that arrive together (a double-click, two tabs) share
// one provider call instead of each paying for it.
const flights = new Map<string, Promise<FlightResult<unknown>>>();

// Concurrent getOrGenerate calls share quota admission as well as generation.
const admissionFlights = new Map<string, Promise<CachedAnswer<unknown>>>();

async function runFlight<T>(
  key: string,
  generate: () => Promise<Generated<T>>
): Promise<FlightResult<T>> {
  const existing = flights.get(key);
  if (existing) return existing as Promise<FlightResult<T>>;

  const work = (async (): Promise<FlightResult<T>> => {
    const out = await generate();
    if (out instanceof ShowOnce) {
      return { value: out.value, ephemeral: true };
    }
    if (out !== null) await cacheSet(key, out, AI_CACHE_TTL_SECONDS);
    return { value: out, ephemeral: false };
  })();
  flights.set(key, work);
  try {
    return await work;
  } finally {
    if (flights.get(key) === work) flights.delete(key);
  }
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
  return (await runFlight(key, generate)).value;
}

export interface CachedAnswer<T> {
  value: T | null;
  /** True when no provider call was made for this answer. */
  cached: boolean;
  /** True when `allowCall` said no, so nothing was generated. */
  refused: boolean;
  /** True when `generate` returned `showOnce(...)` and nothing was stored. */
  ephemeral?: true;
  refusal?: Response;
}

/**
 * The stored answer when there is one, otherwise a fresh one (then stored).
 * `refresh` skips the read, for an explicit "regenerate", and still stores
 * the new answer so the next identical request reuses it.
 * `allowCall` runs only when a provider call is needed (the AI quota check),
 * so a stored answer never uses up quota.
 */
export async function getOrGenerate<T>(options: {
  key: string;
  generate: () => Promise<Generated<T>>;
  refresh?: boolean;
  /** Separates quota admission by caller without changing the shared cache key. */
  admissionKey?: string;
  allowCall?: () => Promise<boolean | Response>;
}): Promise<CachedAnswer<T>> {
  if (!options.refresh) {
    const hit = await readAiCache<T>(options.key);
    if (hit !== null) {
      return { value: hit, cached: true, refused: false };
    }
  }

  // Same request + same admission identity shares one quota decision.
  // Different users can still share the provider generation through flights.
  const admissionKey = JSON.stringify([
    options.key,
    options.admissionKey ?? options.key,
  ]);

  const existing = admissionFlights.get(admissionKey);
  if (existing) {
    return existing as Promise<CachedAnswer<T>>;
  }

  const work = (async (): Promise<CachedAnswer<T>> => {
    if (options.allowCall) {
      const admission = await options.allowCall();

      if (admission instanceof Response || !admission) {
        // Another request may have populated the cache while quota
        // admission was in progress. Cached answers do not need quota.
        if (!options.refresh) {
          const hit = await readAiCache<T>(options.key);

          if (hit !== null) {
            return {
              value: hit,
              cached: true,
              refused: false,
            };
          }
        }

        return {
          value: null,
          cached: false,
          refused: true,
          ...(admission instanceof Response ? { refusal: admission } : {}),
        };
      }
    }

    // Another user's identical request may have finished while this user's
    // quota check was running. Reuse its result instead of generating twice.
    if (!options.refresh) {
      const hit = await readAiCache<T>(options.key);
      if (hit !== null) {
        return { value: hit, cached: true, refused: false };
      }
    }

    const { value, ephemeral } = await runFlight(options.key, options.generate);

    return ephemeral
      ? {
          value,
          cached: false,
          refused: false,
          ephemeral: true,
        }
      : {
          value,
          cached: false,
          refused: false,
        };
  })();

  admissionFlights.set(admissionKey, work);

  try {
    return await work;
  } finally {
    if (admissionFlights.get(admissionKey) === work) {
      admissionFlights.delete(admissionKey);
    }
  }
}
