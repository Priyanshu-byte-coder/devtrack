import * as THREE from "three";
import {
  CAMERA_Z,
  HALF_H,
  type CreateProp,
  type PropArea,
} from "@/components/nd/stage/mountProp";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { TIER_COLORS } from "@/components/landing/arcade/stage/formations";
import { createBlocks, FLOOR } from "@/components/landing/arcade/stage/world";
import { getTierFocus, lightTier, pickTier } from "../tiers";
import type { Tier } from "@/lib/gamification/scoring";

/** Tier of each step, from the top down. */
const STEPS: Tier[] = [
  "legend",
  "legend",
  "diamond",
  "platinum",
  "platinum",
  "gold",
  "gold",
  "silver",
  "silver",
  "bronze",
];
const STEP_HEIGHT = 2;
/** In blocks: from the floor to the top step. */
const HEIGHT = STEPS.length * STEP_HEIGHT;
const WIDTH = STEPS.length * 2 - 1;
const TILT = 0.2;

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/**
 * The leaderboard's monument: a stepped pyramid in the tiers' colours, Legend
 * at the top, with Bit standing on it under a square halo. It builds itself
 * from the floor up and turns slowly. Point at a step and its tier lights up,
 * here and in the hero's tier buttons; click it to see only that tier.
 */
export const createPyramid: CreateProp = ({ random, onClick }) => {
  const object = new THREE.Group();
  const turning = new THREE.Group();
  object.add(turning);

  // Only each step's outer ring: nothing behind it is ever seen.
  const cells: Array<{ x: number; y: number; z: number; step: number }> = [];
  STEPS.forEach((_, step) => {
    for (let x = -step; x <= step; x++)
      for (let z = -step; z <= step; z++) {
        if (Math.max(Math.abs(x), Math.abs(z)) !== step) continue;
        for (let h = 0; h < STEP_HEIGHT; h++)
          cells.push({ x, z, step, y: HEIGHT - (step + 1) * STEP_HEIGHT + h });
      }
  });
  const blocks = createBlocks(cells.length);
  const color = new THREE.Color();
  const units = cells.map((cell, i) => {
    blocks.mesh.setColorAt(
      i,
      color
        .set(TIER_COLORS[STEPS[cell.step]])
        .multiplyScalar(0.86 + random() * 0.2)
    );
    return {
      ...cell,
      delay: (cell.y / HEIGHT) * 1.1 + random() * 0.35,
      phase: random() * 40,
      tier: STEPS[cell.step],
      glow: 0,
      out: 0,
    };
  });
  turning.add(blocks.mesh);
  // Set by hand: three.js would measure it once, before the blocks land.
  blocks.mesh.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(0, HEIGHT / 2, 0),
    HEIGHT * 1.5
  );

  const bit = createBit(random);
  const bitScale = 5.2 / BIT_HEIGHT;
  object.add(bit.root);

  // Four glowing bars around his head.
  const halo = new THREE.Group();
  const haloMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#ffffff").multiplyScalar(1.5),
  });
  for (let side = 0; side < 4; side++) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 0.3, 0.3),
      haloMaterial
    );
    bar.position.set(
      Math.sin((side * Math.PI) / 2) * 3.05,
      0,
      Math.cos((side * Math.PI) / 2) * 3.05
    );
    bar.rotation.y = (side * Math.PI) / 2;
    halo.add(bar);
  }
  halo.rotation.x = 0.4;
  object.add(halo);

  let area: PropArea;
  let hopAt = -9;
  let clock = 0;

  const raycaster = new THREE.Raycaster();
  /** The step under a point on the canvas, as mountProp's camera sees it. */
  const tierAt = (x: number, y: number): Tier | null => {
    raycaster.ray.origin.set(0, 0, CAMERA_Z);
    raycaster.ray.direction
      .set(x * area.halfW, y * HALF_H, -CAMERA_Z)
      .normalize();
    const [hit] = raycaster.intersectObject(blocks.mesh);
    return hit?.instanceId === undefined ? null : units[hit.instanceId].tier;
  };
  onClick((x, y) => {
    hopAt = clock;
    const tier = tierAt(x, y);
    if (tier) pickTier(tier);
  });
  const lastPointer = new THREE.Vector2();

  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const size = new THREE.Vector3();

  return {
    object,
    haze: ["#4a1d7a", "#142a66"],
    layout(next) {
      area = next;
      // Its corners sweep past its width as it turns.
      const scale = Math.min(
        area.width / (WIDTH * 1.36),
        area.height / (HEIGHT + 9)
      );
      object.scale.setScalar(scale);
      object.position.set(area.x, FLOOR + scale * 2.6, 0);
      object.rotation.x = TILT;
    },
    update({ t, dt, age, pointer }) {
      clock += dt;
      turning.rotation.y = 0.5 + t * 0.12 + pointer.x * 0.5;
      // Only when the pointer moves: a finger leaves no pointer behind.
      if (lastPointer.distanceTo(pointer as THREE.Vector2) > 0.002) {
        lastPointer.copy(pointer);
        lightTier(tierAt(pointer.x, pointer.y));
      }
      const focus = getTierFocus();
      const lit = focus.lit ?? focus.picked;
      const ease = 1 - Math.exp(-9 * dt);
      units.forEach((u, i) => {
        const rise = easeOut(clamp01((age - u.delay) / 0.7));
        const twinkle = Math.max(0, Math.sin(t * 0.8 + u.phase)) ** 24;
        const on = u.tier === lit;
        // Below zero takes light away: the other steps step back.
        const glow = on ? 0.75 : lit ? -0.22 : twinkle * 0.7;
        u.glow += (glow - u.glow) * ease;
        u.out += ((on ? 0.7 : 0) - u.out) * ease;
        const spread = 1 + u.out / Math.max(1, u.step);
        position.set(u.x * spread, u.y + 0.5 + (1 - rise) * 9, u.z * spread);
        blocks.mesh.setMatrixAt(
          i,
          matrix.compose(position, rotation, size.setScalar(0.94 * rise))
        );
        blocks.glow.setX(i, u.glow);
      });
      blocks.mesh.instanceMatrix.needsUpdate = true;
      blocks.glow.needsUpdate = true;

      const landed = easeOut(clamp01((age - 1.5) / 0.6));
      const hop = Math.sin(clamp01((clock - hopAt) / 0.6) * Math.PI);
      bit.root.scale.setScalar(bitScale * Math.min(1, landed * 4));
      bit.root.position.set(0, HEIGHT + (1 - landed) * 12 + hop * 2.4, 0);
      bit.body.rotation.y = pointer.x * 0.6 + Math.sin(t * 0.6) * 0.25;
      bit.armL.rotation.z = -0.1 - hop * 2.4;
      bit.armR.rotation.z = 0.1 + hop * 2.4 + Math.sin(t * 1.4) * 0.06;
      bit.head.rotation.set(-pointer.y * 0.2, pointer.x * 0.3, 0);
      const shut = t > 0 && t % 3.7 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
      halo.position.set(0, HEIGHT + 7 + Math.sin(t * 1.2) * 0.2, 0);
      halo.rotation.y = -t * 0.5;
      halo.scale.setScalar(easeOut(clamp01((age - 2) / 0.5)) || 0.001);
    },
  };
};
