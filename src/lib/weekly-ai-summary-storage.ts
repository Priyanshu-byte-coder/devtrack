/**
 * Browser-side copy of the last generated weekly AI summary.
 *
 * /api/ai/weekly-summary allows one generation per 24 hours and does not keep
 * the text it returns. Without a copy, a reload inside that window leaves the
 * user with only the "already generated today" notice and no way to read the
 * summary they generated. The copy lives exactly as long as the rate-limit
 * window: once a new summary can be generated, the old one is dropped.
 */

const KEY_PREFIX = "devtrack:weekly-ai-summary:";

export interface StoredAiSummary {
  text: string;
  rateLimitReset: Date;
}

// Keyed by GitHub login so a shared browser never shows one account's
// summary to another.
function storageKey(login: string): string {
  return `${KEY_PREFIX}${login.toLowerCase()}`;
}

export function storeAiSummary(
  login: string,
  text: string,
  rateLimitReset: Date
): void {
  if (typeof window === "undefined") return;
  if (!text || Number.isNaN(rateLimitReset.getTime())) return;
  try {
    window.localStorage.setItem(
      storageKey(login),
      JSON.stringify({ text, rateLimitReset: rateLimitReset.toISOString() })
    );
  } catch {
    // Storage full or blocked: the summary still shows for this page view.
  }
}

export function readStoredAiSummary(
  login: string,
  now: number = Date.now()
): StoredAiSummary | null {
  if (typeof window === "undefined") return null;
  const key = storageKey(login);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as {
      text?: unknown;
      rateLimitReset?: unknown;
    } | null;
    const rateLimitReset =
      typeof parsed?.rateLimitReset === "string"
        ? new Date(parsed.rateLimitReset)
        : null;

    if (
      typeof parsed?.text !== "string" ||
      !parsed.text ||
      !rateLimitReset ||
      Number.isNaN(rateLimitReset.getTime()) ||
      rateLimitReset.getTime() <= now
    ) {
      window.localStorage.removeItem(key);
      return null;
    }

    return { text: parsed.text, rateLimitReset };
  } catch {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Storage blocked: nothing to clean up.
    }
    return null;
  }
}
