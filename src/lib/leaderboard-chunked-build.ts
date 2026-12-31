/**
 * Rebuilds saved leaderboards a slice of players at a time.
 *
 * A full board calls GitHub for every player whose stats are due and took
 * over 60 seconds for the biggest period, longer than Netlify lets a
 * function run. The leaderboard-refresh job was cut off (curl exit 18) and
 * its lease blocked the retries (#5047). Here each call works through players
 * until its deadline and returns a cursor; the next call carries on.
 *
 * - The cursor (`period:build:next:part`, kept by claimCronBatch) says which
 *   players are done and how many parts are saved.
 * - Redis keeps the build's player list, fixed when it starts, and each
 *   call's rows as one part, under keys of their own (not `leaderboard:v1:`,
 *   which board invalidation deletes) that expire after BUILD_KEEP_SECONDS.
 * - The board visitors see is written once, after the last part, so it is
 *   never half built. Rows, scoring and ranking are the full build's own
 *   (leaderboardPlayerRows and assembleLeaderboard).
 *
 * A call cut off part-way never moves the cursor, so the next one redoes its
 * part from the same player and overwrites it. The stats it fetched are
 * already saved per player, so redoing them is cheap.
 */

import { cacheGet, cacheSet } from "@/lib/metrics-cache";
import {
  LEADERBOARD_PERIODS,
  assembleLeaderboard,
  isFresh,
  leaderboardPlayerRows,
  loadLeaderboardPlayers,
  saveRebuiltLeaderboard,
  savedLeaderboard,
  type LeaderboardEntry,
  type LeaderboardPayload,
  type LeaderboardPeriod,
  type LeaderboardWindow,
  type PublicUser,
} from "@/lib/leaderboard";
import { revalidateTag } from "next/cache";

/**
 * How long an unfinished build is kept. Runs are up to 10 hours apart
 * (20:00 to 06:05 UTC), so a build that doesn't finish in one run must
 * survive until the next; otherwise a big board would start over every run
 * and never be saved. A board finished from older parts is dated by when its
 * build started, so it is simply refreshed again on a later run.
 */
const BUILD_KEEP_SECONDS = 12 * 60 * 60;
const BUILD_PREFIX = "leaderboard:chunked-build:v1";
/** Players whose tokens and saved stats are read together. */
const PLAYER_WINDOW = 100;

const metaKey = (build: string) => `${BUILD_PREFIX}:${build}`;
const partKey = (build: string, part: number) =>
  `${BUILD_PREFIX}:${build}:part:${part}`;

interface BuildMeta {
  period: LeaderboardPeriod;
  /** When the build started; the finished board's generatedAt. */
  startedAt: string;
  players: PublicUser[];
  /**
   * Set for a season-archive build: rows are scored over this window and
   * the finished board is handed back to the caller instead of being
   * published over the live board.
   */
  window?: LeaderboardWindow;
}

interface BuildPart {
  /** Index of the part's first player. */
  start: number;
  rows: LeaderboardEntry[];
}

interface BuildCursor {
  period: LeaderboardPeriod;
  build: string;
  /** Players done. */
  next: number;
  /** Parts saved. */
  part: number;
}

function encodeCursor(cursor: BuildCursor): string {
  return `${cursor.period}:${cursor.build}:${cursor.next}:${cursor.part}`;
}

/** Null for anything that isn't a build cursor, so a bad value starts over. */
export function parseBuildCursor(value: string | null): BuildCursor | null {
  const [period, build, next, part, extra] = (value ?? "").split(":");
  if (
    extra !== undefined ||
    !LEADERBOARD_PERIODS.includes(period as LeaderboardPeriod) ||
    !/^[\w-]+$/.test(build ?? "") ||
    !/^\d+$/.test(next ?? "") ||
    !/^\d+$/.test(part ?? "")
  )
    return null;
  return {
    period: period as LeaderboardPeriod,
    build,
    next: Number(next),
    part: Number(part),
  };
}

/** Periods whose saved board is missing or past its refresh time. */
export async function stalePeriods(): Promise<LeaderboardPeriod[]> {
  const stale: LeaderboardPeriod[] = [];
  for (const period of LEADERBOARD_PERIODS) {
    const saved = await savedLeaderboard(period, { allowStale: true });
    if (!saved || !isFresh(saved)) stale.push(period);
  }
  return stale;
}

async function startBuild(
  period: LeaderboardPeriod,
  window?: LeaderboardWindow
): Promise<{ cursor: BuildCursor; meta: BuildMeta }> {
  const meta: BuildMeta = {
    period,
    startedAt: new Date().toISOString(),
    players: await loadLeaderboardPlayers(),
    ...(window ? { window } : {}),
  };
  const build = crypto.randomUUID();
  await cacheSet(metaKey(build), meta, BUILD_KEEP_SECONDS);
  return { cursor: { period, build, next: 0, part: 0 }, meta };
}

/** Rows for players from `cursor.next` until the deadline, saved as one part. */
async function buildPart(
  cursor: BuildCursor,
  meta: BuildMeta,
  deadline: number
): Promise<BuildCursor> {
  const rows: LeaderboardEntry[] = [];
  let next = cursor.next;
  // The first window always runs, so every call moves the build on.
  while (
    next < meta.players.length &&
    (rows.length === 0 || Date.now() < deadline)
  ) {
    const window = meta.players.slice(next, next + PLAYER_WINDOW);
    const done = await leaderboardPlayerRows(window, cursor.period, {
      deadline,
      // Every part uses the date window from the start of this build.
      asOf: Date.parse(meta.startedAt),
      window: meta.window,
    });
    rows.push(...done);
    next += done.length;
    if (done.length < window.length) break;
  }
  if (rows.length === 0) return cursor;
  await cacheSet<BuildPart>(
    partKey(cursor.build, cursor.part),
    { start: cursor.next, rows },
    BUILD_KEEP_SECONDS
  );
  return { ...cursor, next, part: cursor.part + 1 };
}

/**
 * Saves the finished board from the build's parts and returns it. Null when
 * a part is missing (expired or lost by Redis), so the build has to start
 * over. A season-archive build (meta.window) is returned without being
 * saved over the live board.
 */
async function finishBuild(
  cursor: BuildCursor,
  meta: BuildMeta
): Promise<LeaderboardPayload | null> {
  const parts = await Promise.all(
    Array.from({ length: cursor.part }, (_, i) =>
      cacheGet<BuildPart>(partKey(cursor.build, i))
    )
  );
  const rows: LeaderboardEntry[] = [];
  for (const part of parts) {
    if (!part || part.start !== rows.length) return null;
    rows.push(...part.rows);
  }
  if (rows.length !== meta.players.length) return null;

  // Players can join or leave while a build runs. Anyone who left or hid
  // their profile is taken off now; anyone who joined is missing, so the
  // board is saved as outdated and the next run rebuilds it.
  const current = await loadLeaderboardPlayers();
  const listed = new Set(current.map((player) => player.id));
  const built = new Set(rows.map((row) => row.id));
  const board = assembleLeaderboard(
    rows.filter((row) => listed.has(row.id)),
    cursor.period,
    // An archive board is dated by the end of its season, not by whenever
    // the delayed build happened to run.
    meta.window
      ? new Date(`${meta.window.endExclusive}T00:00:00Z`)
      : new Date(meta.startedAt)
  );
  if (meta.window) return board;
  if (current.some((player) => !built.has(player.id))) board.outdated = true;

  await saveRebuiltLeaderboard(cursor.period, board);
  revalidateTag("leaderboard", { expire: 0 });
  return board;
}

/**
 * Advance a required rebuild even if the currently published board is fresh.
 * Daily capture needs a new board, whereas the refresh cron only builds stale
 * ones. Both jobs share the same chunk storage and atomic publication path.
 */
export async function rebuildLeaderboardStep(
  period: LeaderboardPeriod,
  cursor: string | null,
  deadline: number,
  window?: LeaderboardWindow
): Promise<{ nextCursor: string | null; archive?: LeaderboardPayload }> {
  let current = parseBuildCursor(cursor);
  let meta: BuildMeta | null = null;
  if (current?.period === period) {
    meta = await cacheGet<BuildMeta>(metaKey(current.build));
    if (
      !meta ||
      meta.period !== period ||
      // A cursor left by a live build must not resume as a season build,
      // or the other way round: the rows were scored over another window.
      meta.window?.cacheScope !== window?.cacheScope ||
      current.next > meta.players.length
    ) {
      current = null;
      meta = null;
    }
  } else {
    current = null;
  }
  if (!current || !meta) {
    ({ cursor: current, meta } = await startBuild(period, window));
  }

  current = await buildPart(current, meta, deadline);
  if (current.next < meta.players.length) {
    return { nextCursor: encodeCursor(current) };
  }

  const board = await finishBuild(current, meta);
  if (board)
    return window
      ? { nextCursor: null, archive: board }
      : { nextCursor: null };

  // A part expired or was lost. Start again on the next invocation, without
  // publishing an incomplete board or claiming the period is done.
  const restarted = await startBuild(period, window);
  return { nextCursor: encodeCursor(restarted.cursor) };
}

export interface StaleRefreshResult {
  /** Where the next call picks up; null when no build is in progress. */
  nextCursor: string | null;
  /** Periods whose board was saved by this call. */
  refreshed: LeaderboardPeriod[];
  /** The build left in progress, if any. */
  building: { period: LeaderboardPeriod; done: number; total: number } | null;
  /** True while a build is in progress or a saved board is still stale. */
  hasMore: boolean;
}

/**
 * Works on stale boards until `deadline`: continues the build in `cursor`,
 * or starts one for the first stale period. A period whose board turned
 * fresh meanwhile (rebuilt elsewhere) is dropped.
 */
export async function refreshStaleLeaderboards(
  cursor: string | null,
  deadline: number
): Promise<StaleRefreshResult> {
  const refreshed: LeaderboardPeriod[] = [];
  let current = parseBuildCursor(cursor);

  while (true) {
    const stale = await stalePeriods();
    if (current && !stale.includes(current.period)) current = null;

    let meta: BuildMeta | null = null;
    if (current) {
      meta = await cacheGet<BuildMeta>(metaKey(current.build));
      if (
        !meta ||
        meta.period !== current.period ||
        current.next > meta.players.length
      ) {
        // Expired or lost: start the period over.
        ({ cursor: current, meta } = await startBuild(current.period));
      }
    } else {
      // A board saved by this call that is still stale (a player joined
      // while it built) waits for the next call.
      const period = stale.find((p) => !refreshed.includes(p));
      if (!period)
        return {
          nextCursor: null,
          refreshed,
          building: null,
          hasMore: stale.length > 0,
        };
      ({ cursor: current, meta } = await startBuild(period));
    }

    current = await buildPart(current, meta, deadline);
    if (current.next < meta.players.length)
      return {
        nextCursor: encodeCursor(current),
        refreshed,
        building: {
          period: current.period,
          done: current.next,
          total: meta.players.length,
        },
        hasMore: true,
      };

    // On false a part went missing: the board is still stale, so the
    // period is built again from the start.
    if (await finishBuild(current, meta)) refreshed.push(current.period);
    current = null;
    if (Date.now() >= deadline)
      return {
        nextCursor: null,
        refreshed,
        building: null,
        hasMore: (await stalePeriods()).length > 0,
      };
  }
}
