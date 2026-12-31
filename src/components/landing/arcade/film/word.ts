/**
 * DEVTRACK in the footer's letters: Jersey 10, read off its own pixel grid,
 * with the footer's colours. On the landing page every pixel is somebody.
 */
const LETTERS: Array<[color: string, art: string]> = [
  [
    "#ff7a2b",
    "######. ####### ##..### ##...## ##...## ##...## ##...## ##..### ####### ######.",
  ],
  [
    "#ffbe2e",
    "###### ###### ##.... ##.... #####. #####. ##.... ##.... ###### ######",
  ],
  [
    "#2fdc6c",
    "##...## ##...## ##...## ##...## ##...## ##...## ###.### .#####. ..###.. ...#...",
  ],
  [
    "#2fe0cd",
    "###### ###### ..##.. ..##.. ..##.. ..##.. ..##.. ..##.. ..##.. ..##..",
  ],
  [
    "#22d8ff",
    "######. ####### ##...## ##...## ##...## ######. ####### ##...## ##...## ##...##",
  ],
  [
    "#4b86ff",
    "...#... ..###.. .#####. ###.### ##...## ##...## ####### ####### ##...## ##...##",
  ],
  [
    "#b061ff",
    ".#####. ####### ###..## ##..... ##..... ##..... ##..... ###..## ####### .#####.",
  ],
  [
    "#ff4f6d",
    "##..## ##..## ##..## ##.##. ####.. #####. ##.### ##..## ##..## ##..##",
  ],
];

export interface WordPixel {
  x: number;
  y: number;
  color: string;
}

export const WORD_ROWS = 10;
export const WORD_PIXELS: WordPixel[] = [];

let next = 0;
for (const [color, art] of LETTERS) {
  const rows = art.split(" ");
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === "#") WORD_PIXELS.push({ x: next + x, y, color });
    })
  );
  next += rows[0].length + 2;
}

export const WORD_COLUMNS = next - 2;
