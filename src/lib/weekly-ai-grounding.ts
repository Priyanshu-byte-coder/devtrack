import type { WeeklyMetrics } from "@/lib/anthropic";

const MAX_SUMMARY_CHARS = 800;
const NUMBER_PATTERN =
  /(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?([eE][+-]?\d+)?(\s*%)?/g;
const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  dozen: 12,
};

const SCALE_WORDS: Array<{ word: string; min: number; max: number }> = [
  { word: "hundred", min: 100, max: 999 },
  { word: "thousand", min: 1_000, max: 999_999 },
  { word: "million", min: 1_000_000, max: 999_999_999 },
  { word: "billion", min: 1_000_000_000, max: Number.MAX_SAFE_INTEGER },
];

function add(set: Set<number>, value: number) {
  if (!Number.isFinite(value)) return;
  set.add(Math.abs(Math.trunc(value)));
}

function changePercent(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round((Math.abs(current - previous) / previous) * 100);
}

function addSigned(set: Set<number>, value: number) {
  if (!Number.isFinite(value)) return;
  set.add(Math.trunc(value));
}

/** Signed differences. A leading minus is allowed only for one of these. */
function signedQuantities(metrics: WeeklyMetrics): Set<number> {
  const set = new Set<number>();
  addSigned(set, metrics.commits.delta);
  addSigned(set, metrics.prs.thisWeek.opened - metrics.prs.lastWeek.opened);
  addSigned(set, metrics.prs.thisWeek.merged - metrics.prs.lastWeek.merged);
  addSigned(set, metrics.activeDays.thisWeek - metrics.activeDays.lastWeek);
  if (metrics.issues) {
    addSigned(
      set,
      metrics.issues.thisWeek.opened - metrics.issues.lastWeek.opened
    );
    addSigned(
      set,
      metrics.issues.thisWeek.closed - metrics.issues.lastWeek.closed
    );
  }
  return set;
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

/** Directions in which a rounded percentage actually occurs. */
function percentDirections(
  metrics: WeeklyMetrics
): Map<number, Set<"up" | "down">> {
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
  const directions = new Map<number, Set<"up" | "down">>();
  for (const [current, previous] of pairs) {
    const percent = changePercent(current, previous);
    if (percent === null || current === previous) continue;
    const direction = current > previous ? "up" : "down";
    const existing = directions.get(percent) ?? new Set<"up" | "down">();
    existing.add(direction);
    directions.set(percent, existing);
  }
  return directions;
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

function countsFor(
  kind: "commit" | "pull" | "issue" | "day" | "streak",
  metrics: WeeklyMetrics
): Set<number> {
  const set = new Set<number>();
  if (kind === "commit") {
    add(set, metrics.commits.current);
    add(set, metrics.commits.previous);
    add(set, metrics.commits.delta);
    return set;
  }
  if (kind === "pull") {
    add(set, metrics.prs.thisWeek.opened);
    add(set, metrics.prs.thisWeek.merged);
    add(set, metrics.prs.lastWeek.opened);
    add(set, metrics.prs.lastWeek.merged);
    add(set, metrics.prs.thisWeek.opened - metrics.prs.lastWeek.opened);
    add(set, metrics.prs.thisWeek.merged - metrics.prs.lastWeek.merged);
    return set;
  }
  if (kind === "issue") {
    if (!metrics.issues) return set;
    add(set, metrics.issues.thisWeek.opened);
    add(set, metrics.issues.thisWeek.closed);
    add(set, metrics.issues.lastWeek.opened);
    add(set, metrics.issues.lastWeek.closed);
    add(set, metrics.issues.thisWeek.opened - metrics.issues.lastWeek.opened);
    add(set, metrics.issues.thisWeek.closed - metrics.issues.lastWeek.closed);
    return set;
  }
  if (kind === "day") {
    add(set, metrics.activeDays.thisWeek);
    add(set, metrics.activeDays.lastWeek);
    add(set, metrics.activeDays.thisWeek - metrics.activeDays.lastWeek);
    return set;
  }
  add(set, metrics.streak);
  return set;
}

/** The noun glued to a figure, when the summary names one. */
function adjacentKind(
  text: string,
  index: number,
  raw: string
): "commit" | "pull" | "issue" | "day" | "streak" | null {
  const after = text.slice(index + raw.length);
  const next = /^\s+([A-Za-z]+)/.exec(after)?.[1]?.toLowerCase();
  if (!next) return null;
  if (/^commits?$/.test(next)) return "commit";
  if (/^(?:pull|prs?)$/.test(next)) return "pull";
  if (/^issues?$/.test(next)) return "issue";
  if (/^days?$/.test(next)) return "day";
  if (next === "streak") return "streak";
  return null;
}

/** "7 days" and "7-day" name the calendar week, not a measured total. */
function isWeekLength(text: string, index: number, raw: string): boolean {
  if (raw !== "7" && raw.toLowerCase() !== "seven") return false;
  const after = text.slice(index + raw.length, index + raw.length + 12);
  return /^\s*-?\s*days?\b/i.test(after);
}

function contradictoryPercents(text: string, metrics: WeeklyMetrics): string[] {
  const directions = percentDirections(metrics);
  const unsupported: string[] = [];
  const patterns: Array<{ direction: "up" | "down"; pattern: RegExp }> = [
    {
      direction: "down",
      pattern:
        /\b(?:down|fewer|lower|dropped|fell|decreased)\b[^.]{0,16}?(\d+)\s*%|(\d+)\s*%\s*(?:down|fewer|less|lower)\b/gi,
    },
    {
      direction: "up",
      pattern:
        /\b(?:up|higher|rose|grew|increased)\b[^.]{0,16}?(\d+)\s*%|(\d+)\s*%\s*(?:up|more|higher)\b/gi,
    },
  ];
  for (const { direction, pattern } of patterns) {
    for (const match of text.matchAll(pattern)) {
      const raw = match[1] ?? match[2];
      if (!raw) continue;
      const percent = Number(raw);
      const seen = directions.get(percent);
      if (seen && !seen.has(direction))
        unsupported.push(`${raw}% ${direction}`);
    }
  }
  return unsupported;
}

function unsupportedNumberWords(
  text: string,
  quantities: Set<number>,
  metrics: WeeklyMetrics
): string[] {
  const unsupported: string[] = [];
  const pattern = new RegExp(
    `\\b(${Object.keys(NUMBER_WORDS).join("|")})\\b`,
    "gi"
  );
  for (const match of text.matchAll(pattern)) {
    const word = match[1]?.toLowerCase();
    if (!word) continue;
    const value = NUMBER_WORDS[word];
    const index = match.index ?? 0;
    if (value === 7 && isWeekLength(text, index, word)) continue;
    if (!quantities.has(value)) {
      unsupported.push(word);
      continue;
    }
    const kind = adjacentKind(text, index, word);
    if (kind && !countsFor(kind, metrics).has(value)) unsupported.push(word);
  }
  return unsupported;
}

function unsupportedScaleWords(
  text: string,
  quantities: Set<number>
): string[] {
  const unsupported: string[] = [];
  for (const { word, min, max } of SCALE_WORDS) {
    if (!new RegExp(`\\b${word}\\b`, "i").test(text)) continue;
    const inRange = [...quantities].some(
      (value) => value >= min && value <= max
    );
    if (!inRange) unsupported.push(word);
  }
  return unsupported;
}

/**
 * Returns numerals in the summary that the supplied metrics do not support.
 * An empty array means every digit claim is allowed.
 */
export function unsupportedQuantities(
  summary: string,
  metrics: WeeklyMetrics
): string[] {
  const text = summary.normalize("NFKC").trim();
  if (!text || text.length > MAX_SUMMARY_CHARS) return ["summary"];
  // NFKC folds fullwidth digits. Other decimal digits (Arabic, Devanagari)
  // stay as letters to the ASCII scanner, so reject them outright.
  if (/\p{Nd}/u.test(text.replace(/[0-9]/g, ""))) return ["numeral"];
  const quantities = allowedQuantities(metrics);
  const signed = signedQuantities(metrics);
  const percents = allowedPercents(metrics);
  const unsupported: string[] = [];
  for (const match of text.matchAll(NUMBER_PATTERN)) {
    const whole = match[1];
    const fraction = match[2] ?? "";
    const exponent = match[3] ?? "";
    const percent = match[4] ?? "";
    const index = match.index ?? 0;
    if (!whole) continue;
    const literal = `${whole}${fraction}${exponent}`;
    const negative =
      index > 0 &&
      text[index - 1] === "-" &&
      (index < 2 || !/\d/.test(text[index - 2] ?? ""));
    if (
      !negative &&
      !fraction &&
      !exponent &&
      !percent &&
      isRepoToken(text, index, whole, metrics.topRepo)
    ) {
      continue;
    }
    if (
      !negative &&
      !fraction &&
      !exponent &&
      !percent &&
      isWeekLength(text, index, whole)
    ) {
      continue;
    }
    const value = Number(`${whole.replace(/,/g, "")}${fraction}${exponent}`);
    if (fraction || !Number.isFinite(value) || !Number.isInteger(value)) {
      unsupported.push(
        `${negative ? "-" : ""}${percent ? `${literal}%` : literal}`
      );
      continue;
    }
    if (negative) {
      if (percent || !signed.has(-value)) {
        unsupported.push(`-${percent ? `${literal}%` : literal}`);
      }
      continue;
    }
    if (percent) {
      if (!percents.includes(value)) unsupported.push(`${literal}%`);
      continue;
    }
    if (!quantities.has(value)) {
      unsupported.push(literal);
      continue;
    }
    const kind = adjacentKind(text, index, literal);
    if (kind && !countsFor(kind, metrics).has(value)) {
      unsupported.push(literal);
    }
  }
  return [
    ...unsupported,
    ...contradictoryPercents(text, metrics),
    ...unsupportedNumberWords(text, quantities, metrics),
    ...unsupportedScaleWords(text, quantities),
  ];
}

type WeeklyClaim = { metric: string; value: number | string };

function metricValue(
  metric: string,
  metrics: WeeklyMetrics
): number | string | undefined {
  const values: Record<string, number | string | undefined> = {
    commits_this_week: metrics.commits.current,
    commits_last_week: metrics.commits.previous,
    commit_delta: metrics.commits.delta,
    commit_trend: metrics.commits.trend,
    prs_opened_this_week: metrics.prs.thisWeek.opened,
    prs_merged_this_week: metrics.prs.thisWeek.merged,
    prs_opened_last_week: metrics.prs.lastWeek.opened,
    prs_merged_last_week: metrics.prs.lastWeek.merged,
    active_days_this_week: metrics.activeDays.thisWeek,
    active_days_last_week: metrics.activeDays.lastWeek,
    current_streak_days: metrics.streak,
    top_repository: metrics.topRepo ?? "none",
    issues_opened_this_week: metrics.issues?.thisWeek.opened,
    issues_closed_this_week: metrics.issues?.thisWeek.closed,
    issues_opened_last_week: metrics.issues?.lastWeek.opened,
    issues_closed_last_week: metrics.issues?.lastWeek.closed,
  };
  return values[metric];
}

function claimsMatchServer(
  claims: unknown,
  metrics: WeeklyMetrics
): claims is WeeklyClaim[] {
  if (!Array.isArray(claims)) return false;
  for (const claim of claims) {
    if (!claim || typeof claim !== "object") return false;
    const record = claim as Record<string, unknown>;
    if (typeof record.metric !== "string") return false;
    const expected = metricValue(record.metric, metrics);
    if (expected === undefined || record.value !== expected) return false;
  }
  return true;
}

function structuredSummary(
  raw: string
): { summary: string; claims: unknown } | null {
  const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = (fenced?.[1] ?? raw).trim();
  if (!candidate.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    if (typeof parsed.summary !== "string" || !("claims" in parsed))
      return null;
    return { summary: parsed.summary, claims: parsed.claims };
  } catch {
    return null;
  }
}

/**
 * Returns the summary a user may see. Structured replies must name each
 * figure and match the server value. Prose replies are kept only when every
 * digit they contain is one of those server values.
 */
export function acceptWeeklySummary(
  raw: string,
  metrics: WeeklyMetrics
): string | null {
  const text = raw.normalize("NFKC").trim();
  const structured = structuredSummary(text);
  // A truncated or non-JSON object must not be shown as the summary.
  if (!structured && (text.startsWith("{") || text.startsWith("```"))) {
    return null;
  }
  const summary = structured ? structured.summary.trim() : text;
  if (!summary || summary.length > MAX_SUMMARY_CHARS) return null;
  if (structured && !claimsMatchServer(structured.claims, metrics)) return null;
  if (unsupportedQuantities(summary, metrics).length > 0) return null;
  return summary;
}
