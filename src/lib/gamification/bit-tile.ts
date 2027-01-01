import {
  FRAMES,
  frameToPaths,
  type PixelPath,
} from "@/components/buddy/sprites";

const idle = FRAMES.idle;

/**
 * Bit's head and shoulders on his yellow tile, like the site's icon, as one
 * path per colour on a 16x16 grid.
 */
export const BIT_TILE: PixelPath[] = [
  { color: "#facc15", d: "M1 0h14v1h1v14h-1v1H1v-1H0V1h1z" },
  ...frameToPaths([
    "",
    "",
    // The jacket runs on to the edge of the tile where his legs would be.
    ...[...idle.slice(0, 12), idle[9], idle[9]].map((row) => `..${row}`),
  ]),
];
