/**
 * The shapes the city is made of. Ground positions are in lots; heights and
 * the result are in pixels, looking down from the south-east. Canvas and SVG
 * both draw these.
 */
export type Point = [x: number, y: number];
export type Project = (x: number, y: number, z?: number) => Point;
/** Roof, right wall, left wall, lit windows left and right. */
export type Paint = [
  roof: string,
  right: string,
  left: string,
  windowsLeft: string,
  windowsRight: string,
];

/** The tiers, lowest first: pale houses to dark towers with yellow lights. */
export const GREENS: Paint[] = [
  ["#d9f7c9", "#b4e3a2", "#93cc84", "#ffffff", "#e9f9dc"],
  ["#a6eca0", "#7cd37d", "#5bb865", "#f1ffe4", "#e9f9dc"],
  ["#6edb7c", "#46bf60", "#2fa24e", "#e8ffd9", "#e9f9dc"],
  ["#41c765", "#23a34b", "#17853b", "#fff3a6", "#f0c93a"],
  ["#22a350", "#0f7f3a", "#0a6530", "#ffe766", "#f0c93a"],
  ["#0f7a3d", "#085c2d", "#064624", "#ffe14d", "#f0c93a"],
];
export const ORANGE: Paint = [
  "#ff8a5c",
  "#f4511e",
  "#c93a0e",
  "#fff1c9",
  "#ffd9b8",
];
export const INK = "#12291b";

/** The same "random" number for the same two inputs, 0 to 1. */
export const chance = (a: number, b: number) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export const projector =
  (cx: number, cy: number, lot: number): Project =>
  (x, y, z = 0) => [cx + ((x - y) * lot) / 2, cy + ((x + y) * lot) / 4 - z];

/** The three sides of a box that can be seen: roof, right wall, left wall. */
export function box(
  at: Project,
  x: number,
  y: number,
  width: number,
  depth: number,
  z: number,
  height: number
): [Point[], Point[], Point[]] {
  const top = z + height;
  const X = x + width;
  const Y = y + depth;
  return [
    [at(x, y, top), at(X, y, top), at(X, Y, top), at(x, Y, top)],
    [at(X, y, z), at(X, Y, z), at(X, Y, top), at(X, y, top)],
    [at(x, Y, z), at(X, Y, z), at(X, Y, top), at(x, Y, top)],
  ];
}

/** Lit windows on the two walls that can be seen. */
export function windows(
  at: Project,
  x: number,
  y: number,
  width: number,
  z: number,
  top: number,
  across: number,
  step: number,
  seed: number
): { left: Point[][]; right: Point[][] } {
  const left: Point[][] = [];
  const right: Point[][] = [];
  const h = step / 2;
  let floor = 0;
  for (let low = z + step * 0.6; low + step < top; low += step, floor++) {
    for (let k = 0; k < across; k++) {
      const a = ((k + 0.24) / across) * width;
      const b = ((k + 0.76) / across) * width;
      const wall = (at1: (d: number, up: number) => Point) => [
        at1(a, low),
        at1(b, low),
        at1(b, low + h),
        at1(a, low + h),
      ];
      if (chance(seed + k, floor) < 0.7)
        left.push(wall((d, up) => at(x + d, y + width, up)));
      if (chance(seed + k + 9, floor) < 0.58)
        right.push(wall((d, up) => at(x + width, y + d, up)));
    }
  }
  return { left, right };
}
