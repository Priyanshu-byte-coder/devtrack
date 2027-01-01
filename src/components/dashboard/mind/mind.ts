import * as THREE from "three";
import { createBit } from "@/components/landing/arcade/stage/bit";
import { FLOOR } from "@/components/landing/arcade/stage/world";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { clamp01, follow } from "@/components/dashboard/stage/ease";
import { createGlass } from "@/components/dashboard/stage/glass";
import { mindScene, TRAITS } from "./traits";

/** Where each trait's column comes out of the head. */
const PLACES = [
  [-2.6, 0.9],
  [-1.3, -1.4],
  [0, 1.1],
  [1.3, -1.4],
  [2.6, 0.9],
];
/** Slices in a column with a score of 100. */
const SLICES = 14;
const SLICE = 0.34;
/** The top of the skull, and where the cap sits on it. */
const TOP = 3.5;
const CAP = 4;
const SPARKS = 26;

/**
 * Bit's head, huge, chin on the floor. With a report his cap flies off and
 * his five traits rise out of his head, each as tall as its score. While the
 * report is being written the columns bounce; before that the cap stays on.
 * His eyes follow the pointer, and a click makes everything jump.
 */
export const createMind: CreateProp = ({ random, onClick }) => {
  const object = new THREE.Group();
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();

  const bit = createBit(random);
  [bit.armL, bit.armR, bit.legL, bit.legR].forEach((limb) => {
    limb.visible = false;
  });
  const { head } = bit;
  head.position.set(0, 0, 0);
  object.add(head);
  const cap = head.children[1];

  // The open top of the head glows.
  const inside = createGlass(49);
  for (let i = 0; i < 49; i++) {
    inside.mesh.setMatrixAt(
      i,
      matrix.makeTranslation((i % 7) - 3, TOP - 0.4, Math.floor(i / 7) - 3)
    );
    inside.mesh.setColorAt(i, color.set("#ff4fa8"));
  }
  head.add(inside.mesh);

  const columns = TRAITS.map((trait, i) => {
    const glass = createGlass(SLICES);
    for (let s = 0; s < SLICES; s++)
      glass.mesh.setColorAt(
        s,
        color.set(trait.color).multiplyScalar(s % 2 ? 0.86 : 1)
      );
    glass.mesh.position.set(PLACES[i][0], TOP, PLACES[i][1]);
    head.add(glass.mesh);
    return { ...glass, height: 0, speed: 0 };
  });

  const sparks = createGlass(SPARKS);
  const spots = Array.from({ length: SPARKS }, (_, i) => {
    sparks.mesh.setColorAt(i, color.set(TRAITS[i % 5].color));
    return { x: (random() - 0.5) * 6, z: (random() - 0.5) * 5, at: random() };
  });
  head.add(sparks.mesh);

  let openness = 0;
  let hop = 0;
  onClick(() => {
    hop = 1;
    columns.forEach((column) => (column.speed += 16 + random() * 10));
  });

  return {
    object,
    haze: ["#6a1250", "#2a0f5c"],
    layout({ wide, halfW }) {
      object.scale.setScalar(0.7);
      object.position.set(wide ? halfW * 0.46 : 0, FLOOR + 0.3, 0);
    },
    aim(camera, { pointer }) {
      camera.position.set(pointer.x * 0.4, 1.5 + pointer.y * 0.2, 13.4);
      camera.lookAt(0, -0.05, 0);
    },
    update({ t, dt, age, pointer }) {
      const mind = mindScene.get();
      const thinking = mind === "thinking";
      const scores = Array.isArray(mind) ? mind : null;

      hop = Math.max(0, hop - dt * 1.6);
      let tallest = 0;
      columns.forEach((column, i) => {
        const goal = scores
          ? (scores[i] / 100) * SLICES
          : thinking
            ? 1.5 + (1 + Math.sin(t * 6 + i * 2.1)) * 2.4
            : 0;
        // A spring, so the columns shoot out and settle.
        column.speed += ((goal - column.height) * 60 - column.speed * 8) * dt;
        column.height += column.speed * dt;
        tallest = Math.max(tallest, column.height);
        for (let s = 0; s < SLICES; s++) {
          const size = clamp01(column.height - s);
          matrix
            .makeScale(
              1.2 * Math.ceil(size),
              SLICE * size,
              1.2 * Math.ceil(size)
            )
            .setPosition(0, (s + size / 2) * SLICE, 0);
          column.mesh.setMatrixAt(s, matrix);
          const wave = Math.max(0, Math.sin(t * 2.2 - s * 0.5 + i)) ** 6;
          column.glow.setX(s, 0.75 + wave * 0.6 + hop * 0.5);
        }
        column.mesh.instanceMatrix.needsUpdate = true;
        column.glow.needsUpdate = true;
      });

      openness += ((mind ? 1 : 0) - openness) * follow(5, dt);
      // With nothing to show yet, the lid rattles now and then.
      const rattle = mind ? 0 : Math.max(0, Math.sin(t * 1.4) - 0.75) * 2;
      cap.position.set(
        openness * 1.5,
        CAP +
          Math.max(openness * 0.5, tallest * SLICE + openness * 0.3) +
          rattle * (0.5 + Math.abs(Math.sin(t * 22)) * 0.25) +
          openness * Math.sin(t * 1.5) * 0.2 +
          hop * 1.2,
        -openness * 0.8
      );
      cap.rotation.set(
        -openness * 0.12,
        openness * Math.sin(t * 0.5) * 0.3,
        -openness * 0.24 + rattle * Math.sin(t * 30) * 0.05
      );

      for (let i = 0; i < 49; i++) {
        const wave = Math.sin(t * 2.4 + (i % 7) - Math.floor(i / 7));
        inside.glow.setX(i, 0.5 + wave * 0.35 + rattle);
      }
      inside.glow.needsUpdate = true;

      spots.forEach(({ x, z, at }, i) => {
        const life = (at + t * 0.16) % 1;
        const size = openness * Math.sin(life * Math.PI) * 0.34;
        matrix
          .makeScale(size, size, size)
          .setPosition(x * (1 + life), TOP + life * 9, z);
        sparks.mesh.setMatrixAt(i, matrix);
        sparks.glow.setX(i, 1);
      });
      sparks.mesh.instanceMatrix.needsUpdate = true;
      sparks.glow.needsUpdate = true;

      const look = clamp01(age - 0.4);
      const wander = Math.sin(t * 0.5) * 0.12;
      head.rotation.y = -0.16 + (pointer.x * 0.35 + wander) * look;
      head.rotation.x = 0.04 - pointer.y * 0.08 + Math.sin(t * 1.1) * 0.015;
      head.position.y = Math.sin(hop * Math.PI) * 0.7;
      const shut = t > 0 && t % 4.3 < 0.13;
      bit.eyes.forEach((eye, i) => {
        eye.scale.y = shut ? 0.1 : 1;
        eye.position.x = (i ? 2 : -2) + pointer.x * 0.35;
        // He looks up at what comes out of his head.
        eye.position.y = 1.9 + pointer.y * 0.2 + openness * 0.25;
      });
      bit.mouth.scale.set(1 - openness * 0.25, 1 + openness * 1.4, 1);
    },
  };
};
