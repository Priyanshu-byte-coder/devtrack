import * as THREE from "three";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { createTapeMaker } from "@/components/landing/arcade/stage/tape";
import { FLOOR } from "@/components/landing/arcade/stage/world";
import {
  clamp01,
  createGlass,
  easeOut,
  hash,
  newBlock,
} from "@/components/nd/stage/glass";
import type { CreateProp } from "@/components/nd/stage/mountProp";

/** Blocks from the middle of the coin to its edge. */
const RADIUS = 11.4;
const SCALE = 0.285;
const YAW = 0.5;
const SMALL = 30;
const BIT = 2.5;

const HEART = [
  "..###...###..",
  ".#####.#####.",
  "#############",
  "#############",
  "#############",
  ".###########.",
  "..#########..",
  "...#######...",
  "....#####....",
  ".....###.....",
  "......#......",
];
const isHeart = (x: number, y: number) => HEART[5 - y]?.[x + 6] === "#";

/** A small coin with stepped corners. */
function smallCoin() {
  const steps = [
    [1, 3],
    [2, 2],
    [3, 1],
  ];
  const corner = steps.flatMap(([x, y]) => [
    [x, y + 0],
    [x, y - 1],
  ]);
  const points = [
    ...corner.map(([x, y]) => [x, y]),
    ...corner.map(([x, y]) => [x, -y]).reverse(),
    ...corner.map(([x, y]) => [-x, -y]),
    ...corner.map(([x, y]) => [-x, y]).reverse(),
  ].map(([x, y]) => new THREE.Vector2(x / 3, y / 3));
  return new THREE.ExtrudeGeometry(new THREE.Shape(points), {
    depth: 0.4,
    bevelEnabled: false,
  }).translate(0, 0, -0.2);
}

/**
 * A gold coin as tall as a house that never stops rolling, because Bit is
 * running on top of it. It rolls along a belt with the supporters' names on.
 */
export const createCoin: CreateProp<string[]> = (
  { canvas, random, onClick },
  supporters
) => {
  const object = new THREE.Group();
  const block = newBlock();

  const cells: Array<{ x: number; y: number; z: number; kind: string }> = [];
  for (let x = -12; x <= 12; x++)
    for (let y = -12; y <= 12; y++) {
      const far = Math.hypot(x, y);
      if (far > RADIUS) continue;
      const kind = far > RADIUS - 2 ? "rim" : isHeart(x, y) ? "heart" : "face";
      const thick = kind === "face" ? 1 : 2;
      for (let z = -thick; z <= thick; z++)
        // Only what can be seen: the rim all through, the rest on both faces.
        if (kind === "rim" || Math.abs(z) === thick)
          cells.push({ x, y, z, kind });
    }
  const coin = new THREE.Group();
  const wheel = new THREE.Group();
  const glass = createGlass(cells.length, 0);
  wheel.add(glass.mesh);
  // By day the sky would shine through the gaps between the blocks.
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(RADIUS - 1, RADIUS - 1, 1.2, 32),
    new THREE.MeshBasicMaterial({ color: "#8a4a00" })
  );
  core.rotation.x = Math.PI / 2;
  wheel.add(core);
  wheel.scale.setScalar(SCALE);
  coin.add(wheel);
  coin.rotation.y = YAW;
  coin.position.y = FLOOR + RADIUS * SCALE + 0.25;
  object.add(coin);

  const small = new THREE.InstancedMesh(
    smallCoin(),
    new THREE.MeshStandardMaterial({
      color: "#e09000",
      emissive: "#ff9d00",
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.2,
    }),
    SMALL
  );
  small.castShadow = true;
  small.frustumCulled = false;
  object.add(small);
  const place = new THREE.Object3D();

  const tapes = createTapeMaker(
    getComputedStyle(canvas).getPropertyValue("--font-game").trim() ||
      "monospace",
    8
  );
  const names = supporters.slice(0, 24).map((login) => `@${login}`);
  const along = (d: number): [number, number, number] => [
    Math.cos(YAW) * d,
    FLOOR + 0.12,
    -Math.sin(YAW) * d,
  ];
  const belt = tapes.make({
    points: [along(-9), along(-3), along(3), along(26)],
    width: 2.3,
    text: `${["INSERT COIN", ...names].join("   *   ")}   *   `,
    background: "#b061ff",
    ink: "#fff6df",
    wave: 0,
    flat: true,
  });
  object.add(belt);

  const lamp = new THREE.PointLight("#ffbe2e", 14, 14, 1);
  lamp.position.set(-1.5, 0.5, 5.5);
  object.add(lamp);

  const bit = createBit(random);
  bit.root.scale.setScalar(BIT / BIT_HEIGHT);
  bit.root.rotation.y = YAW + 1.1;
  object.add(bit.root);

  let turn = 0;
  let boost = 0;
  let clock = 0;
  let side = 0;
  let wide = true;
  onClick(() => (boost = 1));

  return {
    object,
    haze: ["#5c3a08", "#3a1660"],
    layout(area) {
      wide = area.wide;
      side = wide ? area.halfW * 0.5 : 0;
    },
    aim(camera, { pointer }) {
      camera.position.set(
        -side + pointer.x * 0.8,
        1.9 + pointer.y * 0.4,
        wide ? 18.4 : 19.5
      );
      camera.lookAt(-side, FLOOR + 4.7, 0);
    },
    update({ t, dt, age }) {
      clock += dt;
      boost *= Math.exp(-1.1 * dt);
      const speed = 0.55 + boost * 2.4;
      const roll = dt * speed;
      turn += roll;
      wheel.rotation.z = -turn;
      core.visible = document.documentElement.dataset.theme === "light";
      const land = easeOut(age / 0.9);
      coin.position.y = FLOOR + RADIUS * SCALE + 0.25 + (1 - land) * 9;

      const gleam = ((t * 9) % 60) - 15;
      cells.forEach((cell, i) => {
        block.x = cell.x;
        block.y = cell.y + 0.5;
        block.z = cell.z;
        const shine = Math.exp(-(((cell.x + cell.y - gleam) / 2.2) ** 2));
        const grain = hash(i * 1.7) * 0.1;
        if (cell.kind === "heart") {
          block.color.set("#ff3d63");
          block.glow = 0.95 + shine * 0.5;
        } else {
          block.color.set(cell.kind === "rim" ? "#ffb300" : "#e08300");
          block.glow = (cell.kind === "rim" ? 0.92 : 0.5) + grain + shine * 0.8;
        }
        glass.set(i, block);
      });
      glass.commit();

      const u = belt.material.uniforms;
      u.offset.value -= roll * RADIUS * SCALE;
      u.to.value = easeOut((age - 0.3) / 1.6);

      // Coins drop in, bounce once and roll off with the belt.
      for (let i = 0; i < SMALL; i++) {
        const life = (clock * 0.16 + hash(i * 3.1)) % 1;
        const fall = Math.min(1, life / 0.35);
        const after = clamp01((life - 0.35) / 0.65);
        const size = 0.2 + hash(i * 7.7) * 0.2;
        // To either side of Bit, not over him.
        const x = (wide ? -2.5 : -4) + hash(i * 1.9) * 9;
        place.position.set(
          x + Math.sign(x) * 1.4 + after * 1.5,
          FLOOR +
            size +
            (1 - fall * fall) * 11 +
            Math.abs(Math.sin(after * Math.PI * 2.5)) * (1 - after) ** 2 * 2.4,
          -3.5 + hash(i * 5.3) * 8
        );
        place.rotation.set(0, clock * (1 + hash(i) * 3) + i, after * 1.4);
        place.scale.setScalar(size * clamp01((1 - life) * 6) * clamp01(age));
        place.updateMatrix();
        small.setMatrixAt(i, place.matrix);
      }
      small.instanceMatrix.needsUpdate = true;

      const step = turn * 7;
      bit.root.position.set(
        0,
        coin.position.y + RADIUS * SCALE + Math.abs(Math.sin(step)) * 0.16,
        0
      );
      const swing = Math.sin(step) * 0.95;
      bit.legL.rotation.x = swing;
      bit.legR.rotation.x = -swing;
      bit.armL.rotation.set(-swing, 0, -0.3 - boost * 1.8);
      bit.armR.rotation.set(swing, 0, 0.3 + boost * 1.8);
      bit.body.rotation.x = 0.12 + boost * 0.2;
      bit.head.rotation.set(0.05, -0.55 + Math.sin(t * 0.7) * 0.2, 0);
      const shut = t > 0 && t % 3.9 < 0.12;
      bit.eyes.forEach((lid) => (lid.scale.y = shut ? 0.1 : 1));
    },
    dispose: tapes.dispose,
  };
};
