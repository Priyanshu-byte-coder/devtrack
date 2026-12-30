/**
 * README badges for the streak, monthly commits and open source, in the same
 * frame and font as the rank badge so a README row of them reads as one set.
 *
 * Pure: data in, SVG string out.
 */

import { blockTextWidth } from "./block-font";
import {
  BADGE_HEIGHT as H,
  CYAN,
  ICON,
  MUTED,
  NUMBER_TOP,
  UP,
  WHITE,
  bar,
  cells,
  column,
  frame,
  messageBadge,
  sheen,
  text,
  wrap,
} from "./pixel-badge";

const fmt = new Intl.NumberFormat("en-US");

const EMBER = "#ff7a1a";
const FLAME_MID = "#ffd166";
const FLAME_CORE = "#fff4c2";
const COLD = "#4b5873";
const COLD_LIGHT = "#a7b2cc";
/** Icons are 7 pixels wide, drawn at this size in the middle of their square. */
const PX = 5;
const ICON_X = 5 + Math.round((ICON - 5 - 7 * PX) / 2) - 2;

/** Icon, one huge number and what it counts. */
function counter(icon: string, count: string, unit: string, lit: boolean) {
  const x = ICON + blockTextWidth(count, 4) + 12;
  const words = column(
    x,
    [{ text: "DEVTRACK", color: MUTED }],
    [{ text: unit, color: WHITE }]
  );
  return {
    svg:
      icon +
      text(count, ICON, NUMBER_TOP, 4, lit ? WHITE : COLD_LIGHT) +
      words.svg,
    /** Where the words start and end. */
    x,
    end: words.end,
  };
}

// ── Streak ──────────────────────────────────────────────────────────────

const FLAME = [
  "...O...",
  "...OO..",
  "..OOO..",
  ".OOYOO.",
  ".OYYOO.",
  "OOYYYOO",
  "OYYWYYO",
  "OYWWWYO",
  ".OYYYO.",
];

function flame(lit: boolean): string {
  const px = PX;
  const x0 = ICON_X;
  const y0 = Math.round((H - FLAME.length * px) / 2);
  const paths: Record<string, string> = { O: "", Y: "", W: "" };
  FLAME.forEach((row, ry) =>
    [...row].forEach((c, rx) => {
      if (c !== ".")
        paths[c] += `M${x0 + rx * px} ${y0 + ry * px}h${px}v${px}h${-px}z`;
    })
  );
  if (!lit) {
    return (
      `<path d="${paths.O}" fill="${COLD}"/>` +
      `<path d="${paths.Y}${paths.W}" fill="${COLD_LIGHT}"/>`
    );
  }
  // The inner flame flickers a few times, then settles fully lit.
  return (
    `<path d="${paths.O}" fill="${EMBER}"/>` +
    `<path d="${paths.Y}" fill="${FLAME_MID}">` +
    `<animate attributeName="opacity" values="1;0.55;1;0.8;1" dur="0.6s" begin="0.2s" repeatCount="4"/></path>` +
    `<path d="${paths.W}" fill="${FLAME_CORE}"/>`
  );
}

export type StreakBadgeData =
  | {
      state: "ok";
      current: number;
      longest: number;
      /** The last seven days, oldest first: was there a contribution? */
      lastWeek: boolean[];
    }
  | { state: "syncing" }
  | { state: "rate-limited" }
  | { state: "error" };

/** The seven days ending today, oldest first, as YYYY-MM-DD. */
export function lastSevenDays(today: string): string[] {
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: 7 }, (_, i) =>
    new Date(end - (6 - i) * 86_400_000).toISOString().slice(0, 10)
  );
}

export function renderStreakBadge(data: StreakBadgeData): string {
  if (data.state === "syncing") {
    return messageBadge({
      message: "STREAK SYNCING",
      title: "DevTrack streak: syncing",
      icon: flame(false),
      line: EMBER,
    });
  }
  if (data.state === "rate-limited") {
    return messageBadge({
      message: "TOO MANY REQUESTS",
      title: "DevTrack streak: too many requests, try again soon",
      icon: flame(false),
      line: EMBER,
    });
  }
  if (data.state === "error") {
    return messageBadge({
      message: "STREAK UNAVAILABLE",
      title: "DevTrack streak: unavailable",
      icon: flame(false),
      line: EMBER,
    });
  }

  const lit = data.current > 0;
  const count = fmt.format(data.current);
  const main = counter(flame(lit), count, "DAY STREAK", lit);

  // Right: personal best, and the last week as seven blocks.
  const best = column(
    main.end + 18,
    [
      { text: "BEST", color: MUTED },
      { text: fmt.format(data.longest), color: WHITE },
    ],
    []
  );
  const week = data.lastWeek.slice(-7);
  const [cell, gap] = [12, 3];
  const weekX = main.end + 18;
  const w = Math.max(best.end, weekX + week.length * (cell + gap) - gap) + 18;
  const body =
    frame(w, H, lit ? EMBER : COLD) +
    main.svg +
    best.svg +
    cells(week, weekX, 37, cell, gap, EMBER) +
    (lit ? sheen(w, H) : "");
  const bestDays = `${fmt.format(data.longest)} day${data.longest === 1 ? "" : "s"}`;
  const title = `DevTrack: ${count}-day streak, best ${bestDays}`;
  return wrap(w, H, title, body);
}

// ── Monthly commits ─────────────────────────────────────────────────────

const MONTHS = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];

/** Four pixel bars that grow in from the bottom, one after another. */
function bars(): string {
  const px = PX;
  const heights = [2, 4, 6, 7];
  const x0 = ICON_X;
  const bottom = Math.round((H + 7 * px) / 2);
  return heights
    .map((h, i) => {
      const x = x0 + i * 2 * px;
      const height = h * px;
      const y = bottom - height;
      const begin = (0.2 + i * 0.12).toFixed(2);
      return (
        `<rect x="${x}" y="${y}" width="${px}" height="${height}" fill="${i === 3 ? "#e3fbff" : CYAN}">` +
        `<animate attributeName="height" from="0" to="${height}" dur="0.35s" begin="${begin}s" fill="freeze"/>` +
        `<animate attributeName="y" from="${bottom}" to="${y}" dur="0.35s" begin="${begin}s" fill="freeze"/>` +
        `</rect>`
      );
    })
    .join("");
}

export type CommitsBadgeData =
  | {
      state: "ok";
      commits: number;
      /** Month the count covers: 0-based month and full year. */
      month: number;
      year: number;
      /** How far through the month we are, 0..1, drawn as a bar. */
      monthProgress: number;
    }
  | { state: "rate-limited" }
  | { state: "error" };

export function renderCommitsBadge(data: CommitsBadgeData): string {
  if (data.state === "rate-limited") {
    return messageBadge({
      message: "TOO MANY REQUESTS",
      title: "DevTrack commits: too many requests, try again soon",
      icon: bars(),
      line: CYAN,
    });
  }
  if (data.state === "error") {
    return messageBadge({
      message: "COMMITS UNAVAILABLE",
      title: "DevTrack commits: unavailable",
      icon: bars(),
      line: CYAN,
    });
  }

  const count = fmt.format(data.commits);
  const unit = data.commits === 1 ? "COMMIT" : "COMMITS";
  const main = counter(bars(), count, unit, true);
  const month = MONTHS[data.month] ?? "???";
  const when = column(
    main.end + 18,
    [{ text: "THIS MONTH", color: MUTED }],
    [
      { text: month, color: CYAN },
      { text: String(data.year), color: CYAN },
    ]
  );
  const w = when.end + 18;
  const body =
    frame(w, H, CYAN) +
    main.svg +
    when.svg +
    bar(main.x, 56, w - main.x - 18, 3, data.monthProgress, CYAN) +
    sheen(w, H);
  const title = `DevTrack: ${count} ${unit.toLowerCase()} in ${month.charAt(0)}${month.slice(1).toLowerCase()} ${data.year}`;
  return wrap(w, H, title, body);
}

// ── Open source ─────────────────────────────────────────────────────────

const MERGE_LINE = "#22a35a";
const MERGE_LIGHT = "#d6fbe4";

// Two branches (B) run down and join a trunk (T) that ends in a merge
// commit (M); W marks highlight pixels on the commit nodes.
const MERGE = [
  "WB...WB",
  "BB...BB",
  ".B...B.",
  "..B.B..",
  "...T...",
  "...T...",
  "..WMM..",
  "..MMM..",
  "..MMM..",
];

/** Pixel "git merge" icon: the branches appear, then the trunk, then the merge commit. */
function mergeIcon(lit: boolean): string {
  const px = PX;
  const x0 = ICON_X;
  const y0 = Math.round((H - MERGE.length * px) / 2);
  const paths: Record<string, string> = { B: "", T: "", M: "", W: "", WM: "" };
  MERGE.forEach((row, ry) =>
    [...row].forEach((c, rx) => {
      if (c === ".") return;
      const key = c === "W" && ry > 4 ? "WM" : c;
      paths[key] += `M${x0 + rx * px} ${y0 + ry * px}h${px}v${px}h${-px}z`;
    })
  );
  if (!lit) {
    return (
      `<path d="${paths.B}${paths.T}${paths.M}" fill="${COLD}"/>` +
      `<path d="${paths.W}${paths.WM}" fill="${COLD_LIGHT}"/>`
    );
  }
  // Each step starts hidden and ends fully shown, so a renderer that skips
  // animation draws the finished icon.
  const reveal = (from: number) =>
    `<animate attributeName="opacity" values="0;0;1" keyTimes="0;${from};1" dur="0.9s" fill="freeze"/>`;
  return (
    `<g><path d="${paths.B}" fill="${UP}"/><path d="${paths.W}" fill="${MERGE_LIGHT}"/>${reveal(0.15)}</g>` +
    `<path d="${paths.T}" fill="${MERGE_LINE}">${reveal(0.45)}</path>` +
    `<g><path d="${paths.M}" fill="${UP}"/><path d="${paths.WM}" fill="${MERGE_LIGHT}"/>${reveal(0.75)}</g>`
  );
}

export type OpenSourceBadgeData =
  | {
      state: "ok";
      /** Owners (orgs or users) of 1,000+ star repos with a merged PR from the member. */
      orgs: number;
      /** Merged PRs across all of those repos. */
      mergedPrs: number;
    }
  | { state: "rate-limited" }
  | { state: "error" };

export function renderOpenSourceBadge(data: OpenSourceBadgeData): string {
  if (data.state === "rate-limited") {
    return messageBadge({
      message: "TOO MANY REQUESTS",
      title: "DevTrack open source: too many requests, try again soon",
      icon: mergeIcon(false),
      line: UP,
    });
  }
  if (data.state === "error") {
    return messageBadge({
      message: "OPEN SOURCE UNAVAILABLE",
      title: "DevTrack open source: unavailable",
      icon: mergeIcon(false),
      line: UP,
    });
  }

  const lit = data.orgs > 0;
  const main = counter(
    mergeIcon(lit),
    fmt.format(data.orgs),
    data.orgs === 1 ? "ORG" : "ORGS",
    lit
  );
  // Right: merged PRs, and one lit block per org (up to six).
  const merged = column(
    main.end + 18,
    [{ text: lit ? "MERGED PRS" : "1K+ STAR REPOS", color: MUTED }],
    [
      {
        text: lit ? fmt.format(data.mergedPrs) : "NO MERGES YET",
        color: lit ? UP : COLD_LIGHT,
      },
    ]
  );
  const count = fmt.format(data.orgs);
  const row = Array<boolean>(Math.min(data.orgs, 6)).fill(true);
  // The row starts after the number of merged PRs.
  const rowX =
    main.end + 18 + blockTextWidth(fmt.format(data.mergedPrs), 2) + 12;
  const w = Math.max(merged.end, lit ? rowX + row.length * 11 - 3 : 0) + 18;
  const body =
    frame(w, H, lit ? UP : COLD) +
    main.svg +
    merged.svg +
    cells(row, rowX, 39, 8, 3, UP) +
    (lit ? sheen(w, H) : "");
  const orgs = `${count} ${data.orgs === 1 ? "org" : "orgs"}`;
  const prs = `${fmt.format(data.mergedPrs)} merged ${data.mergedPrs === 1 ? "PR" : "PRs"}`;
  return wrap(w, H, `DevTrack: merged into ${orgs} (1k+ stars), ${prs}`, body);
}
