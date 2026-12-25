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

/**
 * Default lifetime of an answer passed through keepBriefly(), and the bounds
 * getOrGenerate's `briefTtlSeconds` is clamped to.
 */
export const BRIEF_AI_CACHE_TTL_SECONDS = 10 * 60;
const MIN_BRIEF_TTL_SECONDS = 60;
const MAX_BRIEF_TTL_SECONDS = 60 * 60;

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

/**
 * How a keepBriefly() answer is stored. It carries its own expiry because a
 * Redis hit is copied into the reading instance's memory cache for the full
 * AI_CACHE_TTL_SECONDS: the Redis TTL alone would not stop that copy from
 * serving it for days.
 */
type BriefEntry<T> = { __aiBriefUntil: number; value: T };

function isBriefEntry(stored: unknown): stored is BriefEntry<unknown> {
  return (
    typeof stored === "object" &&
    stored !== null &&
    typeof (stored as BriefEntry<unknown>).__aiBriefUntil === "number"
  );
}

/** The stored answer for `key` and whether it was kept only briefly. */
async function readEntry<T>(
  key: string
): Promise<{ value: T; brief: boolean } | null> {
  let stored: unknown;
  try {
    stored = await cacheGet<unknown>(key, AI_CACHE_TTL_SECONDS);
  } catch {
    return null;
  }
  if (stored === null || stored === undefined) return null;
  if (!isBriefEntry(stored)) return { value: stored as T, brief: false };
  if (stored.__aiBriefUntil <= Date.now()) return null;
  return { value: stored.value as T, brief: true };
}

/** The stored answer for `key`, or null. Never throws. */
export async function readAiCache<T>(key: string): Promise<T | null> {
  return (await readEntry<T>(key))?.value ?? null;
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

/** An answer worth sharing for a few minutes but not for days. See keepBriefly(). */
class KeepBriefly<T> {
  constructor(readonly value: T | null) {}
}

/**
 * Wrap what `generate` returns to store it for getOrGenerate's
 * `briefTtlSeconds` (default 10 minutes) instead of AI_CACHE_TTL_SECONDS,
 * e.g. an answer a stand-in model wrote while the preferred one was rate
 * limited: identical requests reuse it instead of each paying for another
 * call, and the preferred model is asked again soon after.
 */
export function keepBriefly<T>(value: T | null): KeepBriefly<T> {
  return new KeepBriefly(value);
}

type Generated<T> = T | null | ShowOnce<T> | KeepBriefly<T>;

type FlightResult<T> = {
  value: T | null;
  ephemeral: boolean;
  refused: boolean;
};

function clampBriefTtl(seconds: number | undefined): number {
  if (seconds === undefined || !Number.isFinite(seconds))
    return BRIEF_AI_CACHE_TTL_SECONDS;
  return Math.min(
    MAX_BRIEF_TTL_SECONDS,
    Math.max(MIN_BRIEF_TTL_SECONDS, Math.round(seconds))
  );
}

// Identical requests that arrive together (a double-click, two tabs) share
// one provider call instead of each paying for it.
const flights = new Map<string, Promise<FlightResult<unknown>>>();

async function runFlight<T>(
  key: string,
  generate: () => Promise<Generated<T>>,
  briefTtlSeconds = BRIEF_AI_CACHE_TTL_SECONDS,
  allowCall?: () => Promise<boolean>
): Promise<FlightResult<T>> {
  const existing = flights.get(key);
  if (existing) {
    const result = (await existing) as FlightResult<T>;
    if (!result.refused) return result;

    // A caller denied by its own quota must not prevent another user with
    // quota from starting the same public request.
    if (flights.get(key) === existing) flights.delete(key);
    return runFlight(key, generate, briefTtlSeconds, allowCall);
  }

  const work = (async (): Promise<FlightResult<T>> => {
    if (allowCall && !(await allowCall())) {
      return { value: null, ephemeral: false, refused: true };
    }
    const out = await generate();
    if (out instanceof ShowOnce) {
      return { value: out.value, ephemeral: true, refused: false };
    }
    if (out instanceof KeepBriefly) {
      if (out.value === null)
        return { value: null, ephemeral: false, refused: false };
      const entry: BriefEntry<T> = {
        __aiBriefUntil: Date.now() + briefTtlSeconds * 1000,
        value: out.value,
      };
      await cacheSet(key, entry, briefTtlSeconds);
      return { value: out.value, ephemeral: true, refused: false };
    }
    if (out !== null) await cacheSet(key, out, AI_CACHE_TTL_SECONDS);
    return { value: out, ephemeral: false, refused: false };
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
 * showOnce(value) to hand a value to every waiting caller without storing it,
 * or keepBriefly(value) to store it for 10 minutes only.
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
  /**
   * True when the answer isn't kept for the full AI_CACHE_TTL_SECONDS:
   * `generate` returned `showOnce(...)` (not stored) or `keepBriefly(...)`,
   * or this is a stored keepBriefly() answer. Callers with their own cache
   * should keep it only briefly too.
   */
  ephemeral?: true;
}

/**
 * The stored answer when there is one, otherwise a fresh one (then stored).
 * `refresh` skips the read, for an explicit "regenerate", and still stores
 * the new answer so the next identical request reuses it.
 * `allowCall` runs only for the caller starting a provider call (the AI quota
 * check), so cache hits and callers joining an in-flight request use no quota.
 * `briefTtlSeconds` is how long a keepBriefly() answer is kept: clamped to
 * 1-60 minutes, 10 by default.
 */
export async function getOrGenerate<T>(options: {
  key: string;
  generate: () => Promise<Generated<T>>;
  refresh?: boolean;
  allowCall?: () => Promise<boolean>;
  briefTtlSeconds?: number;
}): Promise<CachedAnswer<T>> {
  if (!options.refresh) {
    const hit = await readEntry<T>(options.key);
    if (hit !== null)
      return hit.brief
        ? { value: hit.value, cached: true, refused: false, ephemeral: true }
        : { value: hit.value, cached: true, refused: false };
  }
  const { value, ephemeral, refused } = await runFlight(
    options.key,
    options.generate,
    clampBriefTtl(options.briefTtlSeconds),
    options.allowCall
  );
  return ephemeral
    ? { value, cached: false, refused, ephemeral: true }
    : { value, cached: false, refused };
}
