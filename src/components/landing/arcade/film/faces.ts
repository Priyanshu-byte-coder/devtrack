/**
 * The pixel people of the landing page: a flat square with two eyes on a
 * 12 x 12 grid, and a mouth only when it has something to say. Each mood is a
 * list of [x, y, width, height] in grid pixels.
 */
export const FACE_GRID = 12;

type Rect = readonly [x: number, y: number, w: number, h: number];

const HAPPY: Rect[] = [
  [3, 4, 1, 1],
  [2, 5, 1, 1],
  [4, 5, 1, 1],
  [8, 4, 1, 1],
  [7, 5, 1, 1],
  [9, 5, 1, 1],
];
const HALF: Rect[] = [
  [3, 5, 2, 2],
  [7, 5, 2, 2],
];
const BIG: Rect[] = [
  [3, 3, 2, 4],
  [7, 3, 2, 4],
];
const SAD: Rect[] = [
  [4, 4, 1, 1],
  [3, 5, 2, 2],
  [7, 4, 1, 1],
  [7, 5, 2, 2],
];
const SQUINT: Rect[] = [
  [2, 4, 1, 1],
  [3, 5, 1, 1],
  [2, 6, 1, 1],
  [9, 4, 1, 1],
  [8, 5, 1, 1],
  [9, 6, 1, 1],
];
/** A small flat mouth. */
const MOUTH: Rect = [5, 8, 2, 1];

const moods = {
  open: [
    [3, 4, 2, 3],
    [7, 4, 2, 3],
  ],
  half: HALF,
  shut: [
    [3, 6, 2, 1],
    [7, 6, 2, 1],
  ],
  big: BIG,
  happy: HAPPY,
  proud: [...HAPPY, [4, 7, 1, 1], [7, 7, 1, 1], MOUTH],
  joy: [...HAPPY, [4, 7, 4, 1], MOUTH],
  sad: SAD,
  worry: [...SAD, MOUTH],
  squint: SQUINT,
  grit: [...SQUINT, [4, 8, 4, 1]],
  gasp: [...BIG, [5, 8, 2, 2]],
  smug: [...HALF, [5, 9, 2, 1], [7, 8, 1, 1]],
  firm: [[3, 4, 1, 3], [4, 5, 1, 2], [8, 4, 1, 3], [7, 5, 1, 2], MOUTH],
} satisfies Record<string, Rect[]>;

export type Mood = keyof typeof moods;
export const MOODS: Record<Mood, Rect[]> = moods;

/** Where the light catches the open eyes; only drawn on faces seen up close. */
export const GLINTS: Partial<Record<Mood, Array<[x: number, y: number]>>> = {
  open: [
    [4, 4],
    [8, 4],
  ],
  half: [
    [4, 5],
    [8, 5],
  ],
  smug: [
    [4, 5],
    [8, 5],
  ],
  big: [
    [4, 3],
    [8, 3],
  ],
  gasp: [
    [4, 3],
    [8, 3],
  ],
};

export const INK = "#0a0f22";
export const PAPER = "#f1f4ff";

/** One mood as SVG path data, for faces drawn by the server. */
export function moodPath(mood: Mood): string {
  return MOODS[mood]
    .map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}h-${w}z`)
    .join("");
}
