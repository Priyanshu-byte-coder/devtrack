/**
 * Shared pieces of the README badges (rank, streak, commits, open source):
 * the near-black panel with its lit stepped outline, the text, the gem, a
 * one-off sheen and the SVG wrapper.
 *
 * Text is Jersey 10 drawn as shapes, because GitHub serves README images
 * through its proxy where web fonts can't load. Animation uses SMIL, which
 * survives that proxy; every animation is finite and ends on the correct
 * frame, so renderers that skip animation see the right badge.
 */

import { BIT_TILE } from "./bit-tile";
import { blockTextPath, blockTextWidth } from "./block-font";

export const BADGE_HEIGHT = 64;

export const BG = "#020204";
/** Unlit blocks and empty bars. */
export const UNLIT = "#1d2338";
export const MUTED = "#a7b2cc";
export const WHITE = "#f5f7fb";
export const UP = "#2fe06a";
export const DOWN = "#ff5c74";
export const CYAN = "#22d8ff";

/** Where the two rows of text start, and where the one big number does. */
export const ROWS = [9, 33] as const;
export const NUMBER_TOP = 11;
/** The icon's square, from the left edge to the first text. */
export const ICON = 66;

const GEM = [
  "..XXX..",
  ".XHHXX.",
  "XHHXXXX",
  "XXXXXXX",
  ".XXXXX.",
  "..XXX..",
  "...X...",
];

export function escapeXml(text: string): string {
  return text.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function gem(
  x: number,
  y: number,
  px: number,
  body: string,
  shine: string,
  sparkle: boolean
): string {
  let bodyPath = "";
  let shinePath = "";
  GEM.forEach((row, ry) =>
    [...row].forEach((c, rx) => {
      if (c === ".") return;
      const seg = `M${x + rx * px} ${y + ry * px}h${px}v${px}h${-px}z`;
      if (c === "H") shinePath += seg;
      else bodyPath += seg;
    })
  );
  const twinkle = sparkle
    ? `<animate attributeName="opacity" values="1;0.25;1" dur="1.2s" begin="0.8s" repeatCount="3"/>`
    : "";
  return `<path d="${bodyPath}" fill="${body}"/><path d="${shinePath}" fill="${shine}">${twinkle}</path>`;
}

export function text(
  t: string,
  x: number,
  y: number,
  scale: number,
  fill: string
): string {
  return `<path d="${blockTextPath(t, x, y, scale)}" fill="${fill}"/>`;
}

/** A rectangle with its corners stepped in twice, `inset` from the badge's edge. */
function stepped(w: number, h: number, inset: number): string {
  const s = 3;
  const [iw, ih] = [w - inset * 2 - s * 4, h - inset * 2 - s * 4];
  return (
    `M${inset + s * 2} ${inset}h${iw}v${s}h${s}v${s}h${s}v${ih}h${-s}v${s}h${-s}v${s}` +
    `h${-iw}v${-s}h${-s}v${-s}h${-s}v${-ih}h${s}v${-s}h${s}z`
  );
}

/** Near-black panel with a lit outline, on nothing: any README colour shows at the corners. */
export function frame(w: number, h: number, line: string): string {
  return (
    `<path d="${stepped(w, h, 0)}" fill="${line}"/>` +
    `<path d="${stepped(w, h, 3)}" fill="${BG}"/>`
  );
}

/** A row of blocks, for days of the week or projects. */
export function cells(
  lit: boolean[],
  x: number,
  y: number,
  size: number,
  gap: number,
  fill: string
): string {
  return lit
    .map((on, i) => {
      const box = `<rect x="${x + i * (size + gap)}" y="${y}" width="${size}" height="${size}"`;
      const begin = 0.3 + i * 0.08;
      return on
        ? `${box} fill="${fill}"><animate attributeName="opacity" values="0;0;1" keyTimes="0;${(begin / (begin + 0.2)).toFixed(2)};1" dur="${(begin + 0.2).toFixed(2)}s" fill="freeze"/></rect>`
        : `${box} fill="${UNLIT}"/>`;
    })
    .join("");
}

/** Progress from 0 to 1 as a bar that fills up once. */
export function bar(
  x: number,
  y: number,
  w: number,
  h: number,
  progress: number,
  fill: string
): string {
  const full = Math.max(2, Math.round(w * Math.min(1, Math.max(0, progress))));
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${UNLIT}"/>` +
    `<rect x="${x}" y="${y}" width="${full}" height="${h}" fill="${fill}">` +
    `<animate attributeName="width" from="0" to="${full}" dur="1s" begin="0.2s" fill="freeze"/></rect>`
  );
}

export interface Word {
  text: string;
  color: string;
}

/** A column of two lines; each line is one or more words in their own colour. */
export function column(
  x: number,
  top: Word[],
  bottom: Word[]
): { svg: string; end: number } {
  let end = x;
  const svg = [top, bottom]
    .map((words, row) => {
      let left = x;
      return words
        .map((word) => {
          const path = text(word.text, left, ROWS[row], 2, word.color);
          const right = left + blockTextWidth(word.text, 2);
          end = Math.max(end, right);
          left = right + 8;
          return path;
        })
        .join("");
    })
    .join("");
  return { svg, end };
}

/** One bright diagonal sheen that sweeps across twice, then rests off-panel. */
export function sheen(w: number, h: number): string {
  return (
    `<g clip-path="url(#panel)"><rect x="-60" y="0" width="22" height="${h}" fill="#ffffff" opacity="0.12" transform="skewX(-20)">` +
    `<animate attributeName="x" from="-60" to="${w + 40}" dur="1.4s" begin="0.3s" repeatCount="2" fill="freeze"/>` +
    `</rect></g>`
  );
}

export function wrap(
  w: number,
  h: number,
  title: string,
  body: string
): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" ` +
    `role="img" aria-label="${escapeXml(title)}" shape-rendering="crispEdges">` +
    `<title>${escapeXml(title)}</title>` +
    `<defs><clipPath id="panel"><rect x="6" y="3" width="${w - 12}" height="${h - 6}"/></clipPath></defs>` +
    body +
    `</svg>`
  );
}

/** Bit's face, for badges with nothing else to show. */
const bitIcon = () =>
  `<g transform="translate(12 11) scale(2.625)">` +
  BIT_TILE.map(({ color, d }) => `<path d="${d}" fill="${color}"/>`).join("") +
  `</g>`;

/** A badge that says something instead of showing a number. */
export function messageBadge({
  message,
  title,
  line = MUTED,
  icon = bitIcon(),
}: {
  message: string;
  title: string;
  line?: string;
  icon?: string;
}): string {
  const words = column(
    ICON,
    [{ text: "DEVTRACK", color: MUTED }],
    [{ text: message, color: WHITE }]
  );
  const w = words.end + 18;
  return wrap(
    w,
    BADGE_HEIGHT,
    title,
    frame(w, BADGE_HEIGHT, line) + icon + words.svg
  );
}
