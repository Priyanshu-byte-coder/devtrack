import * as THREE from "three";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { createBlocks, FLOOR } from "@/components/landing/arcade/stage/world";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { clamp01, easeOut, follow } from "@/components/dashboard/stage/ease";
import { createGlass, createGround } from "@/components/dashboard/stage/glass";
import { createSigns } from "@/components/dashboard/stage/signs";
import { pullScene } from "./pullScene";

const PURPLE = "#b061ff";
const CYAN = "#22d8ff";
const GOLD = "#ffbe2e";
const STEEL = "#7d89b8";
const DARK = "#262b45";

/** Wagons shown at most, on the main line and on the line above it. */
const MERGED_MAX = 7;
const OPEN_MAX = 5;
/** From one wagon to the next. */
const WAGON = 10;
const FIRST = -20;
/** The upper line: height of its deck, and how far behind the main one. */
const DECK = 8;
const UPPER = 12;
const SLEEPERS = 44;
const SMOKE = 34;

type Cell = [x: number, y: number, z: number, color: string, glow?: number];

function engineCells() {
  const cells: Cell[] = [];
  const box = (
    [x0, x1]: [number, number],
    [y0, y1]: [number, number],
    [z0, z1]: [number, number],
    color: (x: number, y: number, z: number) => [string, number?]
  ) => {
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (let z = z0; z <= z1; z++)
          if (
            x === x0 ||
            x === x1 ||
            y === y0 ||
            y === y1 ||
            z === z0 ||
            z === z1
          )
            cells.push([x, y, z, ...color(x, y, z)]);
  };
  box([-14, 1], [1, 2], [-2, 2], () => [DARK]);
  // The boiler, round, with two lit bands.
  for (let x = -8; x <= 1; x++)
    for (let y = 3; y <= 8; y++)
      for (let z = -3; z <= 3; z++) {
        const out = Math.hypot(y - 5.5, z);
        if (out > 3.1 || (out < 2 && x < 1)) continue;
        const band = x === -2 || x === -6;
        const face = x === 1;
        cells.push([
          x,
          y,
          z,
          band ? GOLD : face ? STEEL : PURPLE,
          band ? 0.5 : 0.08,
        ]);
      }
  // The lamp.
  for (let y = 5; y <= 6; y++)
    for (let z = -1; z <= 1; z++) cells.push([2, y, z, "#fff2c9", 2.4]);
  box([-14, -9], [3, 9], [-3, 3], (x, y, z) =>
    y >= 6 && y <= 8 && ((Math.abs(z) === 3 && x > -14 && x < -9) || x === -9)
      ? [CYAN, 0.9]
      : [PURPLE, 0.08]
  );
  box([-15, -8], [10, 10], [-4, 4], () => [GOLD, 0.25]);
  // The chimney, wider at its top.
  for (let y = 9; y <= 12; y++) {
    const wide = y > 10 ? 1.6 : 1;
    for (let x = -1; x <= 1; x++)
      for (let z = -1; z <= 1; z++)
        cells.push([-2 + x * wide, y, z * wide, y > 10 ? GOLD : DARK, 0.1]);
  }
  // The plough.
  for (let step = 0; step < 3; step++)
    for (let z = -3 + step; z <= 3 - step; z++)
      cells.push([2 + step, 1, z, "#ff4f6d", 0.3]);
  for (let z = -3; z <= 3; z++) cells.push([2, 2, z, "#ff4f6d", 0.3]);
  return cells;
}

function wagonCells() {
  const cells: Array<[number, number, number]> = [];
  for (let x = -4; x <= 4; x++)
    for (let y = 2; y <= 7; y++)
      for (let z = -2; z <= 2; z++)
        if (Math.abs(x) === 4 || y === 2 || y === 7 || Math.abs(z) === 2)
          cells.push([x, y, z]);
  return cells;
}

/**
 * The merge line. Every wagon behind the engine is a pull request merged in
 * the chosen range; the ones still open run on the line above, waiting to
 * join. The engine never stops, and a click blows the whistle.
 */
export const createTrain: CreateProp<{ merged: string; open: string }> = (
  { canvas, random, onClick },
  words
) => {
  const object = new THREE.Group();
  const color = new THREE.Color();
  const matrix = new THREE.Matrix4();
  const still = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const size = new THREE.Vector3();
  const signs = createSigns(canvas);

  const ground = createGround(84, 44, "#8a3dff", random);
  ground.mesh.position.set(-24, -0.4, 6);
  object.add(ground.mesh);

  const solid = (cells: Cell[]) => {
    const blocks = createBlocks(cells.length);
    cells.forEach(([x, y, z, hex, glow = 0], i) => {
      blocks.mesh.setMatrixAt(i, matrix.makeTranslation(x, y, z));
      blocks.mesh.setColorAt(
        i,
        color.set(hex).multiplyScalar(0.86 + random() * 0.2)
      );
      blocks.glow.setX(i, glow);
    });
    return blocks.mesh;
  };

  const engine = new THREE.Group();
  engine.add(solid(engineCells()));
  object.add(engine);

  const wheel = (x: number, z: number, radius: number, hex: string) => {
    const cells: Cell[] = [];
    for (let a = -radius; a <= radius; a++)
      for (let b = -radius; b <= radius; b++)
        if (Math.hypot(a, b) <= radius + 0.3)
          cells.push([a, b, 0, a && b ? DARK : hex, a && b ? 0 : 0.35]);
    const mesh = solid(cells);
    mesh.position.set(x, radius + 0.4, z);
    return mesh;
  };
  const wheels = [-12, -6.5, -1].flatMap((x) => [
    wheel(x, -3.4, 2, GOLD),
    wheel(x, 3.4, 2, GOLD),
  ]);
  engine.add(...wheels);

  const rails = solid(
    [-2.4, 2.4].flatMap((z) =>
      Array.from({ length: 90 }, (_, i): Cell => [6 - i, 0.1, z, STEEL, 0.15])
    )
  );
  const sleepers = createBlocks(SLEEPERS);
  for (let i = 0; i < SLEEPERS; i++)
    sleepers.mesh.setColorAt(i, color.set("#5a3aa8"));
  object.add(rails, sleepers.mesh);

  // The upper line: a deck with lit edges on tall pillars.
  const deckCells = Array.from({ length: 78 * 7 }, (_, i) => ({
    x: 1 - Math.floor(i / 7),
    z: UPPER - 3 + (i % 7),
  }));
  const deck = createGlass(deckCells.length);
  deckCells.forEach(({ x, z }, i) => {
    deck.mesh.setMatrixAt(i, matrix.makeTranslation(x, DECK, z));
    deck.mesh.setColorAt(i, color.set(CYAN));
  });
  const pillars = createGlass(8 * 9);
  for (let i = 0; i < 72; i++) {
    const [n, x, z] = [Math.floor(i / 9), i % 3, Math.floor((i % 9) / 3)];
    matrix.makeScale(1, DECK, 1);
    matrix.setPosition(-3 - n * 10 + x, DECK / 2 - 0.5, UPPER - 1 + z);
    pillars.mesh.setMatrixAt(i, matrix);
    pillars.mesh.setColorAt(i, color.set(i % 9 === 4 ? CYAN : "#1c6f8c"));
    pillars.glow.setX(i, 0.02);
  }
  object.add(deck.mesh, pillars.mesh);

  const cells = wagonCells();
  const makeWagon = (hex: string) => {
    const root = new THREE.Group();
    const body = createGlass(cells.length);
    cells.forEach(([x, y, z], i) => {
      body.mesh.setMatrixAt(i, matrix.makeTranslation(x, y, z));
      body.mesh.setColorAt(
        i,
        color.set(hex).multiplyScalar(0.85 + random() * 0.3)
      );
    });
    root.add(body.mesh);
    root.add(
      solid(
        [-3, -2, 2, 3].flatMap((x) =>
          [-2, 2].flatMap((z): Cell[] => [
            [x, 1, z, STEEL],
            [x, 0.6, z, DARK],
          ])
        )
      )
    );
    root.add(solid([[-5, 2, 0, STEEL]]));
    object.add(root);
    root.visible = false;
    return { root, body };
  };
  const merged = Array.from({ length: MERGED_MAX }, (_, i) =>
    makeWagon(i % 2 ? "#7a4bff" : PURPLE)
  );
  const open = Array.from({ length: OPEN_MAX }, () => makeWagon(CYAN));

  const smoke = createBlocks(SMOKE);
  smoke.mesh.castShadow = false;
  const puffs = Array.from({ length: SMOKE }, (_, i) => {
    smoke.mesh.setColorAt(
      i,
      color.set(["#ffffff", "#d9c2ff", "#a98bff"][i % 3])
    );
    return { offset: i / SMOKE, x: random() - 0.5, z: random() - 0.5 };
  });
  object.add(smoke.mesh);

  const lamp = new THREE.SpotLight("#fff0c2", 260, 40, 0.5, 0.7, 1.6);
  lamp.position.set(3, 6, 0);
  lamp.target.position.set(22, 0, 0);
  object.add(lamp, lamp.target);

  const bit = createBit(random);
  engine.add(bit.root);

  const mergedSign = signs.add();
  const openSign = signs.add();

  let clock = 0;
  let whistleAt = -9;
  let travel = 0;
  let wide = true;
  let age = 0;
  onClick(() => (whistleAt = clock));
  const target = new THREE.Vector3();

  return {
    object,
    haze: ["#3a1590", "#2a0d5e"],
    layout(area) {
      wide = area.wide;
      object.scale.setScalar(wide ? 0.43 : 0.3);
      object.position.set(wide ? area.halfW * 0.42 : -1.6, FLOOR, 1.5);
    },
    aim(camera, { pointer }) {
      camera.position.set(pointer.x * 0.7, 8.5 + pointer.y * 0.5, 25);
      camera.lookAt(target.set(0, wide ? 0.9 : 0.6, 0));
      camera.updateMatrixWorld();
      object.updateWorldMatrix(true, true);
      const shown = age > 2;
      const first = merged[0].root;
      mergedSign.follow(
        first.visible ? first : engine,
        first.visible ? 9.5 : 18,
        camera,
        shown && !!pullScene.get()
      );
      openSign.follow(open[0].root, 9.5, camera, shown && open[0].root.visible);
    },
    update({ t, dt, age: now, pointer }) {
      clock += dt;
      age = now;
      const pulls = pullScene.get();
      const whistle = Math.sin(clamp01((clock - whistleAt) / 1.8) * Math.PI);
      travel += t > 0 ? dt * (11 + whistle * 20) : 0;
      // Local +x is forward: to the left and toward the reader.
      object.rotation.y = -2.5 + pointer.x * 0.06;

      const arrive = easeOut(clamp01((age - 0.1) / 1.6));
      const shake = Math.sin(travel * 1.7) * 0.06;
      engine.position.set((1 - arrive) * -80, shake + whistle * 0.5, 0);
      wheels.forEach((mesh) => (mesh.rotation.z = -travel / 2.2));

      merged.forEach(({ root, body }, i) => {
        root.visible = !!pulls && i < pulls.merged;
        if (!root.visible) return;
        const hop = Math.max(
          0,
          Math.sin(clamp01((clock - whistleAt - 0.12 * i) / 0.5) * Math.PI)
        );
        root.position.set(
          FIRST - i * WAGON + (1 - arrive) * -80,
          Math.sin(travel * 1.7 - i) * 0.07 + hop * 1.6,
          0
        );
        const pulse = Math.max(0, Math.sin(t * 2.2 + i * 0.9)) ** 4;
        cells.forEach(([x, y], n) => {
          const window = y === 5 && Math.abs(x) % 2 === 1;
          body.glow.setX(
            n,
            (window ? 1.1 : y === 7 ? 0.55 : 0.16) + pulse * 0.3 + hop * 0.4
          );
        });
        body.glow.needsUpdate = true;
      });

      open.forEach(({ root, body }, i) => {
        root.visible = !!pulls && i < pulls.openNow;
        if (!root.visible) return;
        const come = easeOut(clamp01((age - 0.9 - i * 0.12) / 1.2));
        const drift = Math.sin(t * 0.5 + 1) * 3;
        const hop = Math.max(
          0,
          Math.sin(clamp01((clock - whistleAt - 0.3 - 0.1 * i) / 0.5) * Math.PI)
        );
        root.position.set(
          -9 - i * WAGON + drift + (1 - come) * -90,
          DECK + 0.5 + hop * 2,
          UPPER
        );
        // Waiting: they blink.
        const blink = Math.sin(t * 3 - i * 0.7) > 0 ? 0.9 : 0.06;
        cells.forEach(([, y], n) =>
          body.glow.setX(n, y === 7 || y === 5 ? blink : 0.03)
        );
        body.glow.needsUpdate = true;
      });
      if (pulls) {
        mergedSign.write(words.merged, String(pulls.merged), PURPLE);
        openSign.write(words.open, String(pulls.openNow), CYAN);
      }

      for (let i = 0; i < SLEEPERS; i++) {
        const x = 5 - ((i * 2 + travel) % (SLEEPERS * 2));
        position.set(x, -0.35, 0);
        sleepers.mesh.setMatrixAt(
          i,
          matrix.compose(position, still, size.set(0.9, 0.5, 7.4))
        );
      }
      sleepers.mesh.instanceMatrix.needsUpdate = true;

      // Streaks of light rush past, so it reads as speed.
      ground.light((x, z) => {
        if (Math.abs(z + 6) < 4.5) return 0.02;
        const lane = Math.sin(z * 12.9898) * 43758.5453;
        const at = (x + travel * 1.1 + (lane - Math.floor(lane)) * 60) % 34;
        const dash = (at + 34) % 34;
        return dash < 5 ? 0.12 + (dash / 5) * (0.55 + whistle * 0.7) : 0;
      });
      deckCells.forEach(({ x, z }, i) => {
        const edge = Math.abs(z - UPPER) === 3;
        const run = Math.sin((x + travel) * 0.35) > 0.8 ? 0.5 : 0;
        deck.glow.setX(i, edge ? 0.35 + run : 0.03);
      });
      deck.glow.needsUpdate = true;

      puffs.forEach((puff, i) => {
        const life = (t * 0.7 + puff.offset) % 1;
        position.set(
          engine.position.x - 2 - life ** 1.6 * (14 + whistle * 6),
          13 + Math.sqrt(life) * 15 + whistle * 4 * life,
          puff.z * 5 * life
        );
        const puffSize =
          Math.sin(Math.sqrt(life) * Math.PI) * (1.5 + whistle) + puff.x * 0.3;
        size.setScalar(Math.max(0.001, puffSize * arrive));
        smoke.mesh.setMatrixAt(i, matrix.compose(position, still, size));
        smoke.glow.setX(i, 0.12);
      });
      smoke.mesh.instanceMatrix.needsUpdate = true;
      smoke.glow.needsUpdate = true;

      // Bit drives, standing on the boiler with one hand on his cap.
      bit.root.scale.setScalar(8.5 / BIT_HEIGHT);
      bit.root.position.set(-5.8, 8.6 + Math.abs(shake) + whistle * 2, 0);
      bit.root.rotation.y = 2.15;
      const wave = Math.sin(t * 6) * 0.25;
      bit.armR.rotation.set(0, 0, 0.35 + whistle * 2.4 + wave * whistle);
      bit.armL.rotation.set(0, 0, -2.6 + wave);
      bit.body.rotation.x = -0.05 + Math.sin(travel * 0.85) * 0.03;
      const glance = t % 5 > 3 ? -0.5 : 0.35;
      bit.head.rotation.y += (glance - bit.head.rotation.y) * follow(8, dt);
      const shut = t > 0 && t % 3.9 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    },
    dispose: () => signs.dispose(),
  };
};
