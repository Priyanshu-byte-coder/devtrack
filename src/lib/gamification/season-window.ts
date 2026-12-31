/**
 * The UTC calendar month a monthly season covers.
 *
 * The live "month" leaderboard is a rolling 30-day board (#3651). A closed
 * season is not: it is the standings for one calendar month, from its first
 * day up to but not including the first day of the next month. Keeping the
 * window explicit means a close that runs on the 1st, or days later after a
 * missed run, archives exactly the same interval either way (#4987).
 */
export interface SeasonWindow {
  /** Season id, YYYY-MM. */
  season: string;
  /** First day of the season, YYYY-MM-DD (inclusive). */
  start: string;
  /** First day of the next month, YYYY-MM-DD (exclusive). */
  endExclusive: string;
  /** Cache scope that keeps season stats apart from the rolling boards. */
  cacheScope: string;
}

const day = (date: Date) => date.toISOString().slice(0, 10);

/** The window for one season id, YYYY-MM. */
export function seasonWindow(season: string): SeasonWindow {
  const [year, month] = season.split("-").map(Number);
  return {
    season,
    start: day(new Date(Date.UTC(year, month - 1, 1))),
    // Date.UTC rolls December into January of the next year, and February
    // into March after the 28th or 29th, so month lengths need no table.
    endExclusive: day(new Date(Date.UTC(year, month, 1))),
    cacheScope: `season:${season}`,
  };
}

/** The season that ended most recently before `now`: last calendar month. */
export function previousSeasonWindow(now: Date): SeasonWindow {
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)
  );
  return seasonWindow(end.toISOString().slice(0, 7));
}
