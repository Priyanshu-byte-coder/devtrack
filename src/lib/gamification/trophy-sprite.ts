import type { Tier } from "./scoring";
import { TIER_STYLE } from "./tier-palette";

/**
 * A 16x18 pixel trophy cup, shared by the README card (SVG) and the profile
 * section (React). Letters are colour roles:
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

export const TROPHY_W = 16;
export const TROPHY_H = CUP.length;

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

const SHADE: Record<Tier, string> = {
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
    S: SHADE[tier],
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
 * Path data per colour, in sprite pixels (one unit per pixel), offset by
 * (x, y) and scaled by `scale`. Ornament pixels fall back to the metal colour
 * when the tier has no ornament.
 */
export function trophyPaths(
  colours: TrophyColours,
  x = 0,
  y = 0,
  scale = 1
): { fill: string; d: string }[] {
  const byFill = new Map<string, string>();
  CUP.forEach((row, ry) => {
    [...row].forEach((ch, rx) => {
      if (ch === ".") return;
      let fill: string | null = colours[ch as keyof TrophyColours];
      if (ch === "G" && !fill) fill = colours.F;
      if (ch === "C" && !fill) return;
      if (!fill) return;
      byFill.set(
        fill,
        (byFill.get(fill) ?? "") +
          `M${x + rx * scale} ${y + ry * scale}h${scale}v${scale}h${-scale}z`
      );
    });
  });
  return [...byFill].map(([fill, d]) => ({ fill, d }));
}
