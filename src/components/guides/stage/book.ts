import * as THREE from "three";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { createBlocks, FLOOR } from "@/components/landing/arcade/stage/world";
import { TOKENS } from "@/components/landing/arcade/stage/pixels";
import { guideLook } from "../looks";

/** Blocks across and down one page. */
const W = 30;
const D = 36;
/** Rows between two lines of text, and where the first one is. */
const LINE = 4;
const FIRST = 17;
/** Seconds: reading one line, and turning the page. */
const READ = 1.9;
const TURN = 1.5;
/** Symbols in the air at once. */
const FLYING = 6;

const PAPER = "#2b2352";
const INK = "#ffc861";
const COVER = "#ff3d6e";

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
const easeInOut = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** Height of an open page, `x` blocks from the spine. */
const arch = (x: number) =>
  4.6 * Math.sin(Math.PI * Math.min(1, (x + 1) / (W + 4)) ** 0.62) + 0.4;

/** The same for the middle of every block: they're all placed every frame. */
const ARCH = Array.from({ length: W }, (_, x) => arch(x));

/**
 * Where block `i` of a flat page is in its mesh: last one first, so the rows
 * nearest the camera are drawn before the ones they cover, and a hidden pixel
 * is never lit. The pages fill much of the screen, so that's most of the cost.
 */
const flatSlot = (i: number) => W * D - 1 - i;

const DIGITS = [
  ["###", "#.#", "#.#", "#.#", "###"],
  [".#.", "##.", ".#.", ".#.", "###"],
  ["###", "..#", "###", "#..", "###"],
  ["###", "..#", ".##", "..#", "###"],
  ["#.#", "#.#", "###", "..#", "..#"],
  ["###", "#..", "###", "..#", "###"],
  ["###", "#..", "###", "#.#", "###"],
  ["###", "..#", "..#", ".#.", ".#."],
  ["###", "#.#", "###", "#.#", "###"],
  ["###", "#.#", "###", "..#", "###"],
];

interface Page {
  /** Row by row from the top left; the glow is above 0 where it's printed. */
  colors: THREE.Color[];
  glow: number[];
}

/** Left page: the guide's picture, large. */
function drawPicture(slug: string): Page {
  const { icon, color } = guideLook(slug);
  const { px, pal } = icon;
  const scale = 2;
  const left = Math.floor((W - px[0].length * scale) / 2);
  const top = Math.floor((D - px.length * scale) / 2);
  return drawPage((x, z) => {
    const key =
      px[Math.floor((z - top) / scale)]?.[Math.floor((x - left) / scale)];
    if (key && key !== ".") return pal[key];
    const edge = Math.min(x, z, W - 1 - x, D - 1 - z);
    return edge === 2 ? color : undefined;
  });
}

/** Right page: the chapter's number and its lines of text. */
function drawText(slug: string, chapter: number, random: () => number): Page {
  const { color } = guideLook(slug);
  const digits = String(chapter).padStart(2, "0").split("").map(Number);
  const lines = Array.from({ length: 5 }, (_, i) =>
    i === 4 ? 12 : 21 + Math.floor(random() * 4)
  );
  const gaps = lines.map(() => 5 + Math.floor(random() * 5));
  return drawPage((x, z) => {
    const digit = digits[Math.floor((x - 3) / 8)];
    const row = Math.floor((z - 3) / 2);
    const col = Math.floor(((x - 3) % 8) / 2);
    if (x >= 3 && digit !== undefined && DIGITS[digit][row]?.[col] === "#")
      return color;
    const line = (z - FIRST) / LINE;
    const inLine = Number.isInteger(line) && lines[line] > x - 3 && x >= 3;
    return inLine && (x - 2) % gaps[line] ? INK : undefined;
  });
}

function drawPage(print: (x: number, z: number) => string | undefined): Page {
  const page: Page = { colors: [], glow: [] };
  const color = new THREE.Color();
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      const ink = print(x, z);
      const shade = 0.86 + (((x * 7 + z * 13) % 5) / 5) * 0.28;
      color.set(ink ?? PAPER);
      const light = 0.21 * color.r + 0.72 * color.g + 0.07 * color.b;
      // White would glare; it's bright enough by itself.
      page.glow.push(ink ? 0.42 * (1 - light) + 0.02 : 0);
      page.colors.push(color.clone().multiplyScalar(ink ? 0.8 : shade));
    }
  return page;
}

/**
 * The guides' object: an open strategy guide the size of a building, with a
 * spread for every guide. Bit runs along the lines as he reads them; at the
 * end of the page he jumps, the page turns under him and the next chapter
 * starts. GitHub's symbols keep flying out of the spine. A click turns the
 * page at once.
 */
export const createBook: CreateProp<string[]> = (
  { random, reduced, onClick },
  slugs
) => {
  const object = new THREE.Group();
  const spreads = slugs.map((slug, i) => ({
    picture: drawPicture(slug),
    text: drawText(slug, i + 1, random),
  }));

  // The two flat pages, and the sheet that turns between them. LessDepth and
  // the right one first: that way drawing the blocks in reverse (flatSlot)
  // changes nothing, not even where two of them touch.
  const right = createBlocks(W * D);
  const left = createBlocks(W * D);
  right.mesh.material.depthFunc = THREE.LessDepth;
  left.mesh.material.depthFunc = THREE.LessDepth;
  const sheet = createBlocks(W * D);
  const pages = [left, right, sheet];
  pages.forEach(({ mesh }) => {
    mesh.castShadow = false;
    // Matt: glossy pages would mirror the light at the camera.
    mesh.material.roughness = 0.85;
    object.add(mesh);
  });
  const paint = (target: typeof left, page: Page) => {
    page.colors.forEach((c, i) =>
      target.mesh.setColorAt(target === sheet ? i : flatSlot(i), c)
    );
    if (target.mesh.instanceColor) target.mesh.instanceColor.needsUpdate = true;
  };

  // The other pages, seen as layers along the edges, and the cover.
  const box = (
    size: [number, number, number],
    at: [number, number, number],
    material: THREE.Material
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.set(...at);
    object.add(mesh);
  };
  const cover = new THREE.MeshStandardMaterial({
    color: COVER,
    roughness: 0.4,
    emissive: COVER,
    emissiveIntensity: 0.12,
  });
  const layers = [
    new THREE.MeshStandardMaterial({
      color: "#c99a4a",
      emissive: "#ffb03d",
      emissiveIntensity: 0.22,
    }),
    new THREE.MeshStandardMaterial({ color: "#2b2352" }),
  ];
  for (const side of [-1, 1]) {
    box([W + 3, 1.4, D + 4], [side * (W / 2 + 1.2), -5.4, 0], cover);
    for (let i = 0; i < 6; i++)
      box(
        [W + 1.4 - i * 0.2, 0.62, D + 1.6 - i * 0.2],
        [side * (W / 2 + 0.9 - i * 0.1), -4.4 + i * 0.7, 0],
        layers[i % 2]
      );
  }
  box([4, 1.4, D + 4], [0, -5.6, 0], cover);

  // Symbols, as small blocks that rise out of the spine.
  const symbols = TOKENS.map(({ px, pal }) =>
    px.flatMap((row, y) =>
      [...row].flatMap((key, x) =>
        key === "."
          ? []
          : [
              {
                x: x - row.length / 2,
                y: px.length / 2 - y,
                color: new THREE.Color(pal[key]),
              },
            ]
      )
    )
  );
  const flights = Array.from({ length: FLYING }, (_, i) => ({
    cells: symbols[i % symbols.length],
    group: new THREE.Group(),
    phase: i / FLYING,
    lean: (random() - 0.5) * 2,
  }));
  flights.forEach(({ cells, group }) => {
    const { mesh, glow } = createBlocks(cells.length);
    cells.forEach((cell, i) => {
      mesh.setMatrixAt(
        i,
        new THREE.Matrix4().makeTranslation(cell.x, cell.y, 0)
      );
      mesh.setColorAt(i, cell.color);
      glow.setX(i, cell.color.g > 0.8 ? 0 : 0.2);
    });
    mesh.castShadow = false;
    mesh.material.roughness = 0.85;
    group.add(mesh);
    object.add(group);
  });

  const bit = createBit(random);
  object.add(bit.root);

  let spread = 0;
  /** Seconds into this spread: reading its lines, then turning the page. */
  let clock = 0;
  let turning = false;
  let wide = true;
  const lineCount = 5;
  const show = () => {
    paint(left, spreads[spread].picture);
    paint(right, spreads[spread].text);
  };
  show();
  const next = () => (spread + 1) % spreads.length;
  const startTurn = () => {
    if (turning || spreads.length < 2) return;
    turning = true;
    clock = 0;
    paint(sheet, spreads[spread].text);
    paint(right, spreads[next()].text);
  };
  onClick(() => {
    startTurn();
    if (reduced) {
      spread = next();
      turning = false;
      show();
    }
  });

  const matrix = new THREE.Matrix4();
  const lean = new THREE.Matrix4();
  const target = new THREE.Vector3();
  let backShown = false;

  const setFlat = (
    { mesh, glow }: typeof left,
    page: Page,
    side: -1 | 1,
    age: number,
    pointer: { x: number; y: number },
    reading: number,
    reach: number
  ) => {
    for (let z = 0; z < D; z++)
      for (let x = 0; x < W; x++) {
        const i = z * W + x;
        // Counted from the spine, whichever side the page is on.
        const out = side > 0 ? x : W - 1 - x;
        const rise = easeOut(clamp01((age - 0.2 - (out + z * 0.5) / 90) / 0.8));
        const px = side * (out + 0.5);
        const pz = z - D / 2 + 0.5;
        const close = Math.exp(
          -((px - pointer.x) ** 2 + (pz - pointer.y) ** 2) / 14
        );
        const printed = page.glow[i] > 0;
        const row = z - FIRST;
        const read =
          side > 0 && row >= 0 && row % LINE === 0
            ? row / LINE < reading || (row / LINE === reading && x < reach)
            : false;
        matrix.makeTranslation(
          px,
          ARCH[out] + (printed ? 0.35 : 0) + close * 0.9 - (1 - rise) * 14,
          pz
        );
        const slot = flatSlot(i);
        mesh.setMatrixAt(slot, matrix);
        glow.setX(
          slot,
          page.glow[i] + close * 0.3 + (read && printed ? 0.7 : 0)
        );
      }
    mesh.instanceMatrix.needsUpdate = true;
    glow.needsUpdate = true;
  };

  return {
    object,
    haze: ["#3a1450", "#3a1450"],
    layout(area) {
      wide = area.wide;
      const scale = wide ? 0.255 : Math.min(0.2, (area.halfW * 2.75) / 62);
      object.scale.setScalar(scale);
      object.position.set(
        wide ? area.halfW * 0.56 : 0,
        FLOOR + 6.2 * scale,
        wide ? -0.6 : -0.4
      );
    },
    aim(camera, { pointer }) {
      camera.position.set(pointer.x * 0.5, 15.5 + pointer.y * 0.4, 20);
      camera.lookAt(target.set(0, FLOOR + (wide ? 2.2 : 2.6), 0));
    },
    update({ t, dt, age, pointer }) {
      object.rotation.y =
        (wide ? -0.36 : -0.2) + Math.sin(t * 0.2) * 0.05 + pointer.x * 0.08;
      if (!reduced && age > 2.2) clock += dt;
      if (!turning && clock > lineCount * READ) startTurn();
      if (turning && clock > TURN) {
        spread = next();
        turning = false;
        clock = 0;
        show();
      }

      const turned = turning ? easeInOut(clamp01(clock / TURN)) : 0;
      const line = turning
        ? -1
        : reduced
          ? 2
          : Math.min(lineCount - 1, Math.floor(clock / READ));
      const along = reduced ? 0.5 : clamp01((clock / READ - line) / 0.84);
      const reach = 3 + along * (line === lineCount - 1 ? 13 : 23);

      const spot = { x: pointer.x * 34 - 6, y: -pointer.y * 26 };
      const shown = turning ? spreads[next()] : spreads[spread];
      setFlat(left, spreads[spread].picture, -1, age, spot, -1, 0);
      setFlat(right, shown.text, 1, age, spot, line, reach);

      // The turning sheet bends as it goes over.
      sheet.mesh.visible = turning;
      if (turning) {
        const back = turned > 0.5;
        if (back !== backShown) {
          paint(sheet, back ? spreads[next()].picture : spreads[spread].text);
          backShown = back;
        }
        const page = back ? spreads[next()].picture : spreads[spread].text;
        const angle = turned * Math.PI;
        const bend = Math.sin(angle) * 0.7;
        for (let z = 0; z < D; z++)
          for (let x = 0; x < W; x++) {
            // Its back is printed the other way round.
            const i = z * W + (back ? W - 1 - x : x);
            const a = angle - bend * (x / W);
            const r = x + 0.5;
            const flat = 1 - Math.sin(angle);
            lean.makeRotationZ(a);
            matrix.makeTranslation(
              Math.cos(a) * r,
              Math.sin(a) * r + ARCH[x] * flat + 1.2,
              z - D / 2 + 0.5
            );
            sheet.mesh.setMatrixAt(i, matrix.multiply(lean));
            sheet.glow.setX(i, page.glow[i]);
          }
        sheet.mesh.instanceMatrix.needsUpdate = true;
        sheet.glow.needsUpdate = true;
      }

      // Bit: along each line, a hop down to the next, a leap over the sheet.
      const landed = easeOut(clamp01((age - 1.4) / 0.6));
      const back = clamp01((clock / READ - line - 0.84) / 0.16);
      const lastLine = line === lineCount - 1;
      const leap = turning ? Math.sin(turned * Math.PI) : 0;
      let x = 2 + reach;
      let z = FIRST + Math.max(0, line) * LINE;
      if (turning) {
        x = 18 - turned * 16;
        z = FIRST + (1 - turned) * (lineCount - 1) * LINE;
      } else if (back > 0 && !lastLine) {
        x = 2 + reach - back * 23;
        z += back * LINE;
      }
      const hop = !turning && !lastLine ? Math.sin(back * Math.PI) * 4 : 0;
      const running = !reduced && !turning && back === 0 && age > 2.2;
      const pace = t * 13;
      const stride = running ? Math.sin(pace) * 0.85 : 0;
      const size = (wide ? 11 : 13) / BIT_HEIGHT;
      bit.root.scale.setScalar(size * Math.min(1, landed * 3) || 0.001);
      bit.root.position.set(
        x,
        arch(x) +
          0.9 +
          hop +
          leap * 34 +
          (running ? Math.abs(Math.cos(pace)) * 0.5 : 0) +
          (1 - landed) * 40,
        z - D / 2
      );
      const yaw = running ? 1.15 : -object.rotation.y;
      bit.root.rotation.y +=
        (yaw - bit.root.rotation.y) * (reduced ? 1 : 1 - Math.exp(-12 * dt));
      bit.head.rotation.x = running ? 0.3 : 0; // eyes on the text
      bit.legL.rotation.x = stride - leap * 0.8;
      bit.legR.rotation.x = -stride + leap * 0.6;
      const raised = Math.max(leap, hop / 4) * 2.6;
      bit.armL.rotation.set(-stride, 0, -0.12 - raised);
      bit.armR.rotation.set(stride, 0, 0.12 + raised);
      const shut = t > 0 && t % 3.7 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));

      flights.forEach((flight, i) => {
        const life = (t * 0.075 + flight.phase) % 1;
        const grow = Math.min(1, life * 5) * clamp01((1 - life) * 4);
        const open = clamp01((age - 1.6) / 0.8);
        flight.group.scale.setScalar(0.62 * grow * open || 0.001);
        flight.group.position.set(
          -4 - life * (15 + flight.lean * 9) + Math.sin(life * 7 + i) * 2,
          3 + life * 27,
          -4 - life * 12 + flight.lean * 5
        );
        flight.group.rotation.set(-0.35, Math.sin(t * 0.7 + i * 2) * 0.7, 0);
      });
    },
  };
};
