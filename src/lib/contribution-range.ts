import { dateDiffDays } from "@/lib/date-utils";

// The pickers allow 730 days between endpoints. Both dates count.
export const MAX_CUSTOM_RANGE_DAYS = 365 * 2 + 1;

/** Inclusive length of a contribution range given two YYYY-MM-DD keys. */
export function contributionRangeDays(from: string, to: string): number {
  return dateDiffDays(from, to) + 1;
}
