import { decryptToken } from "@/lib/crypto";
import { utcToLocalDate } from "@/lib/date-utils";
import { logError } from "@/lib/error-handler";
import { supabaseAdmin } from "@/lib/supabase";

/**
 * GitLab.com support for the contribution charts. A user connects a personal
 * access token with the read_api scope in Settings; the charts then show their
 * GitLab pushes next to their GitHub commits. GitLab never counts toward the
 * leaderboard, score, XP or streak.
 *
 * Plain fetch is used on purpose: githubRequest's caching and rate-limit
 * cooldowns are specific to GitHub.
 */

export const GITLAB_API_URL = "https://gitlab.com/api/v4";

const GITLAB_TIMEOUT_MS = 10_000;
// 10 pages of 100 push events per chart range is plenty for one person.
const MAX_EVENT_PAGES = 10;

export interface GitLabUser {
  id: number;
  username: string;
}

interface GitLabPushEvent {
  created_at?: string;
  push_data?: { commit_count?: number };
}

function gitlabFetch(token: string, path: string): Promise<Response> {
  return fetch(`${GITLAB_API_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(GITLAB_TIMEOUT_MS),
  });
}

function shiftDateKey(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Returns the token's GitLab user when the token works and can read push
 * events (read_api). A read_user-only token passes /user but fails /events,
 * which would otherwise connect fine and then never show anything.
 */
export async function verifyGitLabToken(
  token: string
): Promise<GitLabUser | null> {
  try {
    const userResponse = await gitlabFetch(token, "/user");
    if (!userResponse.ok) return null;
    const user = (await userResponse.json()) as Partial<GitLabUser>;
    if (typeof user.id !== "number" || typeof user.username !== "string") {
      return null;
    }

    const eventsResponse = await gitlabFetch(token, "/events?per_page=1");
    if (!eventsResponse.ok) return null;

    return { id: user.id, username: user.username };
  } catch {
    return null;
  }
}

/**
 * Commits pushed to GitLab per local day (YYYY-MM-DD in `timeZone`), from
 * `since` through `until` inclusive (or through today when `until` is
 * omitted). Throws when GitLab answers with an error, so callers can leave
 * GitLab out instead of showing a partial count as complete.
 */
export async function fetchGitLabPushCounts(
  token: string,
  options: { since: string; until?: string; timeZone: string }
): Promise<Record<string, number>> {
  const { since, until, timeZone } = options;
  const counts: Record<string, number> = {};

  // GitLab's after/before take UTC dates and are exclusive. Two days of
  // padding covers every time zone offset; exact local dates are kept below.
  const params = new URLSearchParams({
    action: "pushed",
    per_page: "100",
    after: shiftDateKey(since, -2),
  });
  if (until) params.set("before", shiftDateKey(until, 2));

  for (let page = 1; page <= MAX_EVENT_PAGES; page++) {
    params.set("page", String(page));
    const response = await gitlabFetch(token, `/events?${params}`);
    if (!response.ok) {
      throw new Error(`GitLab events request failed (${response.status})`);
    }

    const events = (await response.json()) as GitLabPushEvent[];
    for (const event of events) {
      const commitCount = event.push_data?.commit_count ?? 0;
      if (!event.created_at || commitCount <= 0) continue;

      const day = utcToLocalDate(event.created_at, timeZone);
      if (day < since || (until && day > until)) continue;
      counts[day] = (counts[day] ?? 0) + commitCount;
    }

    if (!response.headers.get("x-next-page")) break;
  }

  return counts;
}

/**
 * The user's stored GitLab token, or null when none is connected, the row
 * can't be read or the token can't be decrypted.
 */
export async function loadGitLabCredential(
  userId: string
): Promise<{ token: string; gitlabUserId: number } | null> {
  const { data, error } = await supabaseAdmin
    .from("gitlab_credentials")
    .select("gitlab_user_id, access_token, token_iv")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    logError(error, {
      endpoint: "/api/metrics/contributions",
      operation: "loadGitLabCredential",
    });
    return null;
  }
  if (!data) return null;

  const token = decryptToken(data.access_token, data.token_iv);
  return token ? { token, gitlabUserId: data.gitlab_user_id } : null;
}
