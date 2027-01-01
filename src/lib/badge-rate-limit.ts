import { NextRequest } from "next/server";
import { getClientIp } from "@/lib/rate-limit";

const WINDOW_MS = 60 * 1000;

/**
 * Requests per minute per IP. "live" badges call the GitHub API, so the limit
 * protects its quota. "stored" ones only read DevTrack's own data, and every
 * README view reaches us from a few GitHub proxy addresses, so they get room.
 */
const LIMITS = { live: 20, stored: 120 } as const;
export type BadgeSource = keyof typeof LIMITS;

// Sliding window counter entry — O(1) per client instead of O(N) timestamps.
type Entry = {
  prevCount: number; // requests counted in the previous window
  currCount: number; // requests counted in the current window
  windowStart: number; // epoch ms, quantized to WINDOW_MS boundaries
};

const store = new Map<string, Entry>();

export type BadgeRateLimitResult = {
  allowed: boolean;
  remaining: number;
  reset: number;
};

let lastPrune = Date.now();

function pruneStore(now: number): void {
  if (store.size < 500) return;
  if (now - lastPrune < 60000) return; // Only prune once per minute
  lastPrune = now;
  const cutoff = now - WINDOW_MS;
  for (const [key, entry] of store) {
    if (entry.windowStart < cutoff) store.delete(key);
  }
}

export function checkBadgeRateLimit(
  ip: string,
  source: BadgeSource = "live"
): BadgeRateLimitResult {
  const limit = LIMITS[source];
  const now = Date.now();
  pruneStore(now);

  const windowStart = Math.floor(now / WINDOW_MS) * WINDOW_MS;
  const reset = Math.ceil((windowStart + WINDOW_MS) / 1000);

  // Skip throttling when TRUSTED_PROXY=none resolves all visitors to "unknown";
  // otherwise one caller's requests would block badges globally.
  if (!ip || ip === "unknown") {
    return { allowed: true, remaining: limit, reset };
  }

  const key = `badge:${source}:${ip}`;

  let entry = store.get(key);

  if (!entry || entry.windowStart < windowStart - WINDOW_MS) {
    entry = { prevCount: 0, currCount: 0, windowStart };
  } else if (entry.windowStart < windowStart) {
    entry = { prevCount: entry.currCount, currCount: 0, windowStart };
  }

  const elapsed = now - windowStart;
  const prevWeight = 1 - elapsed / WINDOW_MS;
  const estimate = Math.floor(entry.prevCount * prevWeight) + entry.currCount;

  if (estimate >= limit) {
    store.set(key, entry);
    return { allowed: false, remaining: 0, reset };
  }

  entry = { ...entry, currCount: entry.currCount + 1 };
  store.set(key, entry);
  const remaining = Math.max(
    0,
    limit - Math.floor(entry.prevCount * prevWeight) - entry.currCount
  );
  return { allowed: true, remaining, reset };
}

export function getBadgeClientIp(req: NextRequest): string {
  // Only the trusted proxy's header (TRUSTED_PROXY). Reading both hosts'
  // headers let a client on one host send the other host's header with any
  // value and get a fresh rate-limit bucket on every request.
  return getClientIp(req);
}
