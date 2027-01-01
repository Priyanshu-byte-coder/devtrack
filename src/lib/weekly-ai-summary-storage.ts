/**
 * Browser-side copy of the last generated weekly AI summary.
 *
 * The generation cooldown belongs to the authenticated user,
 * while the generated text belongs to a specific account.
 * Legacy entries retain their cooldown but cannot be matched
 * to an account.
 */
const KEY_PREFIX = "devtrack:weekly-ai-summary:";

export interface WeeklySummaryIdentity {
  accountScope: string | null;
}

export interface StoredAiSummary {
  text: string;
  rateLimitReset: Date;
  identity: WeeklySummaryIdentity | null;
}

function storageKey(login: string): string {
  return `${KEY_PREFIX}${login.toLowerCase()}`;
}

function isValidIdentity(value: unknown): value is WeeklySummaryIdentity {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const identity = value as Record<string, unknown>;

  return (
    identity.accountScope === null ||
    (typeof identity.accountScope === "string" &&
      identity.accountScope.length > 0)
  );
}

export function matchesSummaryIdentity(
  stored: WeeklySummaryIdentity | null,
  current: WeeklySummaryIdentity
): boolean {
  return stored !== null && stored.accountScope === current.accountScope;
}

export function storeAiSummary(
  login: string,
  text: string,
  rateLimitReset: Date,
  identity: WeeklySummaryIdentity
): void {
  if (typeof window === "undefined") return;

  if (
    !text ||
    Number.isNaN(rateLimitReset.getTime()) ||
    !isValidIdentity(identity)
  ) {
    return;
  }

  try {
    window.localStorage.setItem(
      storageKey(login),
      JSON.stringify({
        text,
        rateLimitReset: rateLimitReset.toISOString(),
        identity,
      })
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
      identity?: unknown;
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

    return {
      text: parsed.text,
      rateLimitReset,
      identity: isValidIdentity(parsed.identity) ? parsed.identity : null,
    };
  } catch {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Storage blocked: nothing to clean up.
    }

    return null;
  }
}

/** Removes every account's saved summary, for sign-out. */
export function clearStoredAiSummaries(): void {
  if (typeof window === "undefined") return;

  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(KEY_PREFIX)) window.localStorage.removeItem(key);
    }
  } catch {
    // Storage blocked: nothing to clean up.
  }
}
