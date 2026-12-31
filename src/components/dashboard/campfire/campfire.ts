import * as THREE from "three";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { createBlocks, FLOOR } from "@/components/landing/arcade/stage/world";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { onScreen } from "../cabinet/screen";

const RADIUS = 4;
const HEIGHT = 20;
const EMBERS = 26;
const LOGS = 6;
const STONES = 14;
/** The flame, from its core out. */
const HOT = new THREE.Color("#ffc93c");
const WARM = new THREE.Color("#ff8412");
const COOL = new THREE.Color("#ff4310");

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/**
 * A campfire that burns as high as the streak is long: embers at zero, a full
 * blaze from 30 days. Bit warms his hands. A click makes it flare up.
 */
export const createCampfire: CreateProp = ({ random, onClick }) => {
  const object = new THREE.Group();
  const camp = new THREE.Group();
  object.add(camp);

  const color = new THREE.Color();
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const still = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const size = new THREE.Vector3();
  const euler = new THREE.Euler();

  const cells: { x: number; y: number; z: number; seed: number }[] = [];
  for (let y = 0; y < HEIGHT; y++)
    for (let x = -RADIUS; x <= RADIUS; x++)
      for (let z = -RADIUS; z <= RADIUS; z++)
        if (Math.hypot(x, z) < RADIUS + 0.6)
          cells.push({ x, y, z, seed: random() });
  const flame = createBlocks(cells.length);
  flame.mesh.castShadow = false;
  camp.add(flame.mesh);

  const logs = createBlocks(LOGS);
  for (let i = 0; i < LOGS; i++) {
    const angle = (i / LOGS) * Math.PI * 2;
    rotation.setFromEuler(euler.set(0, -angle, -0.5));
    position.set(Math.cos(angle) * 3.6, 1.4, Math.sin(angle) * 3.6);
    logs.mesh.setMatrixAt(
      i,
      matrix.compose(position, rotation, size.set(6.4, 1.5, 1.5))
    );
    logs.mesh.setColorAt(i, color.set(i % 2 ? "#8a4a1f" : "#a65f2c"));
  }
  camp.add(logs.mesh);

  const stones = createBlocks(STONES);
  for (let i = 0; i < STONES; i++) {
    const angle = (i / STONES) * Math.PI * 2;
    rotation.setFromEuler(euler.set(0, -angle + random() * 0.4, 0));
    position.set(Math.cos(angle) * 7.6, 0.8, Math.sin(angle) * 7.6);
    size.set(1.8, 1.5 + random() * 0.7, 2.5);
    stones.mesh.setMatrixAt(i, matrix.compose(position, rotation, size));
    stones.mesh.setColorAt(i, color.set(i % 3 ? "#4a5a9a" : "#6274bd"));
  }
  camp.add(stones.mesh);

  const embers = createBlocks(EMBERS);
  embers.mesh.castShadow = false;
  const sparks = Array.from({ length: EMBERS }, () => ({
    angle: random() * Math.PI * 2,
    reach: 1 + random() * 3.5,
    speed: 0.16 + random() * 0.22,
    offset: random(),
  }));
  for (let i = 0; i < EMBERS; i++)
    embers.mesh.setColorAt(i, color.set(i % 3 ? "#ffbe2e" : "#ff7a2b"));
  camp.add(embers.mesh);

  const light = new THREE.PointLight("#ff8a3c", 0, 0, 1.4);
  camp.add(light);

  const bit = createBit(random);
  camp.add(bit.root);

  let clock = 0;
  let flareAt = -9;
  let power = 0.1;
  onClick(() => (flareAt = clock));

  return {
    object,
    haze: ["#0d5a7a", "#4a1a05"],
    layout(area) {
      const scale = Math.min(area.width / 29, area.height / 23);
      object.scale.setScalar(scale);
      object.position.set(area.x + scale * 3.4, FLOOR + scale * 0.4, 0);
      object.rotation.x = 0.12;
    },
    update({ t, dt, age, pointer }) {
      clock += dt;
      camp.rotation.y = pointer.x * 0.2 + Math.sin(t * 0.3) * 0.05;

      const streak = onScreen().streak;
      const goal = streak === null ? 0.8 : 0.3 + clamp01(streak / 30) * 0.7;
      const lit = clamp01((age - 0.5) / 0.9);
      power += (goal * lit - power) * (1 - Math.exp(-3 * dt));
      const since = clock - flareAt;
      const flare = Math.sin(clamp01(since / 1.1) * Math.PI);
      const reach = HEIGHT * Math.min(1, power * 0.92 + flare * 0.3);

      cells.forEach((cell, i) => {
        const rise = cell.y / Math.max(1, reach);
        const wave = cell.y * 0.13;
        const x = cell.x - Math.sin(cell.y * 0.5 - t * 4.2) * wave;
        const z = cell.z - Math.cos(cell.y * 0.42 - t * 3.4) * wave;
        // Widest a little above the logs, then three waving tongues.
        const tongues = Math.sin(Math.atan2(z, x) * 3 + t * 1.6) * 1.5 * rise;
        const wide =
          (RADIUS + 0.5) *
            (1 - rise) *
            (0.85 + rise * 1.1) *
            (0.6 + power * 0.45) +
          tongues;
        const depth =
          rise > 1
            ? 0
            : wide -
              Math.hypot(x, z) -
              Math.sin(t * 9 + cell.seed * 40) * 0.45 * rise;
        const grown = clamp01(depth * 1.6);
        position.set(cell.x, cell.y + 1.6, cell.z);
        flame.mesh.setMatrixAt(
          i,
          matrix.compose(position, still, size.setScalar(0.97 * grown))
        );
        const heat = depth - rise * 1.8;
        flame.mesh.setColorAt(i, heat > 0.7 ? HOT : heat > -0.3 ? WARM : COOL);
        flame.glow.setX(i, 0.6 + flare * 0.4);
      });
      flame.mesh.instanceMatrix.needsUpdate = true;
      flame.mesh.instanceColor!.needsUpdate = true;
      flame.glow.needsUpdate = true;

      sparks.forEach((spark, i) => {
        const life = (t * spark.speed * (1 + flare) + spark.offset) % 1;
        const angle = spark.angle + life * 2.4;
        position.set(
          Math.cos(angle) * spark.reach * (0.4 + life),
          3 + life * (reach + 5),
          Math.sin(angle) * spark.reach * (0.4 + life)
        );
        size.setScalar(0.62 * Math.sin(life * Math.PI) * lit);
        embers.mesh.setMatrixAt(i, matrix.compose(position, still, size));
        embers.glow.setX(i, 0.8);
      });
      embers.mesh.instanceMatrix.needsUpdate = true;
      embers.glow.needsUpdate = true;

      light.position.set(-7, 7, 5);
      light.intensity =
        (power * 5 + flare * 5) * (0.92 + Math.sin(t * 11) * 0.08);

      const landed = easeOut(clamp01((age - 0.2) / 0.7));
      bit.root.scale.setScalar((13 / BIT_HEIGHT) * Math.min(1, landed * 4));
      bit.root.position.set(-13, (1 - landed) * 14 + flare * 2.6, 2);
      bit.root.rotation.y = 0.85;
      // Hands to the fire; up in the air when it flares.
      const rub = Math.sin(t * 3) * 0.1;
      bit.armR.rotation.set(-1.35 + rub - flare * 1.5, 0, 0.1);
      bit.armL.rotation.set(-1.35 - rub - flare * 1.5, 0, 0.1);
      const glance = t % 7 > 5 ? -0.75 : 0.15;
      bit.head.rotation.y +=
        (glance - bit.head.rotation.y) * (1 - Math.exp(-8 * dt));
      bit.head.rotation.x = Math.sin(t * 1.4) * 0.04 - flare * 0.2;
      const shut = t > 0 && t % 4.1 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    },
  };
};
