import { TIER_COLORS } from "@/components/landing/arcade/stage/formations";
import type { Tier } from "@/lib/gamification/scoring";

/**
 * What the cabinet on the dashboard shows. The widgets that load these
 * numbers put them here, and the 3D screen redraws itself.
 */
export interface ScreenData {
  streak: number | null;
  score: number | null;
  tier: Tier | null;
  /** The streak is on its way. */
  loading: boolean;
}

const data: ScreenData = {
  streak: null,
  score: null,
  tier: null,
  loading: false,
};

export function showOnScreen(next: Partial<ScreenData>) {
  Object.assign(data, next);
}

/** The numbers so far, for the other 3D objects. */
export function onScreen(): Readonly<ScreenData> {
  return data;
}

export const SCREEN_W = 352;
export const SCREEN_H = 288;

/** Flame, 9 by 11, drawn next to the streak. */
const FLAME = [
  "....#....",
  "....##...",
  "...###...",
  "..####.#.",
  ".#####.##",
  ".########",
  "###oo####",
  "##oooo###",
  "##owwo##.",
  ".#owwo##.",
  "..#ww##..",
];
const FLAME_COLORS: Record<string, string> = {
  "#": "#ff7a2b",
  o: "#ffbe2e",
  w: "#fff3c9",
};

/** One frame of the game on the screen. `beat` counts frames. */
export function drawScreen(
  ctx: CanvasRenderingContext2D,
  font: string,
  beat: number
) {
  const color = data.tier ? TIER_COLORS[data.tier] : "#22d8ff";
  ctx.fillStyle = "#0a1440";
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

  // The ground rolls by: bars of blocks, like a week of commits.
  for (let i = -1; i < 12; i++) {
    const column = i + Math.floor(beat / 8);
    const height = 1 + (Math.abs(Math.sin(column * 12.9898) * 43758) % 1) * 3.4;
    const x = i * 32 - (beat % 8) * 4;
    ctx.fillStyle = color;
    for (let h = 0; h < Math.floor(height); h++)
      ctx.fillRect(x, SCREEN_H - 16 - h * 16, 28, 13);
  }

  ctx.textBaseline = "alphabetic";
  const write = (text: string, x: number, y: number, size: number) => {
    ctx.font = `400 ${size}px ${font}`;
    ctx.fillText(text, x, y);
  };

  if (data.streak === null) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    if (data.loading) {
      write("LOADING", SCREEN_W / 2, 130, 80);
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i === Math.floor(beat / 4) % 3 ? "#ffbe2e" : "#24336f";
        ctx.fillRect(SCREEN_W / 2 - 56 + i * 40, 154, 32, 26);
      }
    } else if (beat % 16 < 11) write("PRESS START", SCREEN_W / 2, 130, 66);
    return;
  }

  const size = 13;
  const lift = beat % 8 < 4 ? 0 : 5;
  FLAME.forEach((row, y) =>
    [...row].forEach((cell, x) => {
      if (cell === ".") return;
      ctx.fillStyle = FLAME_COLORS[cell];
      ctx.fillRect(18 + x * size, 30 + y * size - lift, size, size);
    })
  );
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  const digits = String(data.streak);
  write(digits, 242, 150, digits.length > 3 ? 100 : 170);

  if (data.score !== null && data.tier) {
    ctx.fillStyle = color;
    write(`${data.score} ${data.tier.toUpperCase()}`, SCREEN_W / 2, 208, 54);
  }
}
