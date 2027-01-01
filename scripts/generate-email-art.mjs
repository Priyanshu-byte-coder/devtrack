#!/usr/bin/env node
/**
 * Draws the pictures in the weekly digest email, on the unsubscribe page and
 * in Discord messages, with the same blocks and light as the share cards.
 *
 *   node scripts/generate-email-art.mjs                every picture
 *   node scripts/generate-email-art.mjs week-header    only this one
 *   node scripts/generate-email-art.mjs --draft --out some/folder bit
 *
 * Writes public/email/<name>.png. Needs only sharp. About a minute per picture.
 *
 * Emails already sent point at the files in public/email, so give a new look a
 * new name and leave the old files where they are.
 */
import { statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  CHEER,
  CYAN,
  GLASS,
  GREEN,
  KEY,
  LOW,
  SKY,
  TIERS,
  bit,
  blocks,
  chain,
  draw,
  field,
  lit,
  move,
  rim,
  size,
  solid,
  turnY,
} from "./generate-share-art.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const LETTERS = {
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  G: [".####", "#....", "#....", "#..##", "#...#", "#...#", ".####"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  C: [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
};

/** A word in blocks, three deep, its front lit. Bottom left block at [x, y]. */
function word(text, x, y, hex) {
  const [face, side] = [lit(hex, 0.85), solid(hex, 0.75)];
  return [...text].flatMap((letter, n) =>
    LETTERS[letter].flatMap((row, r) =>
      [...row].flatMap((c, i) =>
        c === "#"
          ? [0, 1, 2].map((z) => [
              x + n * 6 + i,
              y + 6 - r,
              z,
              z === 2 ? face : side,
            ])
          : []
      )
    )
  );
}

const SCENES = {};

/** The top of the digest: HIGH SCORE as big as buildings, Bit on the last E. */
SCENES["week-header"] = () => {
  const wall = chain(move(0, 4, -4), turnY(-0.16));
  const block = 1.7;
  return {
    size: [1200, 800],
    world: [
      blocks(
        [...word("SCORE", -14, 0, TIERS.gold), ...word("HIGH", -14, 8, CYAN)],
        chain(wall, size(block))
      ),
      ...bit(
        chain(
          wall,
          move(12 * block, 6.5 * block, 1.2 * block),
          turnY(0.05),
          size(0.86)
        ),
        CHEER
      ),
      blocks(
        field({
          x: [-12, 12],
          z: [-7, 6],
          colours: [CYAN, TIERS.gold, GREEN],
          seed: 31,
          tall: 2,
          share: 0.26,
          // Low behind the letters, so nothing shows through them.
          keep: () => 1,
        }),
        chain(size(3), move(0, 0.5, 0))
      ),
    ],
    lamps: [KEY, LOW, rim("#7a5cff", 1.1)],
    sky: SKY,
    centre: [0, 0],
    floorFade: 30,
    fade: { left: 0.05, right: 0.05, top: 0.04, bottom: 0.12 },
    camera: { from: [-6, 15, 74], at: [0, 16.4, 0], fov: 29 },
  };
};

/** Bit up close, square, his face in the middle for a round avatar. */
SCENES.bit = () => ({
  size: [512, 512],
  exposure: 0.8,
  world: [
    ...bit(chain(move(0, 0, 0), turnY(-0.2)), {
      armL: [0, 0.15],
      armR: [-0.35, 1.95],
      head: [0, 0.06, 0.05],
      open: true,
    }),
    // A wall of squares behind him, a few lit.
    blocks(
      field({
        x: [-7, 7],
        z: [-9, 7],
        colours: [GREEN, CYAN, TIERS.legend],
        seed: 5,
        tall: 2,
        share: 0.34,
      }).map(([x, y, z, paint]) => [x, z, y, paint]),
      chain(move(0, 11, -13), size(3))
    ),
  ],
  lamps: [KEY, LOW, rim("#7a5cff", 1.2)],
  sky: SKY,
  centre: [0, 0],
  floorFade: 20,
  fade: { left: 0, right: 0, top: 0, bottom: 0 },
  camera: { from: [-3, 12.5, 40], at: [0, 10.6, 0], fov: 27 },
});

/** The unsubscribe page: a letter as big as a house, Bit waving beside it. */
SCENES.letter = () => {
  const [paper, back] = [solid("#e6ecff", 0.62), solid("#aab6dc", 0.4)];
  const [line, seal] = [lit(CYAN, 0.9), lit(GREEN, 1)];
  const cells = [];
  const [W, H] = [13, 17];
  for (let x = -W; x <= W; x++)
    for (let y = 0; y <= H; y++)
      for (let z = 0; z < 4; z++) {
        const rim = Math.abs(x) === W || y === 0 || y === H;
        // The flap comes down to a point in the middle.
        const flap = Math.round(H - 1 - (1 - Math.abs(x) / W) * 9);
        const fold = z === 3 && (y === flap || y === flap - 1);
        const stamp = z === 3 && Math.abs(x) + Math.abs(y - 7) < 3;
        cells.push([
          x,
          y,
          z,
          stamp
            ? seal
            : fold || (rim && z === 3)
              ? line
              : z === 3
                ? paper
                : back,
        ]);
      }
  return {
    size: [960, 660],
    world: [
      blocks(cells, chain(move(7, 6, -8), turnY(-0.34), size(1.3))),
      ...bit(chain(move(-15, 6, 9), turnY(0.2), size(0.95)), {
        armL: [0, 0.2],
        armR: [-0.3, 2.3],
        head: [0, 0.05, 0.06],
      }),
      blocks(
        field({
          x: [-11, 12],
          z: [-8, 7],
          colours: [CYAN, GREEN],
          seed: 14,
          tall: 2,
          share: 0.2,
          keep: (i, k) => (Math.hypot(i / 1.3, k) < 9 ? (k < -3 ? 3 : 2) : 0),
        }),
        chain(size(3), move(0, 0.5, 0))
      ),
    ],
    lamps: [KEY, LOW, rim(CYAN)],
    sky: SKY,
    centre: [0, 0],
    floorFade: 26,
    camera: { from: [-10, 14, 62], at: [0, 15.5, 0], fov: 33 },
  };
};

/** Small copies of the share cards' trophies: an email has no room for more. */
async function trophy(tier, out) {
  const file = join(out, `trophy-${tier}.png`);
  await sharp(join(root, "public/og/art", `${tier}.png`))
    .resize(600)
    .png({ palette: true, colours: 200, dither: 0.6, effort: 10 })
    .toFile(file);
  console.log(`${file}  ${Math.round(statSync(file).size / 1024)} KB`);
}

const args = process.argv.slice(2);
const outAt = args.indexOf("--out");
const out =
  outAt >= 0 ? resolve(args.splice(outAt, 2)[1]) : join(root, "public/email");
const draft = args.includes("--draft");
const names = args.filter((a) => !a.startsWith("--"));
const trophies = Object.keys(TIERS).map((tier) => `trophy-${tier}`);
for (const name of names.length
  ? names
  : [...Object.keys(SCENES), ...trophies]) {
  if (trophies.includes(name)) await trophy(name.slice(7), out);
  else if (SCENES[name]) await draw(name, SCENES[name](), { draft, out });
  else throw new Error(`No picture called ${name}`);
}
