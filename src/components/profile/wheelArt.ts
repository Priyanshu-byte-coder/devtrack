import type { Tier } from "@/lib/gamification/scoring";

/** Blocks across the wheel's rim: the days of a week. */
export const WHEEL_ROWS = 7;
/** Weeks around a full year's wheel. */
export const WHEEL_WEEKS = 52;

/** Pixel art for the wheel's hub: a letter picks a colour, "." is empty. */
export interface WheelArt {
  px: string[];
  pal: Record<string, string>;
  /** Colour of the hub around it. */
  back: string;
}

const GEM = [
  "...kkkkkkkkk...",
  "..khhlssslddk..",
  ".khhlssssslddk.",
  "khhlssssssslddk",
  "klllllllllllllk",
  "khhhlsssssldddk",
  ".khhlssssslddk.",
  "..khhlssslddk..",
  "...khlsssldk...",
  "....khlsldk....",
  ".....klslk.....",
  "......kkk......",
  ".......k.......",
];

const mix = (hex: string, to: number, amount: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `#${[16, 8, 0]
    .map((shift) => (n >> shift) & 255)
    .map((c) => Math.round(c + (to - c) * amount))
    .map((c) => c.toString(16).padStart(2, "0"))
    .join("")}`;
};

/** The tier's gem on a dark hub. */
export const gemArt = (color: string): WheelArt => ({
  px: GEM,
  pal: {
    k: "#05070f",
    l: mix(color, 0, 0.6),
    h: mix(color, 255, 0.5),
    s: color,
    d: mix(color, 0, 0.35),
  },
  back: mix(color, 0, 0.45),
});

export const questionArt: WheelArt = {
  px: [
    "..######..",
    ".########.",
    "###....###",
    "##......##",
    ".......###",
    "......###.",
    ".....###..",
    "....###...",
    "....##....",
    "..........",
    "....##....",
    "....##....",
  ],
  pal: { "#": "#eef3ff" },
  back: "#1b2136",
};

export const targetArt: WheelArt = {
  px: [
    "....#####....",
    "..##ooooo##..",
    ".#ooo###ooo#.",
    ".#o##ooo##o#.",
    "#oo#o###o#oo#",
    "#o#o##o##o#o#",
    "#o#o#ooo#o#o#",
    "#o#o##o##o#o#",
    "#oo#o###o#oo#",
    ".#o##ooo##o#.",
    ".#ooo###ooo#.",
    "..##ooooo##..",
    "....#####....",
  ],
  pal: { "#": "#ff4f6d", o: "#f1f4ff" },
  back: "#34101d",
};

/** TIER_COLORS from the stage, without the three.js it would bring along. */
export const TIER_HEX: Record<Tier, string> = {
  bronze: "#d9803f",
  silver: "#a9b9d6",
  gold: "#ffbe2e",
  platinum: "#2fe0cd",
  diamond: "#4b86ff",
  legend: "#b257ff",
};
