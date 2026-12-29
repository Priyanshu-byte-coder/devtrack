import {
  box,
  chance,
  GREENS,
  INK,
  ORANGE,
  projector,
  windows,
  type Paint,
  type Point,
} from "./geometry";

/**
 * One building, best first. Short, because a page sends hundreds.
 * `share` is its number against the best one, 0 to 1; `tier` picks its green.
 */
export type Building = [login: string, share: number, tier: number];

/** The most buildings the city has room for. */
export const ROOM = 580;

/** Pixels across a lot, before the city is scaled to its canvas. */
const LOT = 58;
/** Lots to a side of a block, and how far a block and its street reach. */
const BLOCK = 4;
const REACH = 4.85;
const KERB = 0.55;
const SIDE = 28;

const along = (lot: number) => lot + Math.floor(lot / BLOCK) * (REACH - BLOCK);
/** How far a full city reaches. */
const PLAN_RADIUS = 17.4;
const MIDDLE = along(SIDE - 1) / 2 + 0.5;

interface Lot {
  i: number;
  j: number;
  /** From the middle, in lots. */
  far: number;
  /** Index into the buildings, or -1 for a park. */
  index: number;
}

export interface Plan {
  lots: Lot[];
  blocks: Array<[number, number]>;
  radius: number;
}

/** Where everyone lives: the best in the middle, parks around the edge. */
export function plan(count: number): Plan {
  const homes = Math.min(count, ROOM);
  // Every lot takes (REACH / BLOCK)² of ground, with its share of street.
  const ground = (REACH / BLOCK) ** 2 / Math.PI;
  const radius = Math.max(5.2, Math.sqrt((homes * 1.1 + 8) * ground));
  const lots: Array<Lot & { order: number }> = [];
  for (let i = 0; i < SIDE; i++) {
    for (let j = 0; j < SIDE; j++) {
      const far = Math.hypot(along(i) + 0.5 - MIDDLE, along(j) + 0.5 - MIDDLE);
      if (far > radius) continue;
      const order = far * (0.93 + 0.14 * chance(i, j));
      lots.push({ i, j, far, index: -1, order });
    }
  }
  lots.sort((a, b) => a.order - b.order);
  lots.forEach((lot, k) => {
    if (k < homes) lot.index = k;
  });
  // Back to front, so nearer buildings cover the ones behind.
  lots.sort((a, b) => a.i + a.j - b.i - b.j || a.i - b.i);
  const blocks = new Map<string, [number, number]>();
  for (const { i, j } of lots) {
    const at: [number, number] = [Math.floor(i / BLOCK), Math.floor(j / BLOCK)];
    blocks.set(at.join(), at);
  }
  return {
    lots,
    blocks: [...blocks.values()].sort((a, b) => a[0] + a[1] - b[0] - b[1]),
    radius,
  };
}

/** How sharply buildings rise, so the tenth is still a tower on any board. */
function steepness(buildings: Building[]) {
  const tenth = buildings[Math.min(9, buildings.length - 1)]?.[1] ?? 1;
  if (tenth >= 1 || tenth <= 0) return 1;
  return Math.min(3.1, Math.max(0.5, Math.log(0.77) / Math.log(tenth)));
}

export interface Roof {
  index: number;
  /** On the canvas, in CSS pixels. */
  at: Point;
}

/**
 * Draws the city and returns where each roof is. `grown` runs from 0 to 1 as
 * the city goes up; `you` is the index of the orange building, and `risen`
 * how far up that one is.
 */
export function drawCity(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  { lots, blocks, radius }: Plan,
  buildings: Building[],
  { grown, you, risen }: { grown: number; you: number; risen: number }
): Roof[] {
  const tallest = 130 + 270 * Math.min(1, (radius - 5.2) / (PLAN_RADIUS - 5.2));
  // The island's half height, then room above it for the towers and flags.
  const half = ((radius * Math.SQRT2 + 3) * LOT) / 4;
  const above = Math.max(half, tallest + 130);
  const wide = width > 1000;
  const small = PLAN_RADIUS / radius;
  const scale = wide
    ? // As wide as the design, or as tall as the sky allows. Small cities are
      // drawn bigger.
      Math.min(
        (width / 1440) * Math.min(1.9, small),
        (height - 30) / (above + half + 40)
      )
    : Math.max(0.5, Math.min(1.5, (height - 20) / (above + half + 40)));
  const left = width * (wide ? 0.7 : 0.5);
  const top = height - (half + 40) * scale;
  const at = projector(0, 0, LOT);
  const rise = steepness(buildings);
  const roofs: Roof[] = [];

  const fill = (points: Point[], color: string) => {
    g.beginPath();
    points.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fillStyle = color;
    g.fill();
  };
  const block = (sides: Point[][], paint: readonly string[]) => {
    fill(sides[2], paint[2]);
    fill(sides[1], paint[1]);
    fill(sides[0], paint[0]);
  };
  const disc = ([x, y]: Point, r: number, color: string) => {
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fillStyle = color;
    g.fill();
  };

  g.save();
  g.translate(left, top);
  g.scale(scale, scale);

  const corner = (n: number) => n * REACH - MIDDLE;
  const street = BLOCK + 2 * KERB;
  for (const [a, b] of blocks)
    block(
      box(at, corner(a) - KERB, corner(b) - KERB, street, street, -34, 34),
      ["#fff7d1", "#0b4d27", "#083a1d"]
    );
  // Again, over the walls of the blocks behind.
  for (const [a, b] of blocks)
    fill(
      box(at, corner(a) - KERB, corner(b) - KERB, street, street, 0, 0)[0],
      "#fff7d1"
    );
  for (const [a, b] of blocks)
    block(box(at, corner(a) - 0.06, corner(b) - 0.06, 4.12, 4.12, 0, 3), [
      "#c9edb4",
      "#8cc47a",
      "#74ae64",
    ]);
  blocks.forEach(([a, b], k) => {
    if (chance(a, b + 9) > 0.75) return;
    const x = corner(a) + chance(a + 3, b) * 3.4;
    block(
      box(at, x, corner(b) + 4.32, 0.5, 0.2, 0, 7),
      k % 3 ? ["#ffffff", "#d8d8c6", "#bdbda8"] : ORANGE
    );
  });

  const mine = lots.find((lot) => lot.index === you && you >= 0);
  for (const lot of lots) {
    const x = along(lot.i) - MIDDLE;
    const y = along(lot.j) - MIDDLE;
    const q = chance(lot.i, lot.j);
    const r = chance(lot.j + 5, lot.i);

    const building = buildings[lot.index];
    if (!building) {
      for (let k = 0; k < (q < 0.35 ? 1 : 2); k++) {
        const [tx, ty] = at(
          x + 0.3 + 0.4 * chance(lot.i + k, lot.j),
          y + 0.3 + 0.4 * k,
          3
        );
        g.fillStyle = "#7a5a2b";
        g.fillRect(tx - 1.5, ty - 7, 3, 8);
        disc([tx, ty - 14], 8.5, k % 2 ? "#2fa24e" : "#17853b");
        disc([tx + 2, ty - 16.5], 5, k % 2 ? "#6edb7c" : "#41c765");
      }
      continue;
    }

    const [, share, tier] = building;
    const me = lot === mine;
    // Buildings right in front of yours are drawn shorter, so you can see it.
    const inFront = mine ? lot.i + lot.j - mine.i - mine.j : 0;
    const hides =
      mine &&
      inFront > 0 &&
      inFront < 7 &&
      Math.abs(lot.i - lot.j - mine.i + mine.j) < 2.5;
    // The middle goes up first.
    const up = me
      ? Math.min(risen, grown)
      : Math.max(0, Math.min(1, grown * 1.9 - (lot.far / radius) * 0.9));
    const full =
      (12 + tallest * Math.pow(Math.max(0, share), rise)) *
        (lot.index < 3 ? 1 : 0.93 + 0.07 * q) +
      (me ? 26 : 0);
    const h = full * (hides ? 1 - 0.55 * risen : 1) * (1 - Math.pow(1 - up, 3));
    if (h < 1) continue;

    const paint: Paint = me ? ORANGE : GREENS[tier];
    const inset = 0.09 + 0.09 * r;
    const w = 1 - 2 * inset;
    const stepped = tier >= 3 && q > 0.35;
    const floors: Array<[number, number, number, number, number]> = stepped
      ? [
          [x + inset, y + inset, w, 3, h * 0.72],
          [
            x + inset + w * 0.16,
            y + inset + w * 0.16,
            w * 0.68,
            3 + h * 0.72,
            h * 0.28,
          ],
        ]
      : [[x + inset, y + inset, w, 3, h]];
    for (const [fx, fy, fw, z, fh] of floors) {
      block(box(at, fx, fy, fw, fw, z, fh), paint);
      const lit = windows(
        at,
        fx,
        fy,
        fw,
        z,
        z + fh,
        fw > 0.7 ? 4 : 3,
        11,
        lot.index * 3
      );
      for (const pane of lit.left) fill(pane, paint[3]);
      for (const pane of lit.right) fill(pane, paint[4]);
    }

    const [fx, fy, fw] = floors[floors.length - 1];
    const roof = at(fx + fw / 2, fy + fw / 2, 3 + h);
    if (up === 1 && !me) {
      if (tier >= 3 && r > 0.5) {
        const mast = 16 + 26 * q;
        g.fillStyle = INK;
        g.fillRect(roof[0] - 1, roof[1] - mast, 2, mast);
        disc([roof[0], roof[1] - mast], 3, "#f4511e");
      } else if (tier >= 1 && q < 0.5) {
        const s = fw * 0.35;
        block(
          box(at, fx + fw * 0.2, fy + fw * 0.25, s, s, 3 + h, 6 + 5 * r),
          paint
        );
      } else if (q > 0.7) {
        block(
          box(
            at,
            fx + fw * 0.15,
            fy + fw * 0.15,
            fw * 0.7,
            fw * 0.3,
            3 + h,
            2.5
          ),
          ["#1e5fbf", "#174a96", "#123b78"]
        );
      }
    }
    roofs.push({
      index: lot.index,
      at: [left + roof[0] * scale, top + roof[1] * scale],
    });
  }
  g.restore();
  return roofs;
}

/** A flag on a roof. `side` is which way it flies. */
export function drawFlag(
  g: CanvasRenderingContext2D,
  width: number,
  [x, y]: Point,
  text: string,
  {
    mast,
    side = 1,
    color = INK,
    ink = "#ffe14d",
  }: { mast: number; side?: 1 | -1; color?: string; ink?: string }
) {
  const small = width < 700;
  const h = small ? 26 : 36;
  g.font = `600 ${small ? 12 : 16}px ${getComputedStyle(g.canvas).fontFamily}`;
  const w = g.measureText(text).width + (small ? 16 : 26);
  const top = Math.max(h, y - mast * (small ? 0.75 : 1));
  const from = side < 0 ? x + 1.5 - w : x - 1.5;
  const start = Math.max(4, Math.min(width - w - 4, from));
  g.fillStyle = color;
  g.fillRect(x - 1.5, top, 3, y - top);
  g.fillRect(start, top - h, w, h);
  g.fillStyle = ink;
  g.textBaseline = "middle";
  g.fillText(text, start + (small ? 8 : 13), top - h / 2 + 1);
}
