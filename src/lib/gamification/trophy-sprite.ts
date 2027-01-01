import type { Tier } from "./scoring";
import { TIER_STYLE } from "./tier-palette";

/**
 * The README card's 16x18 pixel trophy cup. Letters are colour roles:
 *   O outline, F tier metal, H highlight, S shade, B base, P plate,
 *   G gem (diamond and legend only), C crown star (legend only).
 * Higher tiers add ornaments, so the shelf reads at a glance.
 */
const CUP = [
  "......CCCC......",
  ".OOOOOOOOOOOOOO.",
  "OOHHFFFFFFFFFSOO",
  "O.OHFFFFFFFFSO.O",
  "O.OHFFGGGGFFSO.O",
  "O.OHFFGFFGFFSO.O",
  ".OOHFFGGGGFFSOO.",
  "...OHFFFFFFFSO..",
  "....OHFFFFFSO...",
  ".....OOFFSOO....",
  "......OFFO......",
  "......OFSO......",
  ".....OOFSOO.....",
  "....OFFFFFSO....",
  "...OOOOOOOOOO...",
  "...OBBBBBBBBO...",
  "...OBPPPPPPBO...",
  "...OOOOOOOOOO...",
];

export interface TrophyColours {
  O: string;
  F: string;
  H: string;
  S: string;
  B: string;
  P: string;
  G: string | null;
  C: string | null;
}

/** The shaded side of a tier's metal. */
export const TIER_SHADE: Record<Tier, string> = {
  bronze: "#5e3415",
  silver: "#6f7a8c",
  gold: "#b9851d",
  platinum: "#2b8f86",
  diamond: "#4a6fd1",
  legend: "#6a1aa3",
};

/** Colours for an earned trophy of `tier`. */
export function trophyColours(tier: Tier): TrophyColours {
  const s = TIER_STYLE[tier];
  return {
    O: "#000000",
    F: s.fill,
    H: s.gem,
    S: TIER_SHADE[tier],
    B: "#2a2f3d",
    P: s.accent,
    G: tier === "diamond" || tier === "legend" ? "#e3ebff" : null,
    C: tier === "legend" ? "#ffd86b" : null,
  };
}

/** A locked trophy: a flat silhouette in the given colours. */
export function lockedTrophyColours(body: string, edge: string): TrophyColours {
  return {
    O: edge,
    F: body,
    H: body,
    S: body,
    B: edge,
    P: body,
    G: null,
    C: null,
  };
}

/**
 * Path data per colour for a sprite, in sprite pixels (one unit per pixel),
 * offset by (x, y) and scaled by `scale`. Ornament pixels without a colour
 * fall back to the metal (G) or are left out (C). Neighbouring pixels of one
 * colour share a rectangle, which keeps a shelf of these small in the HTML.
 */
export function spritePaths(
  rows: readonly string[],
  colours: Record<string, string | null>,
  x = 0,
  y = 0,
  scale = 1
): { fill: string; d: string }[] {
  const byFill = new Map<string, string>();
  const fillOf = (ch: string | undefined) =>
    ch ? (colours[ch] ?? (ch === "G" ? colours.F : null)) : null;

  rows.forEach((row, ry) => {
    let start = 0;
    while (start < row.length) {
      const fill = fillOf(row[start]);
      let end = start + 1;
      while (end < row.length && fillOf(row[end]) === fill) end += 1;
      if (fill) {
        const w = (end - start) * scale;
        byFill.set(
          fill,
          (byFill.get(fill) ?? "") +
            `M${x + start * scale} ${y + ry * scale}h${w}v${scale}h${-w}z`
        );
      }
      start = end;
    }
  });
  return [...byFill].map(([fill, d]) => ({ fill, d }));
}

/** The README card's trophy. */
export function trophyPaths(
  colours: TrophyColours,
  x = 0,
  y = 0,
  scale = 1
): { fill: string; d: string }[] {
  return spritePaths(CUP, { ...colours }, x, y, scale);
}
