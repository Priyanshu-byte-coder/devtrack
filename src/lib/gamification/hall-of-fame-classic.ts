/**
 * The classic Hall of Fame card: the same achievements as the arcade card,
 * drawn as flat translucent glass panels with line icons and plain type
 * instead of pixel art. Solid colours only: no gradients, no animation.
 *
 * Text uses the reader's installed fonts. GitHub's image proxy blocks web
 * fonts, so the stacks below fall back the same way GitHub's own UI does.
 */

import { TIERS, type Tier } from "./scoring";
import { escapeXml } from "./pixel-badge";
import {
  evaluateHallOfFame,
  MAX_MEDALS,
  medalCount,
  type TrackResult,
} from "./achievements";
import type { CardImages } from "./hall-of-fame-card";
import {
  CLASSIC_THEMES,
  type ClassicTheme,
  type HallOfFameData,
} from "./hall-of-fame-types";

export { CLASSIC_THEMES, type ClassicTheme };

export function parseClassicTheme(
  value: string | null | undefined
): ClassicTheme {
  return value === "light" ? "light" : "dark";
}

interface Palette {
  bg: string;
  glass: string;
  glassOpacity: number;
  /** Hairline edge of every panel. */
  rim: string;
  rimOpacity: number;
  shadow: number;
  track: string;
  trackOpacity: number;
  fg: string;
  muted: string;
  faint: string;
  accent: string;
  tiers: Record<Tier, string>;
}

const PALETTES: Record<ClassicTheme, Palette> = {
  dark: {
    bg: "#0b0d12",
    glass: "#ffffff",
    glassOpacity: 0.045,
    rim: "#ffffff",
    rimOpacity: 0.12,
    shadow: 0.35,
    track: "#ffffff",
    trackOpacity: 0.09,
    fg: "#f3f4f6",
    muted: "#a7adba",
    faint: "#6b7280",
    accent: "#3ecf8e",
    tiers: {
      bronze: "#e0a272",
      silver: "#c3cad6",
      gold: "#f2c94c",
      platinum: "#5fe0cf",
      diamond: "#7fb0ff",
      legend: "#c19bff",
    },
  },
  light: {
    bg: "#f1f3f7",
    glass: "#ffffff",
    glassOpacity: 0.8,
    rim: "#0f172a",
    rimOpacity: 0.09,
    shadow: 0.08,
    track: "#0f172a",
    trackOpacity: 0.08,
    fg: "#0f172a",
    muted: "#475569",
    faint: "#8a94a6",
    accent: "#0f9d63",
    tiers: {
      bronze: "#a3602f",
      silver: "#64748b",
      gold: "#a16b00",
      platinum: "#0f766e",
      diamond: "#1d5fd6",
      legend: "#7239d6",
    },
  },
};

const SANS =
  "-apple-system,BlinkMacSystemFont,'Segoe UI','Inter','Noto Sans',Helvetica,Arial,sans-serif";
const MONO =
  "ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace";

const WIDTH = 800;
const PAD = 20;
const COLS = 3;
const GAP = 12;
const GRID_W = WIDTH - PAD * 2;
const CELL_W = (GRID_W - GAP * (COLS - 1)) / COLS;
const CELL_H = 108;
const CELL_PAD = 16;
const TILE = 40;
const CHIP_H = 34;
const CHIP_GAP = 8;
const CHIP_ROWS = 2;
const MAX_NAME = 18;

const TIER_NAME: Record<Tier, string> = {
  bronze: "Bronze",
  silver: "Silver",
  gold: "Gold",
  platinum: "Platinum",
  diamond: "Diamond",
  legend: "Legend",
};

const LABEL: Record<string, string> = {
  commits: "Commits",
  prs: "Pull requests",
  reviews: "Reviews · 1y",
  streak: "Best streak",
  opensource: "Open source",
  rank: "Best rank",
};

/**
 * Line icons in a 24x24 grid (the Lucide set, ISC licence), drawn as strokes
 * so they take the theme colour.
 */
const ICONS: Record<string, string> = {
  commits: '<circle cx="12" cy="12" r="3"/><path d="M3 12h6M15 12h6"/>',
  prs: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M6 9v12"/>',
  reviews:
    '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  streak:
    '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  opensource:
    '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>',
  rank: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  star: '<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>',
  award:
    '<circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/>',
};

/** An icon drawn `size` pixels square with its top-left at (x, y). */
function icon(
  name: string,
  x: number,
  y: number,
  size: number,
  colour: string
) {
  return (
    `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${colour}" ` +
    `stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</g>`
  );
}

/** A tinted glass tile holding an icon. */
function iconTile(
  name: string,
  x: number,
  y: number,
  colour: string,
  size = TILE
) {
  const glyph = Math.round(size * 0.55);
  const off = (size - glyph) / 2;
  return (
    `<rect x="${x + 0.5}" y="${y + 0.5}" width="${size - 1}" height="${size - 1}" rx="${size * 0.3}" ` +
    `fill="${colour}" fill-opacity="0.14" stroke="${colour}" stroke-opacity="0.4"/>` +
    icon(name, x + off, y + off, glyph, colour)
  );
}

/** A glass panel: flat translucent fill, hairline edge, soft shadow. */
function glass(x: number, y: number, w: number, h: number, p: Palette, r = 14) {
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${p.glass}" fill-opacity="${p.glassOpacity}" filter="url(#hof-shadow)"/>` +
    `<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="${r - 0.5}" fill="none" stroke="${p.rim}" stroke-opacity="${p.rimOpacity}"/>`
  );
}

function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

interface TextOptions {
  size?: number;
  weight?: number;
  fill: string;
  anchor?: "start" | "middle" | "end";
  mono?: boolean;
  spacing?: number;
}

function text(s: string, x: number, y: number, o: TextOptions) {
  const font = o.mono ? ` font-family="${MONO}"` : "";
  const spacing = o.spacing ? ` letter-spacing="${o.spacing}"` : "";
  return (
    `<text x="${x}" y="${y}" font-size="${o.size ?? 14}" font-weight="${o.weight ?? 400}" ` +
    `fill="${o.fill}" text-anchor="${o.anchor ?? "start"}"${font}${spacing}>${escapeXml(s)}</text>`
  );
}

/** Small mono, upper-case label, like a section eyebrow. */
function eyebrow(
  s: string,
  x: number,
  y: number,
  fill: string,
  anchor?: "end"
) {
  return text(s.toUpperCase(), x, y, {
    size: 10.5,
    fill,
    mono: true,
    spacing: 1.2,
    anchor,
  });
}

/** A rough width for laying out pills; system fonts vary a little. */
function approxWidth(s: string, size: number, mono = false) {
  return s.length * size * (mono ? 0.62 : 0.56);
}

/** Tinted pill: faint fill and border in the tier colour, text on top. */
function pill(label: string, x: number, y: number, colour: string) {
  const w = pillWidth(label);
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="20" rx="10" fill="${colour}" fill-opacity="0.14" stroke="${colour}" stroke-opacity="0.45"/>` +
    text(label, x + w / 2, y + 14, {
      size: 10.5,
      weight: 500,
      fill: colour,
      anchor: "middle",
      mono: true,
      spacing: 0.8,
    })
  );
}

function pillWidth(label: string) {
  return Math.round(approxWidth(label, 10.5, true) + 16);
}

function valueText(r: TrackResult): string {
  if (r.value === null) return "—";
  if (r.track.id === "rank") return `#${fmt(r.value)}`;
  return fmt(r.value);
}

/** "Diamond 5,000", "Legend #1", "Gold top 25". */
function nextGoal(r: TrackResult): string {
  if (!r.next) return "";
  const t = r.next.target;
  const goal =
    r.track.id !== "rank" ? fmt(t) : t === 1 ? "#1" : `top ${fmt(t)}`;
  return `${TIER_NAME[r.next.tier]} ${goal}`;
}

/** One solid bar towards the next tier, in the current tier's colour. */
function bar(r: TrackResult, x: number, y: number, width: number, p: Palette) {
  const h = 8;
  const colour = r.tier ? p.tiers[r.tier] : p.faint;
  const fw = r.progress > 0 ? Math.max(h, Math.round(width * r.progress)) : 0;
  return (
    `<rect x="${x}" y="${y}" width="${width}" height="${h}" rx="${h / 2}" fill="${p.track}" fill-opacity="${p.trackOpacity}"/>` +
    (fw
      ? `<rect x="${x}" y="${y}" width="${fw}" height="${h}" rx="${h / 2}" fill="${colour}"/>`
      : "")
  );
}

function cell(r: TrackResult, x: number, y: number, p: Palette) {
  const left = x + CELL_PAD;
  const right = x + CELL_W - CELL_PAD;
  const colour = r.tier ? p.tiers[r.tier] : p.faint;
  const parts: string[] = [
    glass(x, y, CELL_W, CELL_H, p),
    iconTile(r.track.id, left, y + CELL_PAD, colour),
    eyebrow(LABEL[r.track.id], left + TILE + 12, y + 30, p.muted),
  ];

  const value = valueText(r);
  parts.push(
    text(value, left + TILE + 12, y + 54, {
      size: 22,
      weight: 600,
      fill: p.fg,
    })
  );
  if (r.track.id === "streak" && r.value !== null) {
    parts.push(
      text("days", left + TILE + 12 + approxWidth(value, 22) + 6, y + 54, {
        size: 12,
        fill: p.faint,
      })
    );
  }

  if (r.tier) {
    const label = TIER_NAME[r.tier].toUpperCase();
    parts.push(pill(label, right - pillWidth(label), y + CELL_PAD, colour));
  } else {
    const w = pillWidth("LOCKED");
    parts.push(
      `<rect x="${right - w + 0.5}" y="${y + CELL_PAD + 0.5}" width="${w - 1}" height="19" rx="9.5" fill="none" stroke="${p.faint}" stroke-opacity="0.5"/>`,
      text("LOCKED", right - w / 2, y + CELL_PAD + 14, {
        size: 10.5,
        fill: p.faint,
        anchor: "middle",
        mono: true,
        spacing: 0.8,
      })
    );
  }

  parts.push(bar(r, left, y + 70, right - left, p));
  if (r.next) {
    parts.push(
      text(`Next: ${nextGoal(r)}`, left, y + 94, { size: 12, fill: p.muted }),
      text(`${Math.floor(r.progress * 100)}%`, right, y + 94, {
        size: 11.5,
        fill: p.muted,
        anchor: "end",
        mono: true,
      })
    );
  } else {
    parts.push(
      text("All tiers reached", left, y + 94, {
        size: 12,
        weight: 500,
        fill: p.accent,
      })
    );
  }
  return parts.join("");
}

function picture(
  x: number,
  y: number,
  size: number,
  radius: number,
  image: string | null,
  letter: string,
  p: Palette,
  clipId: string
) {
  const clip = `<clipPath id="${clipId}"><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${radius}"/></clipPath>`;
  let inner: string;
  if (image) {
    inner = `<image x="${x}" y="${y}" width="${size}" height="${size}" href="${escapeXml(image)}" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice"/>`;
  } else {
    inner =
      `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${radius}" fill="${p.glass}" fill-opacity="${p.glassOpacity * 2}"/>` +
      text(letter, x + size / 2, y + size / 2 + size * 0.17, {
        size: Math.round(size * 0.42),
        weight: 500,
        fill: p.muted,
        anchor: "middle",
      });
  }
  return (
    `<defs>${clip}</defs>` +
    inner +
    `<rect x="${x + 0.5}" y="${y + 0.5}" width="${size - 1}" height="${size - 1}" rx="${radius}" fill="none" stroke="${p.rim}" stroke-opacity="${p.rimOpacity}"/>`
  );
}

interface Chip {
  org: HallOfFameData["orgs"][number] | null;
  name: string;
  count: string;
  x: number;
  row: number;
  w: number;
}

/**
 * Lays project owners out as chips over at most two rows. When they don't
 * all fit, the last chip becomes "+N more".
 */
function layoutChips(orgs: HallOfFameData["orgs"], width: number): Chip[] {
  const chipOf = (org: HallOfFameData["orgs"][number]) => {
    const name =
      org.owner.length > MAX_NAME
        ? `${org.owner.slice(0, MAX_NAME - 1)}…`
        : org.owner;
    const count = `${fmt(org.mergedPrs)} ${org.mergedPrs === 1 ? "PR" : "PRs"}`;
    const w = Math.round(
      CHIP_H +
        2 +
        approxWidth(name, 13) +
        12 +
        approxWidth(count, 12, true) +
        12
    );
    return { org, name, count, w };
  };
  const moreChip = (n: number) => {
    const name = `+${n} more`;
    return {
      org: null,
      name,
      count: "",
      w: Math.round(approxWidth(name, 12, true) + 24),
    };
  };

  const placed: Chip[] = [];
  let x = 0;
  let row = 0;
  for (let i = 0; i < orgs.length; i++) {
    const c = chipOf(orgs[i]);
    if (x > 0 && x + c.w > width) {
      row += 1;
      x = 0;
    }
    const last = row === CHIP_ROWS - 1;
    const rest = orgs.length - i - 1;
    // On the last row, keep room for the "+N more" chip if anything is left.
    const reserve = last && rest > 0 ? moreChip(rest).w + CHIP_GAP : 0;
    if (row >= CHIP_ROWS || x + c.w + reserve > width) {
      const more = moreChip(orgs.length - i);
      if (row >= CHIP_ROWS) {
        row = CHIP_ROWS - 1;
        const prev = placed[placed.length - 1];
        x = prev.x + prev.w + CHIP_GAP;
      }
      placed.push({ ...more, x, row });
      return placed;
    }
    placed.push({ ...c, x, row });
    x += c.w + CHIP_GAP;
  }
  return placed;
}

export function renderHallOfFameClassic(
  data: HallOfFameData,
  images: CardImages,
  theme: ClassicTheme = "dark"
): string {
  const p = PALETTES[theme];
  const results = evaluateHallOfFame(data.stats);
  const earned = medalCount(results);
  const parts: string[] = [];
  const right = WIDTH - PAD;

  // ── Header, straight on the backdrop ──────────────────────────────────
  parts.push(
    picture(
      PAD + 4,
      PAD + 2,
      52,
      26,
      images.avatar,
      data.login.charAt(0).toUpperCase(),
      p,
      "hof-avatar"
    ),
    icon("award", PAD + 70, PAD + 5, 14, p.accent),
    eyebrow("Hall of Fame · devtrack.live", PAD + 89, PAD + 16, p.accent),
    text(data.login, PAD + 70, PAD + 44, { size: 22, weight: 600, fill: p.fg })
  );
  if (data.tier) {
    const label = `${TIER_NAME[data.tier].toUpperCase()} TIER`;
    parts.push(
      pill(label, right - 4 - pillWidth(label), PAD + 4, p.tiers[data.tier])
    );
  }
  const facts = [
    data.level !== null ? `LV ${data.level}` : null,
    data.rank !== null
      ? `RANK #${fmt(data.rank)}${data.total ? ` / ${fmt(data.total)}` : ""}`
      : null,
    `${earned}/${MAX_MEDALS} TIERS`,
  ].filter(Boolean) as string[];
  parts.push(eyebrow(facts.join(" · "), right - 4, PAD + 44, p.muted, "end"));

  // ── Achievement panels ────────────────────────────────────────────────
  let y = PAD + 72;
  results.forEach((r, i) => {
    parts.push(
      cell(
        r,
        PAD + (i % COLS) * (CELL_W + GAP),
        y + Math.floor(i / COLS) * (CELL_H + GAP),
        p
      )
    );
  });
  y += Math.ceil(results.length / COLS) * (CELL_H + GAP);

  // ── Open source: one chip per project owner with its merged PRs ─────
  const orgs = data.orgs;
  const colour = orgs.length ? p.accent : p.faint;
  const labelX = PAD + CELL_PAD + TILE + 12;
  let rowH = 72;
  if (orgs.length === 0) {
    parts.push(
      glass(PAD, y, GRID_W, rowH, p),
      iconTile("opensource", PAD + CELL_PAD, y + (rowH - TILE) / 2, colour),
      eyebrow("Open source · 1k+ stars", labelX, y + 31, p.muted),
      text("No merges into 1,000+ star projects yet", labelX, y + 51, {
        size: 14,
        fill: p.faint,
      })
    );
  } else {
    const chips = layoutChips(orgs, GRID_W - CELL_PAD * 2);
    const rows = chips.reduce((n, c) => Math.max(n, c.row + 1), 0);
    rowH = 64 + rows * (CHIP_H + CHIP_GAP) - CHIP_GAP + CELL_PAD;
    parts.push(
      glass(PAD, y, GRID_W, rowH, p),
      iconTile("opensource", PAD + CELL_PAD, y + CELL_PAD, colour),
      eyebrow("Open source", labelX, y + 31, p.muted),
      text(
        "Merged pull requests in projects with 1,000+ stars",
        labelX,
        y + 50,
        {
          size: 13,
          fill: p.fg,
        }
      )
    );
    chips.forEach((c, i) => {
      const cx = PAD + CELL_PAD + c.x;
      const cy = y + 64 + c.row * (CHIP_H + CHIP_GAP);
      parts.push(
        `<rect x="${cx + 0.5}" y="${cy + 0.5}" width="${c.w - 1}" height="${CHIP_H - 1}" rx="${CHIP_H / 2}" ` +
          `fill="${p.glass}" fill-opacity="${p.glassOpacity}" stroke="${p.rim}" stroke-opacity="${p.rimOpacity}"/>`
      );
      if (!c.org) {
        parts.push(
          text(c.name, cx + c.w / 2, cy + 21, {
            size: 12,
            fill: p.muted,
            anchor: "middle",
            mono: true,
          })
        );
        return;
      }
      parts.push(
        picture(
          cx + 5,
          cy + 5,
          CHIP_H - 10,
          (CHIP_H - 10) / 2,
          images.logos[c.org.owner] ?? null,
          c.org.owner.charAt(0).toUpperCase(),
          p,
          `hof-logo-${i}`
        ),
        text(c.name, cx + CHIP_H + 2, cy + 21.5, {
          size: 13,
          weight: 500,
          fill: p.fg,
        }),
        text(c.count, cx + c.w - 12, cy + 21.5, {
          size: 12,
          fill: p.accent,
          anchor: "end",
          mono: true,
        })
      );
    });
  }
  y += rowH;
  const height = y + PAD;

  const earnedList = results
    .filter((r) => r.tier)
    .map((r) => `${r.track.title}: ${TIER_NAME[r.tier as Tier]}`);
  const title =
    `DevTrack Hall of Fame for @${data.login}: ${earned} of ${MAX_MEDALS} tiers` +
    (earnedList.length ? `. ${earnedList.join(", ")}` : "") +
    (orgs.length
      ? `. Merged pull requests in 1k+ star projects: ${orgs
          .map((o) => `${o.owner} ${o.mergedPrs}`)
          .join(", ")}.`
      : ".");

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" ` +
    `role="img" aria-label="${escapeXml(title)}" font-family="${SANS}">` +
    `<title>${escapeXml(title)}</title>` +
    backdrop(p, WIDTH, height) +
    parts.join("") +
    `</svg>`
  );
}

/** The card background and the shared shadow filter. */
function backdrop(p: Palette, width: number, height: number) {
  return (
    `<defs><filter id="hof-shadow" x="-20%" y="-20%" width="140%" height="160%">` +
    `<feDropShadow dx="0" dy="4" stdDeviation="8" flood-color="#000000" flood-opacity="${p.shadow}"/></filter></defs>` +
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="16" fill="${p.bg}" stroke="${p.rim}" stroke-opacity="${p.rimOpacity}"/>`
  );
}

/** Small classic card for private, unknown or failing profiles. */
export function renderHallOfFameClassicMessage(
  message: string,
  theme: ClassicTheme = "dark"
): string {
  const p = PALETTES[theme];
  const width = 440;
  const height = 76;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ` +
    `role="img" aria-label="${escapeXml(message)}" font-family="${SANS}">` +
    `<title>${escapeXml(message)}</title>` +
    backdrop(p, width, height) +
    eyebrow("DevTrack · Hall of Fame", 22, 30, p.accent) +
    text(message, 22, 54, { size: 14, fill: p.fg }) +
    `</svg>`
  );
}
