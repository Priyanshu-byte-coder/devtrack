import { githubRequest } from "@/lib/github-request";
import { leaderboardWeekStart } from "@/lib/leaderboard-period";
/**
 * Weekly digest service — data aggregation and unsubscribe token utilities.
 *
 * Metric fetching delegates entirely to the functions already exported from
 * public-profile-data.ts so there is no duplicated GitHub API logic here.
 * Each metric is fetched independently and failures are silently absorbed so
 * that a GitHub rate-limit or network error for one data source does not
 * block the rest of the digest or cancel the send.
 *
 * Unsubscribe tokens are deterministic HMAC-SHA256 digests of the user ID,
 * which means:
 *   • No database row is required to verify a token.
 *   • Tokens are unique per user (a token for user A cannot unsubscribe user B).
 *   • Tokens do not expire — unsubscribing is an idempotent action.
 */

import { createHmac, timingSafeEqual } from "crypto";
import type { Tier } from "@/lib/gamification/scoring";
import {
  fetchPublicStreak,
  fetchPublicContributions,
  fetchPublicTopLanguages,
  fetchPublicTopRepos,
} from "@/lib/public-profile-data";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface DigestStreak {
  /** Unknown when the streak lookup failed. */
  current: number | null;
  /** Unknown when the metrics come from the leaderboard, which keeps only the current streak. */
  longest: number | null;
  lastCommitDate: string | null;
}

export interface DigestTopRepo {
  name: string;
  commits: number;
  url: string;
}

export interface DigestLanguage {
  name: string;
  percentage: number;
}

export interface DigestMetrics {
  streak: DigestStreak;
  weeklyCommits: number;
  weeklyActiveDays: number;
  /** Unknown when the pull request search failed. */
  prsThisWeek: number | null;
  topLanguages: DigestLanguage[];
  topRepos: DigestTopRepo[];
  /** Place on the weekly leaderboard, by score, when the numbers came from it. */
  weeklyRank?: { rank: number; players: number; tier?: Tier };
}

// ─── Metric aggregation ───────────────────────────────────────────────────────

const GITHUB_API = "https://api.github.com";

/**
 * Fetch the number of pull requests the user merged during the past 7 days.
 * Errors remain unavailable so the email can show its dashboard-link fallback.
 */
export async function fetchWeeklyMergedPrs(
  githubLogin: string,
  token: string
): Promise<number> {
  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 7);
  const weekAgoStr = weekAgo.toISOString().slice(0, 10);

  try {
    const res = await githubRequest(
      `${GITHUB_API}/search/issues?q=type:pr+author:${githubLogin}+is:merged+merged:>=${weekAgoStr}&per_page=1`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
        },
        cache: "no-store",
      }
    );
    if (!res.ok) throw new Error("Weekly PR count unavailable");
    const data = (await res.json()) as { total_count?: number };
    return data.total_count ?? 0;
  } catch (error) {
    throw error;
  }
}

/**
 * Count opened PR contributions using the same UTC window and GitHub
 * contribution metric as the weekly leaderboard. This avoids a search
 * request per board player and keeps the fallback definition consistent.
 */
export async function fetchWeeklyOpenedPrs(
  githubLogin: string,
  token: string
): Promise<number> {
  const response = await githubRequest("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: `query DigestOpenedPrs($login: String!, $from: DateTime!) {
        user(login: $login) {
          contributionsCollection(from: $from) { totalPullRequestContributions }
        }
      }`,
      variables: {
        login: githubLogin,
        from: `${leaderboardWeekStart()}T00:00:00Z`,
      },
    }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Weekly opened PR count unavailable");
  const result = (await response.json()) as {
    errors?: unknown[];
    data?: {
      user?: {
        contributionsCollection?: { totalPullRequestContributions?: number };
      } | null;
    };
  };
  const count =
    result.data?.user?.contributionsCollection?.totalPullRequestContributions;
  if (
    result.errors?.length ||
    typeof count !== "number" ||
    !Number.isFinite(count) ||
    count < 0
  )
    throw new Error("Weekly opened PR count unavailable");
  return count;
}

/**
 * Aggregate the weekly digest metrics for a single user.
 *
 * Metric requests run concurrently through the shared GitHub transport.
 * Incomplete metrics fail instead of becoming zero; the email sender can use
 * its explicit unavailable-metrics fallback.
 */
export async function buildDigestMetrics(
  githubLogin: string,
  token: string,
  member?: { id: string; timezone?: string | null }
): Promise<DigestMetrics> {
  const [
    streakResult,
    contributionsResult,
    languagesResult,
    reposResult,
    prsResult,
  ] = await Promise.allSettled([
    // The streak the badge and profile show (contribution days, freezes and
    // the member's timezone), not one counted from this token's view.
    fetchPublicStreak(githubLogin, member),
    // The helpers subtract this many days and include the cutoff date, so
    // 6 gives the displayed seven-day week (today and the six days before
    // it), matching leaderboardWeekStart. Passing 7 counted the day before.
    fetchPublicContributions(githubLogin, token, 6),
    fetchPublicTopLanguages(githubLogin, token),
    fetchPublicTopRepos(githubLogin, token, 6),
    fetchWeeklyOpenedPrs(githubLogin, token),
  ]);

  // The week's commits are the point of the digest: if they're missing or
  // partial, send it without numbers rather than with wrong ones.
  if (
    contributionsResult.status === "rejected" ||
    contributionsResult.value.complete === false
  ) {
    throw new Error("Weekly digest metrics unavailable or incomplete");
  }

  // The rest is best-effort: GitHub search often flags results incomplete,
  // and failing on that left the most active users with an empty digest. A
  // streak that couldn't be counted is left out rather than sent as 0.
  const streak: DigestStreak =
    streakResult.status === "fulfilled" &&
    streakResult.value.complete !== false
      ? {
          current: streakResult.value.current,
          longest: Math.max(
            streakResult.value.longest,
            streakResult.value.current
          ),
          lastCommitDate: streakResult.value.lastCommitDate,
        }
      : { current: null, longest: null, lastCommitDate: null };

  const contributions = contributionsResult.value;

  const weeklyCommits = contributions.total;
  // The search window spans today and the 6 days before it.
  const weeklyActiveDays = Math.min(Object.keys(contributions.data).length, 7);

  const topLanguages: DigestLanguage[] =
    languagesResult.status === "fulfilled"
      ? languagesResult.value
          .slice(0, 5)
          .map((l) => ({ name: l.name, percentage: l.percentage }))
      : [];

  const topRepos: DigestTopRepo[] =
    reposResult.status === "fulfilled" ? reposResult.value.slice(0, 3) : [];

  const prsThisWeek = prsResult.status === "fulfilled" ? prsResult.value : null;

  return {
    streak,
    weeklyCommits,
    weeklyActiveDays,
    prsThisWeek,
    topLanguages,
    topRepos,
  };
}

/** One player's week as the leaderboard already computed it. */
export interface DigestBoardEntry {
  commits: number;
  prs: number;
  streak: number;
  activeDays?: number;
  tier?: Tier;
}

/**
 * Digest numbers from the weekly leaderboard instead of fresh GitHub searches.
 * They match what the site shows (private contributions included) and cost
 * one GitHub REST call for languages instead of 5 to 12 searches: GitHub allows
 * only 30 searches a minute, so searching per user rate-limited most of a run.
 * Top repos need search, so they're left out here.
 */
export async function buildDigestMetricsFromBoard(
  entry: DigestBoardEntry,
  githubLogin: string,
  token?: string,
  place?: { rank: number; players: number }
): Promise<DigestMetrics> {
  let topLanguages: DigestLanguage[] = [];
  if (token) {
    try {
      topLanguages = (await fetchPublicTopLanguages(githubLogin, token))
        .slice(0, 5)
        .map((l) => ({ name: l.name, percentage: l.percentage }));
    } catch {
      // Languages are decoration; the email goes without them.
    }
  }
  return {
    streak: { current: entry.streak, longest: null, lastCommitDate: null },
    weeklyCommits: entry.commits,
    // The board's week spans today and the 7 days before it.
    weeklyActiveDays: Math.min(entry.activeDays ?? 0, 7),
    prsThisWeek: entry.prs,
    topLanguages,
    topRepos: [],
    ...(place && { weeklyRank: { ...place, tier: entry.tier } }),
  };
}

// ─── Unsubscribe tokens ───────────────────────────────────────────────────────

const UNSUBSCRIBE_SCOPE = "weekly-digest-unsubscribe-v1";

/**
 * Resolve the HMAC secret used to sign unsubscribe tokens.
 *
 * Prefers the dedicated DIGEST_UNSUBSCRIBE_SECRET environment variable so
 * rotating it invalidates all outstanding tokens without touching NextAuth.
 * Falls back to NEXTAUTH_SECRET for deployments that have not set the
 * dedicated variable.
 */
function getUnsubscribeSecret(): string {
  const secret =
    process.env.DIGEST_UNSUBSCRIBE_SECRET ?? process.env.NEXTAUTH_SECRET ?? "";
  if (!secret) {
    throw new Error(
      "DIGEST_UNSUBSCRIBE_SECRET or NEXTAUTH_SECRET must be set to generate unsubscribe links"
    );
  }
  return secret;
}

/**
 * Generate a deterministic HMAC-SHA256 token for the given user ID.
 * The token is hex-encoded and safe to include in a URL query parameter.
 */
export function generateUnsubscribeToken(userId: string): string {
  const secret = getUnsubscribeSecret();
  return createHmac("sha256", secret)
    .update(`${UNSUBSCRIBE_SCOPE}:${userId}`)
    .digest("hex");
}

/**
 * Verify that `token` is the correct unsubscribe token for `userId`.
 * Uses a constant-time comparison to prevent timing attacks.
 */
export function verifyUnsubscribeToken(userId: string, token: string): boolean {
  try {
    const expected = generateUnsubscribeToken(userId);
    if (expected.length !== token.length) return false;
    return timingSafeEqual(
      Buffer.from(expected, "utf8"),
      Buffer.from(token, "utf8")
    );
  } catch {
    return false;
  }
}

/**
 * Build the full unsubscribe URL for a given user.
 * Falls back to a relative path when NEXTAUTH_URL is not configured so the
 * link still works in self-hosted deployments that use a reverse proxy.
 */
export function buildUnsubscribeUrl(userId: string): string {
  const token = generateUnsubscribeToken(userId);
  const base = (process.env.NEXTAUTH_URL ?? "").replace(/\/$/, "");
  return `${base}/api/unsubscribe?uid=${encodeURIComponent(userId)}&token=${token}`;
}
