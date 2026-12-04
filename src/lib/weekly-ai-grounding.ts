import type { WeeklyMetrics } from "@/lib/anthropic";

const MAX_SUMMARY_CHARS = 800;
const NUMBER_PATTERN = /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s*%)?/g;

function add(set: Set<number>, value: number) {
  if (!Number.isFinite(value)) return;
  set.add(Math.abs(Math.trunc(value)));
}

function changePercent(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round((Math.abs(current - previous) / previous) * 100);
}

/** Quantities the model is allowed to repeat from this week's metrics. */
export function allowedQuantities(metrics: WeeklyMetrics): Set<number> {
  const set = new Set<number>();
  add(set, metrics.commits.current);
  add(set, metrics.commits.previous);
  add(set, metrics.commits.delta);
  add(set, metrics.prs.thisWeek.opened);
  add(set, metrics.prs.thisWeek.merged);
  add(set, metrics.prs.lastWeek.opened);
  add(set, metrics.prs.lastWeek.merged);
  add(set, metrics.prs.thisWeek.opened - metrics.prs.lastWeek.opened);
  add(set, metrics.prs.thisWeek.merged - metrics.prs.lastWeek.merged);
  add(set, metrics.streak);
  add(set, metrics.activeDays.thisWeek);
  add(set, metrics.activeDays.lastWeek);
  add(set, metrics.activeDays.thisWeek - metrics.activeDays.lastWeek);
  if (metrics.issues) {
    add(set, metrics.issues.thisWeek.opened);
    add(set, metrics.issues.thisWeek.closed);
    add(set, metrics.issues.lastWeek.opened);
    add(set, metrics.issues.lastWeek.closed);
    add(set, metrics.issues.thisWeek.opened - metrics.issues.lastWeek.opened);
    add(set, metrics.issues.thisWeek.closed - metrics.issues.lastWeek.closed);
  }
  return set;
}

function allowedPercents(metrics: WeeklyMetrics): number[] {
  const pairs: Array<[number, number]> = [
    [metrics.commits.current, metrics.commits.previous],
    [metrics.prs.thisWeek.opened, metrics.prs.lastWeek.opened],
    [metrics.prs.thisWeek.merged, metrics.prs.lastWeek.merged],
    [metrics.activeDays.thisWeek, metrics.activeDays.lastWeek],
  ];
  if (metrics.issues) {
    pairs.push(
      [metrics.issues.thisWeek.opened, metrics.issues.lastWeek.opened],
      [metrics.issues.thisWeek.closed, metrics.issues.lastWeek.closed]
    );
  }
  return pairs
    .map(([current, previous]) => changePercent(current, previous))
    .filter((value): value is number => value !== null);
}

/** A numeral glued to a repository-name token is not a quantity claim. */
function isRepoToken(
  text: string,
  index: number,
  raw: string,
  repo: string | null
): boolean {
  if (!repo) return false;
  let start = index;
  let end = index + raw.length;
  while (start > 0 && /[A-Za-z0-9_.-]/.test(text[start - 1]!)) start -= 1;
  while (end < text.length && /[A-Za-z0-9_.-]/.test(text[end]!)) end += 1;
  const token = text.slice(start, end);
  return /[A-Za-z]/.test(token) && repo.includes(token);
}

/** "7 days" / "of 7" describes the calendar week, not a measured total. */
function isWeekLength(text: string, index: number, raw: string): boolean {
  if (raw !== "7") return false;
  const after = text.slice(index + raw.length, index + raw.length + 12);
  const before = text.slice(Math.max(0, index - 8), index);
  return /^\s*-?\s*days?\b/i.test(after) || /\bof\s*$/i.test(before);
}

/**
 * Returns numerals in the summary that the supplied metrics do not support.
 * An empty array means the summary is safe to show.
 */
export function unsupportedQuantities(
  summary: string,
  metrics: WeeklyMetrics
): string[] {
  const text = summary.normalize("NFKC").trim();
  if (!text || text.length > MAX_SUMMARY_CHARS) return ["summary"];
  const quantities = allowedQuantities(metrics);
  const percents = allowedPercents(metrics);
  const unsupported: string[] = [];
  for (const match of text.matchAll(NUMBER_PATTERN)) {
    const raw = match[1];
    const index = match.index ?? 0;
    if (!raw) continue;
    if (isRepoToken(text, index, raw.replace(/,/g, ""), metrics.topRepo)) {
      continue;
    }
    if (!match[2] && isWeekLength(text, index, raw)) continue;
    const value = Number(raw.replace(/,/g, ""));
    if (!Number.isFinite(value)) {
      unsupported.push(raw);
      continue;
    }
    if (match[2]) {
      if (!percents.some((percent) => percent === Math.round(value))) {
        unsupported.push(`${raw}%`);
      }
      continue;
    }
    if (!quantities.has(Math.round(value))) unsupported.push(raw);
  }
  return unsupported;
}
