/**
 * Browser storage that belongs to one signed-in user. Keys carry the user's id
 * so a shared browser never shows one account's data to the next.
 */
import { clearStoredAiSummaries } from "@/lib/weekly-ai-summary-storage";

export const TODAY_GOAL_PREFIX = "devtrack_today_goal_";
export const BOOKMARKS_KEY = "devtrack_bookmarked_repos";

/**
 * Reads a per-user key. A value saved before keys carried the user id is moved
 * to the new key once and the old one is deleted.
 */
export function readUserItem(key: string, legacyKey: string): string | null {
  const legacy = window.localStorage.getItem(legacyKey);
  if (legacy !== null) {
    if (window.localStorage.getItem(key) === null) {
      window.localStorage.setItem(key, legacy);
    }
    window.localStorage.removeItem(legacyKey);
  }
  return window.localStorage.getItem(key);
}

/**
 * Call before signing out: removes today's goal and AI summaries. Bookmarks
 * live only in this browser and are already keyed by user, so they stay unless
 * the account itself is being deleted (`includeBookmarks`).
 */
export function clearUserStorage({
  includeBookmarks = false,
}: { includeBookmarks?: boolean } = {}): void {
  clearStoredAiSummaries();
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (
        key.startsWith(TODAY_GOAL_PREFIX) ||
        (includeBookmarks && key.startsWith(BOOKMARKS_KEY))
      ) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // Storage blocked: nothing was saved there.
  }
}
