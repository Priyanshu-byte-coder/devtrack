/**
 * The Hall of Fame README card: one SVG with the member's tier, a medal
 * track per kind of work and the logos of the 1k+ star projects they have
 * merged into.
 *
 * GitHub serves README images through its proxy with a CSP of
 * `default-src 'none'; img-src data:; style-src 'unsafe-inline'`, so text is
 * drawn with the pixel font as shapes and every picture is an inline data
 * URI. Animation is SMIL, finite, and the static attributes already hold the
 * final frame, so a renderer that skips animation still shows the full card.
 */

import { TIERS, type Tier } from "./scoring";
import { TIER_STYLE } from "./tier-palette";
import { blockAdvance, blockTextPath, blockTextWidth } from "./block-font";
import { escapeXml } from "./pixel-badge";
import {
  lockedTrophyColours,
  trophyColours,
  trophyPaths,
} from "./trophy-sprite";
import {
  evaluateCoreTracks,
  maxMedals,
  medalCount,
  type TrackResult,
} from "./achievements";
import {
  CARD_THEMES,
  type CardTheme,
  type HallOfFameData,
} from "./hall-of-fame-types";

export { CARD_THEMES, type CardTheme };

export function parseCardTheme(value: string | null | undefined): CardTheme {
  return (CARD_THEMES as readonly string[]).includes(value ?? "")
    ? (value as CardTheme)
    : "arcade";
}

interface Palette {
  edge: string;
  bg: string;
  bevelLight: string;
  bevelDark: string;
  cell: string;
  fg: string;
  muted: string;
  track: string;
  accent: string;
}

/** Card colours. The names are the site's old themes, kept for existing READMEs. */
const PALETTES: Record<CardTheme, Palette> = {
  arcade: {
    edge: "#000000",
    bg: "#020204",
    bevelLight: "#22d8ff",
    bevelDark: "#0b5f73",
    cell: "#090b14",
    fg: "#f5f7fb",
    muted: "#a7b2cc",
    track: "#1d2338",
    accent: "#22d8ff",
  },
  daylight: {
    edge: "#0f172a",
    bg: "#ffffff",
    bevelLight: "#ffffff",
    bevelDark: "#b6c3d6",
    cell: "#f6f8fc",
    fg: "#0f172a",
    muted: "#475569",
    track: "#d9e2ef",
    accent: "#2563eb",
  },
  terminal: {
    edge: "#000000",
    bg: "#020a04",
    bevelLight: "#15401f",
    bevelDark: "#010402",
    cell: "#051009",
    fg: "#c4ffd0",
    muted: "#6fbf83",
    track: "#15401f",
    accent: "#39ff6a",
  },
  synthwave: {
    edge: "#000000",
    bg: "#12052b",
    bevelLight: "#3a1f6b",
    bevelDark: "#07011a",
    cell: "#1a0a3b",
    fg: "#fbeaff",
    muted: "#b9a3d9",
    track: "#3a1f6b",
    accent: "#ff4fd8",
  },
};

export const CARD_WIDTH = 800;
const PAD = 18;
const HEADER_H = 84;
const COL_H = 244;
const COL_GAP = 4;
const LOGO = 40;
const LOGO_GAP = 8;
const MAX_LOGOS = 14;

export interface CardImages {
  /** The member's avatar as a data URI, or null to draw an initial. */
  avatar: string | null;
  /** owner → data URI; owners without one get a lettered tile. */
  logos: Record<string, string | null>;
}

/**
 * Pixel text. Each glyph is defined once per scale in <defs> and placed with
 * <use>, which keeps a card with a few hundred letters well under 100 KB.
 */
let glyphDefs = new Map<string, string>();

function t(s: string, x: number, y: number, scale: number, fill: string) {
  const uses: string[] = [];
  let left = x;
  for (const ch of s) {
    const at = left;
    left += blockAdvance(ch) * scale;
    if (ch === " ") continue;
    const id = `g${scale}-${ch.codePointAt(0)}`;
    if (!glyphDefs.has(id)) {
      glyphDefs.set(
        id,
        `<path id="${id}" d="${blockTextPath(ch, 0, 0, scale)}"/>`
      );
    }
    uses.push(`<use href="#${id}" x="${at}" y="${y}"/>`);
  }
  return `<g fill="${fill}">${uses.join("")}</g>`;
}

/** Returns the <defs> for every glyph drawn since the last call. */
function takeGlyphDefs(): string {
  const defs = [...glyphDefs.values()].join("");
  glyphDefs = new Map();
  return defs;
}

function w(s: string, scale: number) {
  return blockTextWidth(s, scale);
}

function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

function rect(
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  extra = ""
) {
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}"${extra}/>`;
}

function panel(width: number, height: number, p: Palette) {
  return [
    rect(0, 0, width, height, p.edge),
    rect(2, 2, width - 4, height - 4, p.bg),
    rect(2, 2, width - 4, 2, p.bevelLight),
    rect(2, 2, 2, height - 4, p.bevelLight),
    rect(2, height - 4, width - 4, 2, p.bevelDark),
    rect(width - 4, 2, 2, height - 4, p.bevelDark),
  ].join("");
}

/** A tier name on its own colour, readable on every theme. */
function chip(label: string, right: number, y: number, tier: Tier) {
  const style = TIER_STYLE[tier];
  const tw = w(label, 2);
  const x = right - tw - 12;
  return (
    rect(x, y, tw + 12, 26, style.fill) + t(label, x + 6, y + 3, 2, style.text)
  );
}

function trophy(x: number, y: number, tier: Tier | null, p: Palette) {
  const colours = tier
    ? { ...trophyColours(tier), O: trophyColours(tier).S }
    : lockedTrophyColours(p.track, p.bevelDark);
  return trophyPaths(colours, x, y, 5)
    .map(({ fill, d }) => `<path d="${d}" fill="${fill}"/>`)
    .join("");
}

function valueText(r: TrackResult): string {
  if (r.value === null) return "-";
  if (r.track.id === "rank") return `#${fmt(r.value)}`;
  if (r.track.id === "streak") return `${fmt(r.value)}D`;
  return fmt(r.value);
}

function nextText(r: TrackResult): string {
  if (!r.next) return "MAXED";
  if (r.track.id !== "rank") return `TO ${fmt(r.next.target)}`;
  return r.next.target === 1 ? "TO #1" : `TO TOP ${fmt(r.next.target)}`;
}

/** Shorter names for the tracks whose own don't fit a column. */
const TRACK_NAME: Partial<Record<TrackResult["track"]["id"], string>> = {
  prs: "PULLS",
  opensource: "OSS PRS",
  rank: "TOP RANK",
};

/** One plaque on the shelf: trophy, tier, track, value, progress. */
function trophyColumn(
  r: TrackResult,
  x: number,
  y: number,
  colW: number,
  p: Palette,
  index: number
) {
  const cx = x + colW / 2;
  const centred = (s: string, scale: number) =>
    Math.round(cx - w(s, scale) / 2);
  const parts: string[] = [
    rect(x, y, colW, COL_H, p.track),
    rect(x + 2, y + 2, colW - 4, COL_H - 4, p.cell),
  ];

  // Earned trophies drop onto the shelf one after another.
  const art = trophy(Math.round(cx - 40), y + 12, r.tier, p);
  if (r.tier) {
    const begin = (0.2 + index * 0.12).toFixed(2);
    parts.push(
      `<g>${art}<animateTransform attributeName="transform" type="translate" values="0 -10;0 -10;0 0" keyTimes="0;${(Number(begin) / (Number(begin) + 0.25)).toFixed(3)};1" dur="${(Number(begin) + 0.25).toFixed(2)}s" fill="freeze"/></g>`
    );
  } else {
    parts.push(art);
  }

  // The shelf plank.
  parts.push(rect(x + 8, y + 102, colW - 16, 4, p.bevelLight));
  parts.push(rect(x + 8, y + 106, colW - 16, 2, p.bevelDark));

  if (r.tier) {
    const style = TIER_STYLE[r.tier];
    const label = style.label.toUpperCase();
    // A band across the column: the longest tier name nearly fills it.
    parts.push(
      rect(x + 2, y + 112, colW - 4, 26, style.fill) +
        t(label, centred(label, 2), y + 115, 2, style.text)
    );
  } else {
    parts.push(t("LOCKED", centred("LOCKED", 2), y + 115, 2, p.muted));
  }

  const name = TRACK_NAME[r.track.id] ?? r.track.short;
  parts.push(t(name, centred(name, 2), y + 142, 2, p.muted));
  const value = valueText(r);
  const vScale = w(value, 3) <= colW - 16 ? 3 : 2;
  parts.push(
    t(
      value,
      centred(value, vScale),
      y + (vScale === 3 ? 166 : 171),
      vScale,
      p.fg
    )
  );

  const next = nextText(r);
  parts.push(t(next, centred(next, 2), y + 206, 2, p.muted));
  const barW = colW - 28;
  const barX = x + 14;
  parts.push(rect(barX, y + 232, barW, 6, p.track));
  const fillW = Math.round(barW * (r.next ? r.progress : 1));
  if (fillW > 0) {
    const fill = r.next
      ? TIER_STYLE[r.next.tier].fill
      : TIER_STYLE[r.tier as Tier].fill;
    parts.push(rect(barX, y + 232, fillW, 6, fill));
  }

  return parts.join("");
}

function tile(
  x: number,
  y: number,
  size: number,
  image: string | null,
  letter: string,
  p: Palette
) {
  const inner = image
    ? `<image x="${x + 2}" y="${y + 2}" width="${size - 4}" height="${size - 4}" href="${escapeXml(image)}" preserveAspectRatio="xMidYMid slice"/>`
    : rect(x + 2, y + 2, size - 4, size - 4, p.track) +
      t(
        letter,
        x + Math.round((size - w(letter, size >= 48 ? 3 : 2)) / 2),
        y + Math.round((size - (size >= 48 ? 30 : 20)) / 2),
        size >= 48 ? 3 : 2,
        p.fg
      );
  return rect(x, y, size, size, p.edge) + inner;
}

export function renderHallOfFameCard(
  data: HallOfFameData,
  images: CardImages,
  theme: CardTheme = "arcade"
): string {
  const p = PALETTES[theme];
  glyphDefs = new Map();
  const results = evaluateCoreTracks(data.stats);
  const medals = medalCount(results);
  const most = maxMedals(results);
  const parts: string[] = [];

  // ── Header ────────────────────────────────────────────────────────────
  const login = data.login;
  parts.push(
    tile(PAD, 18, 52, images.avatar, login.charAt(0).toUpperCase(), p)
  );
  // Level and rank share the top row with the card's name, so the member's
  // own name has the whole row below: GitHub names run to 39 characters.
  const textX = PAD + 66;
  const heading = "DEVTRACK HALL OF FAME";
  parts.push(t(heading, textX, 16, 2, p.accent));
  const right = CARD_WIDTH - PAD;
  const handle = `@${login}`;
  const handleScale =
    [3, 2].find((scale) => w(handle, scale) <= right - textX) ?? 1;
  parts.push(t(handle, textX, 45 + (3 - handleScale) * 5, handleScale, p.fg));

  if (data.ranked && data.tier) {
    const label = TIER_STYLE[data.tier].label.toUpperCase();
    parts.push(chip(label, right, 13, data.tier));
    const lineRight = right - w(label, 2) - 12 - 14;
    const room = lineRight - (textX + w(heading, 2) + 20);
    const level = data.level !== null ? `LV ${data.level}` : "";
    const rank = data.rank !== null ? `RANK ${fmt(data.rank)}` : "";
    const total = rank && data.total ? `/${fmt(data.total)}` : "";
    const both = level && rank ? "  " : "";
    // Everything if it fits, then without the total, then the rank alone.
    const line = [level + both + rank + total, level + both + rank, rank].find(
      (text) => w(text, 2) <= room
    );
    if (line) parts.push(t(line, lineRight - w(line, 2), 16, 2, p.fg));
  } else {
    const line = "NOT ON THE LEADERBOARD";
    parts.push(t(line, right - w(line, 2), 16, 2, p.muted));
  }
  parts.push(rect(PAD, HEADER_H, CARD_WIDTH - PAD * 2, 2, p.track));

  // ── Trophy shelf ──────────────────────────────────────────────────────
  const shelfY = HEADER_H + 12;
  // Six columns, or wider ones when the member hides some tracks.
  const colW = Math.floor(
    (CARD_WIDTH - PAD * 2 + COL_GAP) / results.length - COL_GAP
  );
  results.forEach((r, i) => {
    parts.push(trophyColumn(r, PAD + i * (colW + COL_GAP), shelfY, colW, p, i));
  });
  let y = shelfY + COL_H + (data.showOpenSource === false ? 20 : 14);

  // ── Open source wall ──────────────────────────────────────────────────
  const orgs = data.showOpenSource === false ? [] : data.orgs;
  if (data.showOpenSource !== false) {
    const wall =
      orgs.length > 0 ? "CONTRIBUTED TO 1K+ STAR PROJECTS" : "OPEN SOURCE";
    parts.push(t(wall, PAD, y, 2, p.muted));
    y += 26;
    if (orgs.length > 0) {
      const shown = orgs.length > MAX_LOGOS ? MAX_LOGOS - 1 : orgs.length;
      orgs.slice(0, shown).forEach((org, i) => {
        const x = PAD + i * (LOGO + LOGO_GAP);
        parts.push(
          tile(
            x,
            y,
            LOGO,
            images.logos[org.owner] ?? null,
            org.owner.charAt(0).toUpperCase(),
            p
          )
        );
      });
      if (shown < orgs.length) {
        const more = `+${orgs.length - shown}`;
        const x = PAD + shown * (LOGO + LOGO_GAP);
        parts.push(rect(x, y, LOGO, LOGO, p.edge));
        parts.push(rect(x + 2, y + 2, LOGO - 4, LOGO - 4, p.track));
        parts.push(
          t(more, x + Math.round((LOGO - w(more, 2)) / 2), y + 10, 2, p.fg)
        );
      }
      y += LOGO + 2;
    } else {
      parts.push(t("NO MERGES INTO 1K+ STAR REPOS YET", PAD, y, 2, p.fg));
      y += 20;
    }
  }
  // ── Footer ────────────────────────────────────────────────────────────
  y += 16;
  parts.push(rect(PAD, y, CARD_WIDTH - PAD * 2, 2, p.track));
  y += 12;
  parts.push(t("DEVTRACK.LIVE", PAD, y, 2, p.muted));
  const tally = `${medals}/${most} TIERS`;
  parts.push(t(tally, right - w(tally, 2), y, 2, p.accent));
  const height = y + 20 + 14;

  const earned = results
    .filter((r) => r.tier)
    .map((r) => `${r.track.title}: ${TIER_STYLE[r.tier as Tier].label}`);
  const title =
    `DevTrack Hall of Fame for @${data.login}: ${medals} of ${most} trophy tiers` +
    (earned.length ? `. ${earned.join(", ")}` : "") +
    (orgs.length
      ? `. Contributed to 1k+ star projects: ${orgs.map((o) => o.owner).join(", ")}.`
      : ".");

  const sheen =
    `<g clip-path="url(#hof-panel)"><rect x="-80" y="0" width="40" height="${height}" fill="#ffffff" opacity="0.06" transform="skewX(-20)">` +
    `<animate attributeName="x" values="-80;${CARD_WIDTH + 80}" dur="1.6s" begin="0.4s" fill="freeze"/>` +
    `</rect></g>`;

  const body = parts.join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${height}" viewBox="0 0 ${CARD_WIDTH} ${height}" ` +
    `role="img" aria-label="${escapeXml(title)}" shape-rendering="crispEdges">` +
    `<title>${escapeXml(title)}</title>` +
    `<defs>${takeGlyphDefs()}<clipPath id="hof-panel"><rect x="4" y="4" width="${CARD_WIDTH - 8}" height="${height - 8}"/></clipPath></defs>` +
    panel(CARD_WIDTH, height, p) +
    body +
    sheen +
    `</svg>`
  );
}

/** Small card for when the profile is private, unknown or failed to load. */
export function renderHallOfFameMessage(
  message: string,
  theme: CardTheme = "arcade"
): string {
  const p = PALETTES[theme];
  const height = 64;
  const label = message.toUpperCase();
  const width = Math.max(360, w(label, 2) + 40);
  glyphDefs = new Map();
  const body =
    t("DEVTRACK HALL OF FAME", 20, 9, 2, p.accent) + t(label, 20, 34, 2, p.fg);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ` +
    `role="img" aria-label="${escapeXml(message)}" shape-rendering="crispEdges">` +
    `<title>${escapeXml(message)}</title>` +
    `<defs>${takeGlyphDefs()}</defs>` +
    panel(width, height, p) +
    body +
    `</svg>`
  );
}
