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
import { GLYPH_ADVANCE, pixelTextPath, pixelTextWidth } from "./pixel-font";
import { escapeXml } from "./pixel-badge";
import {
  lockedTrophyColours,
  trophyColours,
  trophyPaths,
} from "./trophy-sprite";
import {
  evaluateHallOfFame,
  medalCount,
  MAX_MEDALS,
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

/** Mirrors the site themes in globals.css. */
const PALETTES: Record<CardTheme, Palette> = {
  arcade: {
    edge: "#000000",
    bg: "#0b1020",
    bevelLight: "#2b3a5c",
    bevelDark: "#05070f",
    cell: "#0f1730",
    fg: "#f5f7fb",
    muted: "#8a9bc0",
    track: "#1e2b40",
    accent: "#6ba8ff",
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
const COL_W = 124;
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
 * Always upper-case, because lower-case "v" is the font's down arrow.
 */
let glyphDefs = new Map<string, string>();

function t(s: string, x: number, y: number, scale: number, fill: string) {
  const uses: string[] = [];
  [...s.toUpperCase()].forEach((ch, i) => {
    if (ch === " ") return;
    const id = `g${scale}-${ch.codePointAt(0)}`;
    if (!glyphDefs.has(id)) {
      glyphDefs.set(
        id,
        `<path id="${id}" d="${pixelTextPath(ch, 0, 0, scale)}"/>`
      );
    }
    uses.push(
      `<use href="#${id}" x="${x + i * GLYPH_ADVANCE * scale}" y="${y}"/>`
    );
  });
  return `<g fill="${fill}">${uses.join("")}</g>`;
}

/** Returns the <defs> for every glyph drawn since the last call. */
function takeGlyphDefs(): string {
  const defs = [...glyphDefs.values()].join("");
  glyphDefs = new Map();
  return defs;
}

function w(s: string, scale: number) {
  return pixelTextWidth(s, scale);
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
    rect(x, y, tw + 12, 22, style.fill) +
    rect(x, y + 20, tw + 12, 2, "#000000", ' opacity="0.25"') +
    t(label, x + 6, y + 4, 2, style.text)
  );
}

function trophy(x: number, y: number, tier: Tier | null, p: Palette) {
  const colours = tier
    ? trophyColours(tier)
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

/** One plaque on the shelf: trophy, tier, track, value, progress. */
function trophyColumn(
  r: TrackResult,
  x: number,
  y: number,
  p: Palette,
  index: number
) {
  const cx = x + COL_W / 2;
  const centred = (s: string, scale: number) =>
    Math.round(cx - w(s, scale) / 2);
  const parts: string[] = [
    rect(x, y, COL_W, COL_H, p.track),
    rect(x + 2, y + 2, COL_W - 4, COL_H - 4, p.cell),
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
  parts.push(rect(x + 8, y + 102, COL_W - 16, 4, p.bevelLight));
  parts.push(rect(x + 8, y + 106, COL_W - 16, 2, p.bevelDark));

  if (r.tier) {
    const style = TIER_STYLE[r.tier];
    const label = style.label.toUpperCase();
    const cw = w(label, 2) + 12;
    parts.push(
      rect(Math.round(cx - cw / 2), y + 118, cw, 22, style.fill) +
        t(label, Math.round(cx - cw / 2) + 6, y + 122, 2, style.text)
    );
  } else {
    parts.push(t("LOCKED", centred("LOCKED", 2), y + 122, 2, p.muted));
  }

  parts.push(t(r.track.short, centred(r.track.short, 2), y + 152, 2, p.muted));
  const value = valueText(r);
  const vScale = w(value, 3) <= COL_W - 16 ? 3 : 2;
  parts.push(t(value, centred(value, vScale), y + 174, vScale, p.fg));

  const next = nextText(r);
  parts.push(t(next, centred(next, 2), y + 206, 2, p.muted));
  const barW = COL_W - 28;
  const barX = x + 14;
  parts.push(rect(barX, y + 226, barW, 6, p.track));
  const fillW = Math.round(barW * (r.next ? r.progress : 1));
  if (fillW > 0) {
    const fill = r.next
      ? TIER_STYLE[r.next.tier].fill
      : TIER_STYLE[r.tier as Tier].fill;
    parts.push(rect(barX, y + 226, fillW, 6, fill));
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
        y + Math.round((size - (size >= 48 ? 21 : 14)) / 2),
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
  const results = evaluateHallOfFame(data.stats);
  const medals = medalCount(results);
  const parts: string[] = [];

  // ── Header ────────────────────────────────────────────────────────────
  const login = data.login.toUpperCase();
  parts.push(tile(PAD, 18, 52, images.avatar, login.charAt(0), p));
  parts.push(t("DEVTRACK HALL OF FAME", PAD + 66, 20, 2, p.accent));
  const handle = `@${login}`;
  const handleRoom = 420;
  const handleScale = w(handle, 3) <= handleRoom ? 3 : 2;
  parts.push(
    t(handle, PAD + 66, handleScale === 3 ? 44 : 48, handleScale, p.fg)
  );

  const right = CARD_WIDTH - PAD;
  if (data.ranked && data.tier) {
    parts.push(chip(TIER_STYLE[data.tier].label, right + 12, 16, data.tier));
    const bits = [
      data.level !== null ? `LV ${data.level}` : null,
      data.rank !== null
        ? `RANK ${fmt(data.rank)}${data.total ? `/${fmt(data.total)}` : ""}`
        : null,
    ].filter(Boolean) as string[];
    const line = bits.join("  ");
    parts.push(t(line, right - w(line, 2), 48, 2, p.fg));
  } else {
    const line = "NOT ON THE LEADERBOARD";
    parts.push(t(line, right - w(line, 2), 34, 2, p.muted));
  }
  parts.push(rect(PAD, HEADER_H, CARD_WIDTH - PAD * 2, 2, p.track));

  // ── Trophy shelf ──────────────────────────────────────────────────────
  const shelfY = HEADER_H + 14;
  results.forEach((r, i) => {
    parts.push(trophyColumn(r, PAD + i * (COL_W + COL_GAP), shelfY, p, i));
  });
  let y = shelfY + COL_H + 18;

  // ── Open source wall ──────────────────────────────────────────────────
  const orgs = data.orgs;
  const heading =
    orgs.length > 0 ? "MERGED PRS IN 1K+ STAR PROJECTS" : "OPEN SOURCE";
  parts.push(t(heading, PAD, y, 2, p.muted));
  y += 22;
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
      // Merged pull requests into this owner, centred under its logo.
      const count = fmt(org.mergedPrs);
      parts.push(
        t(
          count,
          x + Math.round((LOGO - w(count, 2)) / 2),
          y + LOGO + 8,
          2,
          p.fg
        )
      );
    });
    if (shown < orgs.length) {
      const more = `+${orgs.length - shown}`;
      const x = PAD + shown * (LOGO + LOGO_GAP);
      parts.push(rect(x, y, LOGO, LOGO, p.edge));
      parts.push(rect(x + 2, y + 2, LOGO - 4, LOGO - 4, p.track));
      parts.push(
        t(more, x + Math.round((LOGO - w(more, 2)) / 2), y + 13, 2, p.fg)
      );
    }
    y += LOGO + 22;
  } else {
    parts.push(t("NO MERGES INTO 1K+ STAR REPOS YET", PAD, y + 4, 2, p.fg));
    y += 18;
  }

  // ── Footer ────────────────────────────────────────────────────────────
  y += 18;
  parts.push(rect(PAD, y, CARD_WIDTH - PAD * 2, 2, p.track));
  y += 12;
  parts.push(t("DEVTRACK.LIVE", PAD, y, 2, p.muted));
  const tally = `${medals}/${MAX_MEDALS} TIERS`;
  parts.push(t(tally, right - w(tally, 2), y, 2, p.accent));
  const height = y + 14 + PAD;

  const earned = results
    .filter((r) => r.tier)
    .map((r) => `${r.track.title}: ${TIER_STYLE[r.tier as Tier].label}`);
  const title =
    `DevTrack Hall of Fame for @${data.login}: ${medals} of ${MAX_MEDALS} trophy tiers` +
    (earned.length ? `. ${earned.join(", ")}` : "") +
    (orgs.length
      ? `. Merged pull requests in 1k+ star projects: ${orgs
          .map((o) => `${o.owner} ${o.mergedPrs}`)
          .join(", ")}.`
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
    t("DEVTRACK HALL OF FAME", 20, 16, 2, p.accent) + t(label, 20, 36, 2, p.fg);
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
