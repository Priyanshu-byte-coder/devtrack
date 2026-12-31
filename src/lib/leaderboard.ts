import {
  LEADERBOARD_COHORT_ORDER,
  MAX_LEADERBOARD_PLAYERS,
} from "@/lib/leaderboard-cohort";
import { githubRequest } from "@/lib/github-request";
import { parseLeaderboardLanguage } from "@/lib/leaderboard-languages";
import { supabaseAdmin } from "@/lib/supabase";
import { decryptToken } from "@/lib/crypto";
import { dateDiffDays, toDateStr } from "@/lib/date-utils";
import { leaderboardWeekStart } from "@/lib/leaderboard-period";
import { legacyLeaderboardScore } from "@/lib/gamification/ranking";
import {
  cacheGet,
  cacheGetMany,
  cacheSet,
  cacheDelete,
  invalidateLeaderboardCache,
} from "@/lib/metrics-cache";
import {
  pruneExpiredLeaderboardCache,
  type LeaderboardCacheEntry,
} from "@/lib/leaderboard-cache";
import { unstable_cache, revalidateTag } from "next/cache";
import { resolveServerGitHubToken } from "@/lib/github-app";
import {
  DEMO_PLAYERS,
  demoAvatar,
  demoStats,
  isLeaderboardDemo,
} from "@/lib/leaderboard-demo";
import {
  levelFromXp,
  scoreCohort,
  tierForScore,
  xpFromTotals,
  type ActivityStats,
  type Tier,
} from "@/lib/gamification/scoring";

export { MAX_LEADERBOARD_PLAYERS } from "@/lib/leaderboard-cohort";

/**
 * How often a board is rebuilt from saved player stats. Each player's GitHub
 * stats refresh every 6 hours at most and ranks snapshot once a day, so an
 * hourly rebuild (3 boards, 72 a day) mostly recomputed the same numbers.
 * A new player still shows up at once: sign-up clears the cache.
 */
export const CACHE_REFRESH_SECONDS = 3 * 3600;
/**
 * How long one player's GitHub stats are reused across board rebuilds. Most
 * players have no stored token, so their stats are fetched with the shared
 * server token; refreshing every one of them hourly spent it on rankings that
 * only snapshot once a day. New players are still fetched straight away.
 */
const PLAYER_STATS_REFRESH_SECONDS = 6 * 3600;
export const CACHE_STALE_SECONDS = 6 * 60 * 60; // 6 hours
/**
 * How long Redis keeps a built board. Visitors are served the saved board
 * even after it stops being fresh (CACHE_REFRESH_SECONDS), and the
 * leaderboard-refresh job rebuilds it: a full build calls GitHub for every
 * player and takes over 30 seconds on Netlify, longer than its edge lets a
 * page request run (2026-12-09: /leaderboard 504, home "Scores
 * unavailable"). Two days covers a missed refresh or two.
 */
export const LEADERBOARD_KEEP_SECONDS = 2 * 24 * 60 * 60;
export const LEADERBOARD_CACHE_KEY = "leaderboard:v1";
export const LEADERBOARD_BUILD_LOCK_KEY = "leaderboard:build-lock:v1";

const GITHUB_API = "https://api.github.com";

export type LeaderboardMetric = "streak" | "commits" | "prs";
export type LeaderboardPeriod = "week" | "month" | "all";
export const LEADERBOARD_PERIODS: readonly LeaderboardPeriod[] = [
  "all",
  "month",
  "week",
];

export interface LeaderboardFilters {
  period?: LeaderboardPeriod;
}

/**
 * An explicit UTC date window for a board, instead of the period's rolling
 * one. Season finalization uses it to score a completed calendar month
 * (#4987); the live week/month/all boards never pass one. Days are
 * YYYY-MM-DD, `endExclusive` is the first day after the window, and
 * `cacheScope` keeps the window's per-player stats apart from the rolling
 * boards' saved stats, so neither can stand in for the other.
 */
export interface LeaderboardWindow {
  start: string;
  endExclusive: string;
  cacheScope: string;
}

export interface PublicUser {
  id: string;
  github_login: string;
  is_sponsor: boolean;
}

export interface LeaderboardEntry {
  id: string;
  rank: number;
  username: string;
  avatarUrl: string;
  profileUrl: string;
  streak: number;
  commits: number;
  prs: number;
  score: number;
  isSponsor: boolean;
  /**
   * Score v2 (0–1000) and its tier, from src/lib/gamification/scoring.ts.
   * Computed alongside the legacy `score` while both run side by side;
   * rankings still use the legacy score until the cutover. Optional because
   * cached payloads built before this field existed may lack it.
   */
  scoreV2?: number;
  tier?: Tier;
  activeDays?: number;
  reviews?: number;
  repos?: number;
  /**
   * Score v2's PR inputs on the week and month boards (see ActivityStats).
   * Anything that re-scores a player, like the next tier plan, needs them to
   * agree with scoreV2.
   */
  mergedPrs?: number;
  selfMergedPrs?: number;
  /** Only on the all-time board, where totals are lifetime. */
  xp?: number;
  level?: number;
}

export interface LeaderboardPayload {
  generatedAt: string;
  refreshSeconds: number;
  leaders: Record<LeaderboardMetric, LeaderboardEntry[]>;
  /** Players a language filter left out because GitHub didn't answer. */
  uncheckedPlayers?: number;
  /**
   * Set when a player joined or left after this board was built. Visitors
   * still see it, but it no longer counts as fresh, so the leaderboard-refresh
   * job rebuilds it on its next run.
   */
  outdated?: boolean;
}

function validateUserConcurrency(value: string | undefined): number {
  const DEFAULT = 5;
  const MIN = 1;
  const MAX = 100;

  if (!value) return DEFAULT;

  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    console.warn(
      `[Leaderboard] Invalid LEADERBOARD_USER_CONCURRENCY: "${value}". Using ${DEFAULT}`
    );
    return DEFAULT;
  }

  if (n < MIN || n > MAX) {
    const clamped = Math.max(MIN, Math.min(MAX, n));
    console.warn(
      `[Leaderboard] LEADERBOARD_USER_CONCURRENCY ${n} outside [${MIN}, ${MAX}], clamping to ${clamped}`
    );
    return clamped;
  }

  if (n !== DEFAULT) {
    console.info(`[Leaderboard] Using custom concurrency: ${n}`);
  }
  return n;
}

const USER_CONCURRENCY = validateUserConcurrency(
  process.env.LEADERBOARD_USER_CONCURRENCY
);

/** Reading cached stats is cheap, so a build walks players faster than it calls GitHub. */
const CACHE_READ_CONCURRENCY = 25;

/**
 * Runs at most `max` tasks at once. A finishing task hands its slot straight
 * to the next one in the queue, so the limit holds under bursts.
 */
function createLimiter(max: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active < max) active++;
    else await new Promise<void>((resolve) => queue.push(resolve));
    try {
      return await task();
    } finally {
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  };
}

/**
 * Every GitHub call a board makes goes through here, including background
 * refreshes of stale player stats, so many at once can't trip GitHub's
 * secondary rate limit.
 */
const githubSlots = createLimiter(USER_CONCURRENCY);

const DEFAULT_PERIOD: LeaderboardPeriod = "month";

// Module-level in-memory cache shared between the server component and API route
// within the same Node.js process (standalone mode).
let _memoryCache = new Map<string, LeaderboardCacheEntry<LeaderboardPayload>>();

/**
 * Checks if a cached leaderboard payload is still fresh based on its generation time.
 * @param payload - The leaderboard payload to check.
 * @returns True if the payload is within the cache refresh window.
 */
export function isFresh(payload: LeaderboardPayload): boolean {
  if (payload.outdated) return false;
  const ts = Date.parse(payload.generatedAt);
  return Number.isFinite(ts) && Date.now() - ts < CACHE_REFRESH_SECONDS * 1000;
}

/**
 * Generates the cache key for the leaderboard based on the given period.
 * @param period - The time period (e.g., 'week', 'month', 'all').
 * @returns The cache key string.
 */
export function getLeaderboardCacheKey(
  period: LeaderboardPeriod = DEFAULT_PERIOD
): string {
  return `${LEADERBOARD_CACHE_KEY}:${period}`;
}

/**
 * Retrieves the in-memory cached leaderboard payload, if it is fresh.
 * @param period - The time period (e.g., 'week', 'month', 'all').
 * @returns The cached payload, or null if missing or stale.
 */
export function getMemoryCachedLeaderboard(
  period: LeaderboardPeriod = DEFAULT_PERIOD
): LeaderboardPayload | null {
  const cacheKey = getLeaderboardCacheKey(period);
  const cached = pruneExpiredLeaderboardCache(_memoryCache.get(cacheKey));

  if (cached && isFresh(cached.payload)) {
    return cached.payload;
  }

  if (!cached) {
    _memoryCache.delete(cacheKey);
  }

  return null;
}

/**
 * Stores a leaderboard payload in the in-memory cache.
 * @param payload - The leaderboard payload to store.
 * @param period - The time period.
 */
export function setMemoryCachedLeaderboard(
  payload: LeaderboardPayload,
  period: LeaderboardPeriod = DEFAULT_PERIOD
): void {
  const cacheKey = getLeaderboardCacheKey(period);
  _memoryCache.set(cacheKey, {
    payload,
    expiresAt: Date.now() + CACHE_REFRESH_SECONDS * 1000,
  });
}

/**
 * The saved board every server shares.
 *
 * cacheGet answers from this process's own copy first, and that copy can be
 * hours behind: another server may have put a new player on the board since.
 * Showing it, or writing it back, would take that player off again for
 * everyone. The own copy only counts when Redis has no board. Throws when
 * Redis can't be read.
 */
async function sharedBoard(
  period: LeaderboardPeriod
): Promise<LeaderboardPayload | null> {
  const key = getLeaderboardCacheKey(period);
  const [shared] = await cacheGetMany<LeaderboardPayload>([key]);
  return shared ?? cacheGet<LeaderboardPayload>(key);
}

/** This process's own copy of a saved board, for when Redis can't be read. */
async function ownBoard(
  period: LeaderboardPeriod
): Promise<LeaderboardPayload | null> {
  try {
    return await cacheGet<LeaderboardPayload>(getLeaderboardCacheKey(period));
  } catch {
    return null;
  }
}

/**
 * A saved board marked as outdated, without the given players.
 *
 * Removing someone needs no GitHub calls: their rows are dropped and the
 * rest move up. Ranks are positions in each list, so renumbering is enough.
 */
export function retireLeaderboard(
  payload: LeaderboardPayload,
  remove: readonly string[] = []
): LeaderboardPayload {
  const gone = new Set(remove.map((login) => login.toLowerCase()));
  const keep = (rows: LeaderboardEntry[]) =>
    rows
      .filter((row) => !gone.has(row.username.toLowerCase()))
      .map((row, i) => ({ ...row, rank: i + 1 }));
  return {
    ...payload,
    leaders: {
      streak: keep(payload.leaders.streak),
      commits: keep(payload.leaders.commits),
      prs: keep(payload.leaders.prs),
    },
    outdated: true,
  };
}

/**
 * Called when a player joins, leaves, or changes whether they're listed.
 *
 * The saved boards are kept, marked as outdated, with anyone in `remove`
 * taken off at once. Deleting them instead (as this did until 2026-12)
 * left every period empty after each sign-up, so the next visitor had to
 * build a board in their own request. A build calls GitHub for every player
 * and takes longer than Netlify lets a request run: /leaderboard returned
 * 504 and the weekly digest timed out. The leaderboard-refresh job rebuilds
 * outdated boards, so a new player shows up on its next run.
 */
export async function clearLeaderboardCache({
  remove = [],
}: { remove?: readonly string[] } = {}): Promise<void> {
  // 1. Keep a copy of each saved board before the keys are cleared.
  const saved = await Promise.all(
    LEADERBOARD_PERIODS.map(async (period) => {
      try {
        return await sharedBoard(period);
      } catch {
        // The own copy, or a visitor would have to build one.
        return ownBoard(period);
      }
    })
  );

  // 2. Drop the module-level in-process cache.
  _memoryCache.clear();

  // 3. Drop the language boards, build locks and process copies.
  await invalidateLeaderboardCache();

  // 4. Put the boards back, outdated and without the players who left.
  await Promise.all(
    LEADERBOARD_PERIODS.map(async (period, i) => {
      const board = saved[i];
      if (!board) return;
      try {
        await cacheSet(
          getLeaderboardCacheKey(period),
          retireLeaderboard(board, remove),
          LEADERBOARD_KEEP_SECONDS
        );
      } catch {
        // Redis down: the next visitor builds, as before.
      }
    })
  );

  // 3. Invalidate Next.js unstable_cache. `expire: 0` drops it outright: an
  // object without `expire` is stale-while-revalidate, which served the old
  // board to the first visitor after someone joined or left.
  revalidateTag("leaderboard", { expire: 0 });
}

/**
 * Puts a player who just joined onto the saved boards straight away, so they
 * see their rank on the dashboard, the leaderboard and their profile without
 * waiting for the refresh job (it runs a few times a day, up to ~10 hours
 * apart overnight). Only the new player's stats are fetched; everyone else's
 * row is reused and score v2 is recomputed for the cohort the way a full
 * build does it. The boards stay outdated, so the refresh job still rebuilds
 * them in full. A period with no saved board, or one the player is already
 * on, is left alone.
 */
export async function addPlayerToBoards(player: PublicUser): Promise<void> {
  let changed = false;
  await Promise.all(
    LEADERBOARD_PERIODS.map(async (period) => {
      const key = getLeaderboardCacheKey(period);
      let saved: LeaderboardPayload | null = null;
      try {
        saved = await sharedBoard(period);
      } catch {
        return; // Redis down: the refresh job adds them.
      }
      if (!saved) return;

      // Every list holds every player; one is enough. Keep the first row for
      // an id, like the site does.
      const seen = new Set<string>();
      const others = saved.leaders.commits.filter((row) => {
        if (seen.has(row.id)) return false;
        seen.add(row.id);
        return true;
      });
      if (seen.has(player.id)) return;

      const [row] = await leaderboardPlayerRows([player], period);
      if (!row) return;
      const rows = [...others.map((r) => ({ ...r })), row];
      const payload: LeaderboardPayload = {
        ...assembleLeaderboard(rows, period, new Date(saved.generatedAt)),
        ...(saved.uncheckedPlayers === undefined
          ? {}
          : { uncheckedPlayers: saved.uncheckedPlayers }),
        outdated: true,
      };
      try {
        await cacheSet(key, payload, LEADERBOARD_KEEP_SECONDS);
        changed = true;
      } catch {
        // Not saved: the refresh job adds them.
      }
    })
  );
  if (!changed) return;
  _memoryCache.clear();
  revalidateTag("leaderboard", { expire: 0 });
}

/**
 * Maps `items` with at most `concurrency` mappers running at once.
 *
 * With a `deadline`, no item starts after it (except the first, so every
 * call makes progress) and the results are the finished prefix: items are
 * started in order and every started one is awaited.
 */
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
  deadline?: number
): Promise<R[]> {
  const safe =
    Number.isFinite(concurrency) && concurrency > 0
      ? Math.floor(concurrency)
      : 1;
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      if (deadline !== undefined && cursor > 0 && Date.now() >= deadline)
        return;
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await mapper(items[i], i);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(safe, items.length) }, worker)
  );
  return deadline === undefined
    ? results
    : results.slice(0, Math.min(cursor, items.length));
}

async function fetchGitHubJson<T>(
  path: string,
  token: string | undefined = process.env.GITHUB_TOKEN,
  /** Told the HTTP status of a failed request, or nothing if none arrived. */
  onFailure?: (status?: number) => void
): Promise<T | null> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const res = await githubRequest(`${GITHUB_API}${path}`, {
      headers,
      next: { revalidate: 3600 },
    });
    if (!res.ok) {
      console.error("[Leaderboard] GitHub request failed:", path, res.status);
      onFailure?.(res.status);
      return null;
    }
    return (await res.json()) as T;
  } catch (err) {
    console.error("[Leaderboard] GitHub fetch error:", path, err);
    onFailure?.();
    return null;
  }
}

function calculateCurrentStreak(
  commitDates: string[],
  /** The day the streak is judged on; today for the live boards. */
  asOfDay: string = toDateStr(new Date())
): number {
  const days = Array.from(
    new Set(commitDates.map((d) => d.slice(0, 10)))
  ).sort();
  if (days.length === 0) return 0;

  let runLength = 1;
  const runs: { end: string; length: number }[] = [];
  for (let i = 1; i < days.length; i++) {
    if (dateDiffDays(days[i - 1], days[i]) === 1) {
      runLength++;
    } else {
      runs.push({ end: days[i - 1], length: runLength });
      runLength = 1;
    }
  }
  runs.push({ end: days[days.length - 1], length: runLength });

  const yesterday = toDateStr(
    new Date(Date.parse(`${asOfDay}T00:00:00Z`) - 86400000)
  );
  const latest = runs[runs.length - 1];
  return latest.end === asOfDay || latest.end === yesterday
    ? latest.length
    : 0;
}

function getPeriodSince(
  period: LeaderboardPeriod,
  asOf = Date.now()
): string | undefined {
  if (period === "all") {
    return undefined;
  }

  if (period === "week") return leaderboardWeekStart(asOf);
  return toDateStr(new Date(asOf - 29 * 86400000));
}

export type UserStats = Pick<ActivityStats, "mergedPrs" | "selfMergedPrs"> & {
  streak: number;
  commits: number;
  prs: number;
  /** Days with a contribution since the period start (last 365 days for all time). */
  activeDays: number;
  reviews: number;
  repos: number;
};

/**
 * Week and month also ask for each PR's outcome: who merged it and who
 * approved it. Only the newest 100 PRs of the period are read, so merged PRs
 * are missed only behind 100 newer ones, and the impact target is far lower.
 */
const contributionsQuery = (yearAgo: string, bounded: boolean) => `
query LeaderboardStats($login: String!, $yearAgo: DateTime!, $from: DateTime!${bounded ? ", $to: DateTime!" : ""}, $prOutcomes: Boolean!) {
  user(login: $login) {
    year: contributionsCollection(from: $yearAgo) {
      contributionYears
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
    }
    ${readmeWindowFields(yearAgo)}
    period: contributionsCollection(from: $from${bounded ? ", to: $to" : ""}) {
      totalCommitContributions
      totalPullRequestContributions
      totalPullRequestReviewContributions
      totalRepositoriesWithContributedCommits
      pullRequestContributions(first: 100) @include(if: $prOutcomes) {
        nodes {
          pullRequest {
            merged
            mergedBy { __typename login }
            reviews(states: APPROVED, first: 5) { nodes { author { __typename login } } }
          }
        }
      }
    }
  }
}`;

type Totals = {
  totalCommitContributions: number;
  totalPullRequestContributions: number;
  totalPullRequestReviewContributions?: number;
  totalRepositoriesWithContributedCommits?: number;
  pullRequestContributions?: {
    nodes: Array<{
      pullRequest: {
        merged: boolean;
        mergedBy: GitHubActor | null;
        // GitHub's schema lets the connection, its list and its items be null.
        reviews: {
          nodes: Array<{ author: GitHubActor | null } | null> | null;
        } | null;
      };
    }>;
  };
};

type GitHubActor = { __typename: string; login: string };

/**
 * Merged PRs, split by whether another person accepted them: merged or
 * approved by a user other than the author. Bots don't count, since anyone can
 * point a merge bot or an approving workflow at their own repository, and
 * checking people rather than the repository owner also covers organizations
 * the author controls. Only the first 5 approvals are read; a person's
 * approval behind 5 bot ones is missed and the PR gets the reduced credit.
 */
function countMergedPrs(
  username: string,
  contributions: NonNullable<Totals["pullRequestContributions"]>
): Pick<UserStats, "mergedPrs" | "selfMergedPrs"> {
  const isOtherPerson = (actor: GitHubActor | null) =>
    actor?.__typename === "User" &&
    actor.login.toLowerCase() !== username.toLowerCase();
  let mergedPrs = 0;
  let selfMergedPrs = 0;
  for (const { pullRequest } of contributions.nodes) {
    if (!pullRequest.merged) continue;
    if (
      isOtherPerson(pullRequest.mergedBy) ||
      pullRequest.reviews?.nodes?.some((review) =>
        isOtherPerson(review?.author ?? null)
      )
    )
      mergedPrs++;
    else selfMergedPrs++;
  }
  return { mergedPrs, selfMergedPrs };
}

export type RepoCommitContributions = {
  repository: { nameWithOwner: string };
  contributions: {
    totalCount: number;
    nodes: Array<{ occurredAt: string; commitCount: number }>;
  };
};

/**
 * GitHub lists at most 100 days of commits per repository, so a year is read
 * in four windows shorter than that. Together they cover 368 days: the year,
 * today, and the day ahead that time zones east of UTC can be on.
 */
const README_WINDOW_DAYS = 92;
const README_WINDOWS = [0, 1, 2, 3] as const;

export type ReadmeWindows = {
  [alias in `readme${(typeof README_WINDOWS)[number]}`]?: {
    commitContributionsByRepository: RepoCommitContributions[];
  };
};

/**
 * GraphQL fields of `user` with the year's commits by repository, for
 * readmeWindowRepos. GitHub can't filter them to one repository, so each
 * window asks for the most it allows, 100: a README edited by hand is often
 * outside the busiest ten (#5512).
 */
export function readmeWindowFields(yearAgo: string): string {
  const windowMs = README_WINDOW_DAYS * 86400000;
  return README_WINDOWS.map((i) => {
    // Whole UTC days, so no day falls in two windows.
    const start = Date.parse(yearAgo.slice(0, 10)) + i * windowMs;
    const from = new Date(start).toISOString();
    const to = new Date(start + windowMs - 1000).toISOString();
    return `readme${i}: contributionsCollection(from: "${from}", to: "${to}") {
      commitContributionsByRepository(maxRepositories: 100) {
        repository { nameWithOwner }
        contributions(first: 100, orderBy: { field: OCCURRED_AT, direction: DESC }) {
          totalCount
          nodes { occurredAt commitCount }
        }
      }
    }`;
  }).join("\n    ");
}

/** Every window's repositories; one appears once per window it has commits in. */
export function readmeWindowRepos(
  user: ReadmeWindows
): RepoCommitContributions[] {
  return README_WINDOWS.flatMap(
    (i) => user[`readme${i}`]?.commitContributionsByRepository ?? []
  );
}

/**
 * Commits to the player's profile README (`login/login`), per day.
 *
 * That repo is a showcase page, and "auto-update my README" workflows commit
 * to it on a schedule. On the live board a 366-day streak was nothing but
 * README commits, so they don't count as coding: not as commits, not as a
 * repository, and a day with only README commits doesn't keep a streak alive.
 *
 * Read from the same request as the calendar (no extra API call).
 */
export function profileReadmeCommits(
  login: string,
  repos: RepoCommitContributions[] | undefined
): Map<string, number> {
  const byDay = new Map<string, number>();
  const readme = `${login}/${login}`.toLowerCase();
  for (const { repository, contributions } of repos ?? []) {
    if (repository.nameWithOwner.toLowerCase() !== readme) continue;
    for (const node of contributions.nodes) {
      const day = node.occurredAt.slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0) + node.commitCount);
    }
  }
  return byDay;
}

async function githubGraphQLData<T>(
  query: string,
  variables: Record<string, unknown>,
  token: string
): Promise<T | null> {
  try {
    const res = await githubRequest("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) {
      console.error("[Leaderboard] GitHub GraphQL failed:", res.status);
      return null;
    }
    const json = (await res.json()) as { data?: T };
    return json.data ?? null;
  } catch (err) {
    console.error("[Leaderboard] GitHub GraphQL error:", err);
    return null;
  }
}

/**
 * Streak, commits and PRs from GitHub's contribution data: two GraphQL
 * requests at most per user. Paging a year of commit search per user tripped
 * GitHub's secondary rate limit and left the leaderboard empty.
 */
async function fetchUserStats(
  username: string,
  token: string,
  periodStart?: string,
  /** First day after the window, for a bounded (season) build. */
  periodEndExclusive?: string
): Promise<UserStats | null> {
  const yearAgo = new Date(Date.now() - 365 * 86400000).toISOString();
  const data = await githubGraphQLData<{
    user:
      | ({
          year: {
            contributionYears: number[];
            contributionCalendar: {
              weeks: Array<{
                contributionDays: Array<{
                  date: string;
                  contributionCount: number;
                }>;
              }>;
            };
          };
          period: Totals;
        } & ReadmeWindows)
      | null;
  }>(
    contributionsQuery(yearAgo, Boolean(periodEndExclusive)),
    {
      login: username,
      yearAgo,
      from: periodStart ? `${periodStart}T00:00:00Z` : yearAgo,
      // GitHub's `to` is inclusive, so the window ends a second before the
      // first day after it: activity on that day belongs to the next
      // season, never this one.
      ...(periodEndExclusive
        ? {
            to: new Date(
              Date.parse(`${periodEndExclusive}T00:00:00Z`) - 1000
            ).toISOString(),
          }
        : {}),
      // All time sums per-year totals, so it keeps counting opened PRs.
      prOutcomes: Boolean(periodStart),
    },
    token
  );
  if (!data?.user) return null;

  const readmeByDay = profileReadmeCommits(
    username,
    readmeWindowRepos(data.user)
  );
  // A day counts when there was more than README commits on it.
  const activeDays = data.user.year.contributionCalendar.weeks
    .flatMap((week) => week.contributionDays)
    .filter((day) => day.contributionCount > (readmeByDay.get(day.date) ?? 0))
    .map((day) => day.date);
  const activeDaysInPeriod = periodStart
    ? activeDays.filter(
        (date) =>
          date >= periodStart &&
          (!periodEndExclusive || date < periodEndExclusive)
      ).length
    : activeDays.length;
  let {
    totalCommitContributions: commits,
    totalPullRequestContributions: prs,
  } = data.user.period;
  let reviews = data.user.period.totalPullRequestReviewContributions ?? 0;
  // Repositories over the last year, even for all time: summing per-year
  // counts would count the same repository once per year.
  let repos = data.user.period.totalRepositoriesWithContributedCommits ?? 0;

  // Week and month boards drop README commits and the README repo itself.
  // All time keeps GitHub's lifetime totals: XP is built from them and must
  // never go down.
  if (periodStart) {
    let readmeCommits = 0;
    for (const [day, count] of readmeByDay)
      if (
        day >= periodStart &&
        (!periodEndExclusive || day < periodEndExclusive)
      )
        readmeCommits += count;
    if (readmeCommits > 0) {
      commits = Math.max(0, commits - readmeCommits);
      repos = Math.max(0, repos - 1);
    }
  }

  const prContributions = data.user.period.pullRequestContributions;
  // Only present for week and month: the query asks for it with `prOutcomes`.
  const merged = prContributions
    ? countMergedPrs(username, prContributions)
    : {};

  // All time: GitHub reports contributions per calendar year.
  if (!periodStart) {
    const years = data.user.year.contributionYears;
    const fields = years
      .map(
        (y) =>
          `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") { totalCommitContributions totalPullRequestContributions totalPullRequestReviewContributions }`
      )
      .join(" ");
    const all = years.length
      ? await githubGraphQLData<{ user: Record<string, Totals> | null }>(
          `query LeaderboardAllTime($login: String!) { user(login: $login) { ${fields} } }`,
          { login: username },
          token
        )
      : null;
    // Without the lifetime totals this would pass off the last year's as
    // all-time and save them as good: one timed-out request cut a player's
    // 1,190 lifetime commits to 212 and their score by 200. A failed lookup
    // instead, so the caller tries the shared token, then the saved stats.
    if (years.length > 0 && !all?.user) return null;
    if (all?.user) {
      const totals = Object.values(all.user);
      commits = totals.reduce((sum, t) => sum + t.totalCommitContributions, 0);
      prs = totals.reduce((sum, t) => sum + t.totalPullRequestContributions, 0);
      reviews = totals.reduce(
        (sum, t) => sum + (t.totalPullRequestReviewContributions ?? 0),
        0
      );
    }
  }

  return {
    // A season's streak is the one standing at the end of its month, not
    // whatever the player has done since: days after the window are cut
    // before the runs are read, and the last day of the window stands in
    // for today.
    streak: periodEndExclusive
      ? calculateCurrentStreak(
          activeDays.filter((date) => date < periodEndExclusive),
          toDateStr(
            new Date(
              Date.parse(`${periodEndExclusive}T00:00:00Z`) - 86400000
            )
          )
        )
      : calculateCurrentStreak(activeDays),
    commits,
    prs,
    activeDays: activeDaysInPeriod,
    reviews,
    repos,
    ...merged,
  };
}

const NO_STATS: UserStats = {
  streak: 0,
  commits: 0,
  prs: 0,
  activeDays: 0,
  reviews: 0,
  repos: 0,
};

/**
 * Without any token only cheap count queries are made; streaks need
 * contribution data.
 *
 * The login is checked first. For a login GitHub can't find (a deleted or
 * renamed account), commit search drops the author: qualifier instead of
 * failing once a date qualifier is present, and counts every public commit on
 * GitHub since that date. Three deleted accounts topped the week and month
 * boards with 115-452 million commits that way (2026-12-27).
 */
async function fetchSearchCounts(
  username: string,
  since?: string,
  untilExclusive?: string
): Promise<{ stats: UserStats; retry: boolean }> {
  let missing = false;
  let checkFailed = false;
  const account = await fetchGitHubJson<{ login: string }>(
    `/users/${encodeURIComponent(username)}`,
    undefined,
    (status) => {
      if (status === 404) missing = true;
      else checkFailed = true;
    }
  );
  // Gone for good: zeros, kept like any other search answer.
  if (missing) return { stats: { ...NO_STATS }, retry: false };
  // Couldn't tell: searching might count all of GitHub, so ask again later.
  if (!account || checkFailed) return { stats: { ...NO_STATS }, retry: true };

  // Set when a count is missing for now rather than for good.
  let retry = false;
  const dateFilter = (field: string) => {
    if (!since) return "";
    if (!untilExclusive) return ` ${field}:>=${since}`;
    const lastDay = toDateStr(
      new Date(Date.parse(`${untilExclusive}T00:00:00Z`) - 86400000)
    );
    return ` ${field}:${since}..${lastDay}`;
  };
  const count = async (path: string, q: string) =>
    (
      await fetchGitHubJson<{ total_count: number }>(
        `/search/${path}?${new URLSearchParams({ q, per_page: "1" })}`,
        undefined,
        (status) => {
          // 422 is a login GitHub can't find: asking again won't help.
          if (status !== 422) retry = true;
        }
      )
    )?.total_count ?? 0;
  const [commits, prs] = await Promise.all([
    count("commits", `author:${username}${dateFilter("author-date")}`),
    count("issues", `author:${username} type:pr${dateFilter("created")}`),
  ]);
  // Search can't see contribution days, reviews or repositories.
  const stats = {
    streak: 0,
    commits,
    prs,
    activeDays: 0,
    reviews: 0,
    repos: 0,
  };
  return { stats, retry };
}

async function loadUserTokens(userIds: string[]): Promise<Map<string, string>> {
  const tokens = new Map<string, string>();
  if (userIds.length === 0) return tokens;
  const { data, error } = await supabaseAdmin
    .from("user_tokens")
    .select("user_id, encrypted_token, token_iv")
    .in("user_id", userIds);
  // Without the tokens every player would look like one with no token of
  // their own, and the shared token's public-only stats would be saved over
  // their last good ones.
  if (error) throw new Error("Failed to load leaderboard tokens");
  for (const row of data ?? []) {
    try {
      const token = decryptToken(row.encrypted_token, row.token_iv);
      if (token) tokens.set(row.user_id, token);
    } catch {
      // Unreadable token: fall back to the shared token for this user.
    }
  }
  return tokens;
}

/** Last stats a full lookup returned, kept so one failed lookup can't sink a rank. */
const LAST_GOOD_SECONDS = 14 * 24 * 60 * 60;
const lastGoodKey = (
  login: string,
  period: LeaderboardPeriod,
  window?: LeaderboardWindow
) =>
  window
    ? `leaderboard:player:last-good:${window.cacheScope}:${login.toLowerCase()}`
    : `leaderboard:player:last-good:${period}:${login.toLowerCase()}`;

type SavedStats = { stats: UserStats; savedAt: number };

/**
 * The search fallback's answer for a player with no last good stats, reused
 * for a few hours. GitHub answers search with 422 for a deleted or renamed
 * login, and every hourly rebuild of every period asked again: about 200
 * wasted searches a day (2026-12-12), some inside a visitor's request. Kept
 * apart from the last good stats so a partial search view never stands in
 * for a full lookup.
 */
const SEARCH_FALLBACK_SECONDS = 6 * 60 * 60;
const searchFallbackKey = (
  login: string,
  period: LeaderboardPeriod,
  window?: LeaderboardWindow
) =>
  window
    ? `leaderboard:player:search:${window.cacheScope}:${login.toLowerCase()}`
    : `leaderboard:player:search:${period}:${login.toLowerCase()}`;

/**
 * Entries written before savedAt existed are plain stats. All of them were
 * saved after that version went live, so dating them from then spreads their
 * refreshes out instead of making every player due at once after this deploy.
 */
const PLAIN_STATS_SAVED_AT = Date.parse("2026-11-05T14:20:00Z");

function readSaved(value: unknown): SavedStats | null {
  if (!value || typeof value !== "object") return null;
  if ("stats" in value && "savedAt" in value) return value as SavedStats;
  return { stats: value as UserStats, savedAt: PLAIN_STATS_SAVED_AT };
}

/**
 * A player's last good leaderboard stats, without fetching. Fetched with the
 * player's own token where we have one, so they include private-repo work
 * that public lookups can't see. Null when the player has none saved.
 */
export async function getSavedPlayerStats(
  login: string,
  period: LeaderboardPeriod
): Promise<UserStats | null> {
  try {
    return (
      readSaved(await cacheGet<unknown>(lastGoodKey(login, period)))?.stats ??
      null
    );
  } catch {
    return null;
  }
}

/**
 * Spreads refreshes over an extra hour per player, so players fetched in the
 * same burst don't all come due together again six hours later.
 */
function refreshAfterMs(login: string): number {
  let hash = 0;
  for (const ch of login.toLowerCase())
    hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (PLAYER_STATS_REFRESH_SECONDS + (hash % 3600)) * 1000;
}

/**
 * One player's stats for a period. Redis is the cache: unlike Next's data
 * cache it survives deploys, so a deploy no longer makes the next rebuild
 * fetch every player at once. That burst tripped GitHub's limits on the
 * shared token and left players who failed with zeroed stats.
 *
 * A failed lookup must never replace real stats with the search fallback:
 * that has no active days, streak, reviews or repositories, so a player
 * near the top dropped ~400 points and a hundred places. In order, we try
 * their token, then the shared token (contribution data is public), then
 * their last good stats, and only then the search counts. A player whose
 * own token fails gets their last good stats before the shared token's
 * public-only view.
 */
async function playerStats(
  login: string,
  token: string | undefined,
  sharedToken: string | undefined,
  period: LeaderboardPeriod,
  periodStart: string | undefined,
  /** Already read by the caller; undefined to read it here. */
  preloaded?: unknown,
  window?: LeaderboardWindow
): Promise<UserStats> {
  const key = lastGoodKey(login, period, window);
  let saved: SavedStats | null = null;
  try {
    saved = readSaved(
      preloaded === undefined ? await cacheGet<unknown>(key) : preloaded
    );
  } catch {
    // Redis down: fall through to GitHub.
  }
  // A bounded window is in the past and cannot change, so its saved stats
  // never come due: a resumed or delayed season build reuses them instead
  // of calling GitHub for every player again.
  if (saved && (window || Date.now() - saved.savedAt < refreshAfterMs(login)))
    return saved.stats;

  const ownToken = Boolean(token && token !== sharedToken);
  const fresh = await githubSlots(async () => {
    let stats = token
      ? await fetchUserStats(login, token, periodStart, window?.endExclusive)
      : null;
    // The shared token can't see private-repo work, so for a player with
    // their own token its view is a partial one: saving it as good cut one
    // player's lifetime commits from 2,560 to 1,775 when their token failed
    // once. Their last good stats are the better answer.
    if (!stats && ownToken && saved) return null;
    if (!stats && sharedToken && sharedToken !== token)
      stats = await fetchUserStats(
        login,
        sharedToken,
        periodStart,
        window?.endExclusive
      );
    return stats;
  }).catch(() => null);

  if (fresh) {
    try {
      await cacheSet<SavedStats>(
        key,
        { stats: fresh, savedAt: Date.now() },
        LAST_GOOD_SECONDS
      );
    } catch {
      // Not saved this time; the stats are still good to use.
    }
    return fresh;
  }
  if (saved) return saved.stats;

  const searchKey = searchFallbackKey(login, period, window);
  try {
    const recent = await cacheGet<UserStats>(searchKey);
    if (recent) return recent;
  } catch {
    // Redis down: ask GitHub.
  }
  const { stats, retry } = await githubSlots(() =>
    fetchSearchCounts(login, periodStart, window?.endExclusive)
  );
  // A rate limit or outage must not leave zeros behind for hours.
  if (retry) return stats;
  try {
    await cacheSet<UserStats>(searchKey, stats, SEARCH_FALLBACK_SECONDS);
  } catch {
    // Not saved this time; the next build asks again.
  }
  return stats;
}

/** Everyone on the boards, oldest accounts first. */
export async function loadLeaderboardPlayers(): Promise<PublicUser[]> {
  let query = supabaseAdmin
    .from("users")
    .select("id, github_login, is_sponsor")
    .eq("is_public", true)
    .eq("leaderboard_opt_in", true);
  for (const column of LEADERBOARD_COHORT_ORDER)
    query = query.order(column, { ascending: true });
  const { data: users, error } = await query.limit(MAX_LEADERBOARD_PLAYERS);

  if (error) {
    console.error("[Leaderboard] Supabase error:", error);
    throw new Error("Failed to load leaderboard users");
  }
  return (users ?? []) as PublicUser[];
}

/**
 * Unranked board rows for `users`, in their order: stats, counts and the
 * legacy score. Score v2 and ranks need the whole cohort (assembleLeaderboard).
 *
 * With a `deadline` only the players started before it are returned, a prefix
 * of `users` (at least one), so a rebuild can be split across calls.
 */
export async function leaderboardPlayerRows(
  users: PublicUser[],
  period: LeaderboardPeriod,
  {
    deadline,
    asOf,
    window,
  }: { deadline?: number; asOf?: number; window?: LeaderboardWindow } = {}
): Promise<LeaderboardEntry[]> {
  const periodStart = window?.start ?? getPeriodSince(period, asOf);
  const userTokens = await loadUserTokens(users.map((user) => user.id));
  // The GitHub App installation token when configured (its own rate-limit
  // bucket), else the GITHUB_TOKEN PAT.
  const serverToken = await resolveServerGitHubToken();

  // Every player's saved stats in one Redis command instead of one each:
  // Upstash bills per command, and this runs for each period every hour.
  let savedStats = new Map<string, unknown>();
  try {
    const values = await cacheGetMany<unknown>(
      users.map((user) => lastGoodKey(user.github_login, period, window))
    );
    savedStats = new Map(users.map((user, i) => [user.id, values[i] ?? null]));
  } catch {
    // Redis down: each player reads (and falls back) on its own.
  }

  return mapWithConcurrency(
    users,
    // Most players' stats are a cheap cache read, so a chunked build walks
    // players as fast as a full one; with a deadline, no new player starts
    // once it passes and only the ones already in flight finish.
    CACHE_READ_CONCURRENCY,
    async (user): Promise<LeaderboardEntry> => {
      // Each user's own token spreads the load across their rate limits.
      const token = userTokens.get(user.id) ?? serverToken;
      const stats = await playerStats(
        user.github_login,
        token,
        serverToken,
        period,
        periodStart,
        savedStats.get(user.id),
        window
      );
      const {
        streak,
        commits,
        prs,
        activeDays,
        reviews,
        repos,
        mergedPrs,
        selfMergedPrs,
      } = stats;
      const score = legacyLeaderboardScore(stats);

      return {
        id: user.id,
        rank: 0,
        username: user.github_login,
        avatarUrl: `https://avatars.githubusercontent.com/${user.github_login}?s=96`,
        profileUrl: `/u/${user.github_login.toLowerCase()}`,
        streak,
        commits,
        prs,
        score,
        isSponsor: user.is_sponsor ?? false,
        activeDays,
        reviews,
        repos,
        mergedPrs,
        selfMergedPrs,
      };
    },
    deadline
  );
}

/**
 * A finished board from every player's row (leaderboardPlayerRows), in
 * player order: score v2 against the whole cohort, then each metric ranked.
 */
export function assembleLeaderboard(
  rows: LeaderboardEntry[],
  period: LeaderboardPeriod,
  generatedAt: Date
): LeaderboardPayload {
  // Score v2 is relative to the cohort, so it's computed once every row is in.
  const cohort: ActivityStats[] = rows.map((row) => ({
    activeDays: row.activeDays ?? 0,
    streak: row.streak,
    commits: row.commits,
    prs: row.prs,
    reviews: row.reviews ?? 0,
    repos: row.repos ?? 0,
    mergedPrs: row.mergedPrs,
    selfMergedPrs: row.selfMergedPrs,
  }));
  const scoresV2 = scoreCohort(cohort, period);
  rows.forEach((row, i) => {
    row.scoreV2 = scoresV2[i];
    row.tier = tierForScore(scoresV2[i]);
    if (period === "all") {
      row.xp = xpFromTotals(cohort[i]);
      row.level = levelFromXp(row.xp).level;
    }
  });

  const rankBy = (metric: LeaderboardMetric) =>
    [...rows]
      .sort(
        (a, b) =>
          b[metric] - a[metric] ||
          (b.scoreV2 ?? 0) - (a.scoreV2 ?? 0) ||
          b.score - a.score
      )
      .map((entry, i) => ({ ...entry, rank: i + 1 }));

  return {
    generatedAt: generatedAt.toISOString(),
    refreshSeconds: CACHE_REFRESH_SECONDS,
    leaders: {
      streak: rankBy("streak"),
      commits: rankBy("commits"),
      prs: rankBy("prs"),
    },
  };
}

/**
 * Builds the leaderboard by calculating scores, streaks, commits, and PRs for all eligible users.
 * @param filters - Filtering options such as the period to build for.
 * @returns A promise resolving to the fully constructed leaderboard payload.
 */
export async function buildLeaderboard(
  filters: LeaderboardFilters = {}
): Promise<LeaderboardPayload> {
  const period = filters.period ?? DEFAULT_PERIOD;
  const users = await loadLeaderboardPlayers();
  const now = new Date();
  const rows = await leaderboardPlayerRows(users, period);
  return assembleLeaderboard(rows, period, now);
}

/**
 * Saves a rebuilt board for visitors, replacing the old one in one write,
 * and drops that period's language boards built from the old one.
 */
export async function saveRebuiltLeaderboard(
  period: LeaderboardPeriod,
  payload: LeaderboardPayload
): Promise<void> {
  await invalidateLeaderboardCache(period);
  await cacheSet(
    getLeaderboardCacheKey(period),
    payload,
    LEADERBOARD_KEEP_SECONDS
  );
  setMemoryCachedLeaderboard(payload, period);
}

async function buildAndCacheLeaderboardPeriod(
  period: LeaderboardPeriod
): Promise<LeaderboardPayload> {
  const payload = await buildLeaderboard({ period });
  await saveRebuiltLeaderboard(period, payload);
  return payload;
}

/**
 * Forces a refresh of the leaderboard, caching the newly built payload(s).
 * When no `period` is supplied, all periods ("all", "month", "week") are
 * rebuilt so `revalidateTag("leaderboard")` does not evict unrefreshed periods.
 * @param filters - Filtering options.
 * @returns A promise resolving to the refreshed leaderboard payload.
 */
export async function refreshLeaderboardCache(
  filters: LeaderboardFilters = {}
): Promise<LeaderboardPayload> {
  if (filters.period) {
    const payload = await buildAndCacheLeaderboardPeriod(filters.period);
    revalidateTag("leaderboard", { expire: 0 });
    return payload;
  }

  let primaryPayload: LeaderboardPayload | null = null;
  for (const period of LEADERBOARD_PERIODS) {
    const payload = await buildAndCacheLeaderboardPeriod(period);
    if (period === DEFAULT_PERIOD) {
      primaryPayload = payload;
    }
  }
  revalidateTag("leaderboard", { expire: 0 });
  return primaryPayload!;
}

/**
 * The board saved by the last build or refresh, while it's fresh.
 *
 * Each refresh ends with revalidateTag("leaderboard", { expire: 0 }), which
 * empties the data cache for every period, not only the one it rebuilt. The
 * next visitor to each period then waited for a full rebuild (every
 * player's stats) even though a fresh board was sitting in Redis. The week
 * board, opened least, was the one that most often paid for it. When
 * someone joins or leaves, clearLeaderboardCache marks the saved copy
 * outdated (and takes leavers off it), so it never counts as fresh.
 *
 * With `allowStale` (what visitors get, saved for every server) the shared
 * board comes first and this process's memory only stands in when Redis
 * can't be read.
 */
export async function savedLeaderboard(
  period: LeaderboardPeriod,
  { allowStale = false }: { allowStale?: boolean } = {}
): Promise<LeaderboardPayload | null> {
  if (!allowStale) {
    const mem = getMemoryCachedLeaderboard(period);
    if (mem) return mem;
  }
  let saved: LeaderboardPayload | null = null;
  try {
    saved = await sharedBoard(period);
  } catch {
    // Redis down: this process's copy, or build instead.
    saved = getMemoryCachedLeaderboard(period) ?? (await ownBoard(period));
  }
  if (!saved || !(allowStale || isFresh(saved))) return null;
  if (isFresh(saved)) setMemoryCachedLeaderboard(saved, period);
  return saved;
}

/** Builds a board when none is saved at all, and saves it for later visitors. */
async function buildAndSaveLeaderboard(
  filters: LeaderboardFilters
): Promise<LeaderboardPayload> {
  const period = filters.period ?? DEFAULT_PERIOD;
  const payload = await buildLeaderboard(filters);
  try {
    await cacheSet(
      getLeaderboardCacheKey(period),
      payload,
      LEADERBOARD_KEEP_SECONDS
    );
  } catch {
    // Still serve what was built.
  }
  setMemoryCachedLeaderboard(payload, period);
  return payload;
}

/**
 * Retrieves the cached leaderboard using Next.js unstable_cache, falling back to buildLeaderboard.
 * @param filters - Filtering options.
 * @returns A promise resolving to the leaderboard payload.
 */
export const getCachedLeaderboard = (filters: LeaderboardFilters = {}) => {
  const period = filters.period ?? DEFAULT_PERIOD;
  return unstable_cache(
    // An old saved board beats building one in the visitor's request, which
    // can outlast the host's request limit; the refresh job rebuilds it.
    async () =>
      (await savedLeaderboard(period, { allowStale: true })) ??
      buildAndSaveLeaderboard(filters),
    ["leaderboard", period],
    {
      revalidate: CACHE_REFRESH_SECONDS,
      tags: ["leaderboard"],
    }
  )();
};

/**
 * Retrieves the leaderboard data, attempting memory cache, redis cache, and rebuild as fallbacks.
 * @param bypass - Whether to bypass the cache entirely and force a rebuild.
 * @param filters - Filtering options.
 * @returns A promise resolving to the leaderboard payload.
 */
/**
 * Deterministic rows for E2E and visual-regression runs, which have no
 * Supabase. Without this the page can only ever render its error state, so
 * the table itself — the part that has to survive narrow screens — goes
 * untested. Mirrors the fixture hook in `public-profile-data.ts`.
 */
function playwrightLeaderboard(period: LeaderboardPeriod): LeaderboardPayload {
  // One of each tier, and movement against the fixture baseline in
  // gamification/queries.ts covering same, up, down and new.
  const people: Array<[string, number, boolean, number, Tier]> = [
    ["playwright-user", 42, true, 929, "legend"],
    ["octocat", 31, false, 794, "diamond"],
    ["a-very-long-github-username-here", 27, false, 710, "platinum"],
    ["dev-three", 18, false, 512, "gold"],
    ["dev-four", 12, false, 265, "silver"],
  ];
  const commitsByPeriod: Record<LeaderboardPeriod, number[]> = {
    all: [1284, 980, 845, 612, 403],
    month: [172, 128, 96, 72, 41],
    week: [38, 26, 19, 12, 7],
  };
  const prsByPeriod: Record<LeaderboardPeriod, number[]> = {
    all: [96, 74, 61, 44, 29],
    month: [14, 11, 8, 6, 3],
    week: [4, 3, 2, 1, 1],
  };
  const entries = people.map(
    ([username, streak, isSponsor, scoreV2, tier], i) => ({
      id: `fixture-${i + 1}`,
      rank: i + 1,
      username,
      avatarUrl: `https://avatars.githubusercontent.com/${username}?s=96`,
      profileUrl: `/u/${username}`,
      streak,
      commits: commitsByPeriod[period][i],
      prs: prsByPeriod[period][i],
      score: 1000 - i * 90,
      isSponsor,
      scoreV2,
      tier,
    })
  );
  if (isLeaderboardDemo()) return withDemoPlayers(entries, period);
  return {
    generatedAt: "2026-01-01T00:00:00.000Z",
    refreshSeconds: 3600,
    leaders: { streak: entries, commits: entries, prs: entries },
  };
}

/** The fixture board plus the demo players, each board in its own order. */
function withDemoPlayers(
  fixtures: LeaderboardEntry[],
  period: LeaderboardPeriod
): LeaderboardPayload {
  const demo: LeaderboardEntry[] = DEMO_PLAYERS.map((player) => {
    const { commits, prs } = demoStats(player, period);
    return {
      id: `demo-${player.login}`,
      rank: 0,
      username: player.login,
      avatarUrl: demoAvatar(player.login),
      profileUrl: `/u/${player.login}`,
      streak: player.streak,
      commits,
      prs,
      score: commits + prs * 10,
      isSponsor: false,
      scoreV2: player.score,
      tier: tierForScore(player.score),
    };
  });
  const everyone = [...fixtures, ...demo];
  const board = (metric: "streak" | "commits" | "prs") =>
    [...everyone]
      .sort(
        (a, b) =>
          b[metric] - a[metric] ||
          (b.scoreV2 ?? 0) - (a.scoreV2 ?? 0) ||
          a.username.localeCompare(b.username)
      )
      .map((entry, index) => ({ ...entry, rank: index + 1 }));
  return {
    generatedAt: "2026-01-01T00:00:00.000Z",
    refreshSeconds: 3600,
    leaders: {
      streak: board("streak"),
      commits: board("commits"),
      prs: board("prs"),
    },
  };
}

export async function getLeaderboardData(
  bypass = false,
  filters: LeaderboardFilters = {}
): Promise<LeaderboardPayload | null> {
  if (process.env.PLAYWRIGHT_TEST === "true")
    return playwrightLeaderboard(filters.period ?? DEFAULT_PERIOD);

  const period = filters.period ?? DEFAULT_PERIOD;

  if (bypass) {
    try {
      const payload = await buildLeaderboard(filters);
      const cacheKey = getLeaderboardCacheKey(period);
      await cacheSet(cacheKey, payload, LEADERBOARD_KEEP_SECONDS);
      setMemoryCachedLeaderboard(payload, period);
      return payload;
    } catch (err) {
      console.error("[Leaderboard] Build failed:", err);
      return null;
    }
  }

  try {
    return await getCachedLeaderboard(filters);
  } catch (err) {
    console.error(
      "[Leaderboard] unstable_cache failed, falling back to custom cache:",
      err
    );

    const mem = getMemoryCachedLeaderboard(period);
    if (mem) return mem;

    const cached = await cacheGet<LeaderboardPayload>(
      getLeaderboardCacheKey(period)
    );
    if (cached && isFresh(cached)) {
      setMemoryCachedLeaderboard(cached, period);
      return cached;
    }

    try {
      const payload = await buildLeaderboard(filters);
      const cacheKey = getLeaderboardCacheKey(period);
      await cacheSet(cacheKey, payload, LEADERBOARD_KEEP_SECONDS);
      setMemoryCachedLeaderboard(payload, period);
      return payload;
    } catch (buildErr) {
      console.error("[Leaderboard] Fallback build failed:", buildErr);
      const stale = await cacheGet<LeaderboardPayload>(
        getLeaderboardCacheKey(period)
      );
      return stale ?? null;
    }
  }
}

/**
 * Fetches the repositories associated with a user for a specific programming language.
 * @param username - The GitHub username.
 * @param language - The programming language to filter by.
 * @returns Repository full names, or null when GitHub could not answer.
 */
export async function fetchLanguageRepositories(
  username: string,
  language: string,
  token?: string
): Promise<string[] | null> {
  const LANGUAGE_REPO_LIMIT = 8;
  const query = new URLSearchParams({
    // is:public: the search may run with the player's own token, which can see
    // their private repositories. The public board must only reflect public ones.
    q: `user:${username} language:${language} is:public`,
    per_page: String(LANGUAGE_REPO_LIMIT),
    sort: "updated",
    order: "desc",
  });

  const data = await fetchGitHubJson<{
    items: Array<{ full_name: string }>;
  }>(`/search/repositories?${query.toString()}`, token);

  return data ? data.items.map((repo) => repo.full_name) : null;
}

/**
 * Filters an existing leaderboard payload to include only users active in a specific language.
 * @param leaderboard - The original leaderboard payload.
 * @param language - The programming language to filter by.
 * @returns A promise resolving to the filtered leaderboard payload.
 */
export async function filterLeaderboardByLanguage(
  leaderboard: LeaderboardPayload,
  language: string
): Promise<LeaderboardPayload> {
  // Only listed languages: the value goes into a GitHub search run with each
  // player's own token, so free text would add search qualifiers.
  const normalizedLanguage = parseLeaderboardLanguage(language);
  if (!normalizedLanguage) {
    return leaderboard;
  }

  // Each board lists the same players, so look each one up once. Search
  // allows 30 requests a minute per token: each player's own token keeps a
  // big board inside that, and results are cached for a few hours.
  const players = new Map<string, LeaderboardEntry>();
  for (const entry of Object.values(leaderboard.leaders).flat())
    if (!players.has(entry.id)) players.set(entry.id, entry);
  const tokens = await loadUserTokens([...players.keys()]).catch(
    () => new Map<string, string>()
  );

  const matching = new Set<string>();
  let unchecked = 0;
  if (process.env.PLAYWRIGHT_TEST === "true") {
    const fixtureLanguages: Record<string, string[]> = {
      "playwright-user": ["typescript", "javascript"],
      octocat: ["ruby"],
      "a-very-long-github-username-here": ["typescript", "python"],
      "dev-three": ["typescript", "go"],
      "dev-four": ["rust"],
    };
    if (isLeaderboardDemo()) {
      for (const player of DEMO_PLAYERS) {
        fixtureLanguages[player.login] = player.languages;
      }
    }
    for (const entry of players.values()) {
      if (
        fixtureLanguages[entry.username.toLowerCase()]?.includes(
          normalizedLanguage
        )
      ) {
        matching.add(entry.id);
      }
    }
  } else {
    const needsServerToken = [...players.keys()].some((id) => !tokens.has(id));
    const serverToken = needsServerToken
      ? await resolveServerGitHubToken()
      : undefined;

    await mapWithConcurrency(
      [...players.values()],
      CACHE_READ_CONCURRENCY,
      async (entry) => {
        try {
          const writes = await unstable_cache(
            () =>
              githubSlots(async () => {
                const repos = await fetchLanguageRepositories(
                  entry.username,
                  normalizedLanguage,
                  tokens.get(entry.id) ?? serverToken
                );
                if (!repos) throw new Error("Repository search failed");
                return repos.length > 0;
              }),
            [
              // v2: answers are public-only from here on (see fetchLanguageRepositories).
              "leaderboard-language-v2",
              entry.username.toLowerCase(),
              normalizedLanguage,
            ],
            { revalidate: CACHE_STALE_SECONDS }
          )();
          if (writes) matching.add(entry.id);
        } catch {
          // Unknown isn't a match, so they're left out this time, but counted.
          // Nothing is cached.
          unchecked += 1;
        }
      }
    );
  }

  const keep = (entries: LeaderboardEntry[]) =>
    entries
      .filter((entry) => matching.has(entry.id))
      .map((entry, index) => ({ ...entry, rank: index + 1 }));
  return {
    ...leaderboard,
    ...(unchecked > 0 && { uncheckedPlayers: unchecked }),
    leaders: {
      streak: keep(leaderboard.leaders.streak),
      commits: keep(leaderboard.leaders.commits),
      prs: keep(leaderboard.leaders.prs),
    },
  };
}
