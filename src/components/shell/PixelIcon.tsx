import { frameToPaths } from "@/components/buddy/sprites";

const ICONS = {
  check: [
    ".........",
    ".......XX",
    "......XXX",
    ".....XXX.",
    "XX..XXX..",
    "XXXXXX...",
    ".XXXX....",
    "..XX.....",
    ".........",
  ],
  cross: [
    "XX.....XX",
    "XXX...XXX",
    ".XXX.XXX.",
    "..XXXXX..",
    "...XXX...",
    "..XXXXX..",
    ".XXX.XXX.",
    "XXX...XXX",
    "XX.....XX",
  ],
  alert: [
    "...XXX...",
    "...XXX...",
    "...XXX...",
    "...XXX...",
    "...XXX...",
    "...XXX...",
    ".........",
    "...XXX...",
    "...XXX...",
  ],
  info: [
    "...XXX...",
    "...XXX...",
    ".........",
    "..XXXX...",
    "...XXX...",
    "...XXX...",
    "...XXX...",
    "...XXX...",
    "..XXXXX..",
  ],
  up: [
    "....X....",
    "...XXX...",
    "..XXXXX..",
    ".XXXXXXX.",
    "XXXXXXXXX",
    "...XXX...",
    "...XXX...",
    "...XXX...",
    "...XXX...",
  ],
  sun: [
    "....X....",
    ".X.....X.",
    "...XXX...",
    "..XXXXX..",
    "X.XXXXX.X",
    "..XXXXX..",
    "...XXX...",
    ".X.....X.",
    "....X....",
  ],
  moon: [
    "...XXX...",
    "..XXX....",
    ".XXX.....",
    ".XXX.....",
    ".XXX.....",
    ".XXXX...X",
    "..XXXXXX.",
    "...XXXXX.",
    ".....X...",
  ],
} as const;

const PATHS = Object.fromEntries(
  Object.entries(ICONS).map(([name, rows]) => [
    name,
    frameToPaths(rows, { X: "currentColor" })[0].d,
  ])
) as Record<keyof typeof ICONS, string>;

/** A block-built icon in the text's colour. */
export default function PixelIcon({
  name,
  size = 27,
}: {
  name: keyof typeof ICONS;
  /** Multiples of 9 keep every block the same size. */
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 9 9"
      shapeRendering="crispEdges"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
