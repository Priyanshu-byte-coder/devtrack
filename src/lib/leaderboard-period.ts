import { toDateStr } from "@/lib/date-utils";

/** UTC start of the seven calendar days shown on the weekly board. */
export function leaderboardWeekStart(now: number = Date.now()): string {
  return toDateStr(new Date(now - 6 * 86_400_000));
}
