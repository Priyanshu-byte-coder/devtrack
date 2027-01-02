import { formatNumber } from "./format";

/** Below this, one person moves a percentage too far to mean anything. */
const PERCENT_FROM = 20;

/** "3 of 11", "30 of 120 (25%)", or a dash when there is nobody to count. */
export function share(part: number | null, whole: number): string {
  if (part === null || whole === 0) return "–";
  const text = `${formatNumber(part)} of ${formatNumber(whole)}`;
  return whole < PERCENT_FROM
    ? text
    : `${text} (${Math.round((part / whole) * 100)}%)`;
}
