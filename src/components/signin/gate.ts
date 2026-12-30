import * as THREE from "three";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { FLOOR } from "@/components/landing/arcade/stage/world";
import {
  clamp01,
  createGlass,
  easeOut,
  hash,
  newBlock,
} from "@/components/nd/stage/glass";
import { HALF_H, type CreateProp } from "@/components/nd/stage/mountProp";
import { getDoor } from "./door";

/** Blocks: each door is half as wide as the gate. */
const HALF = 7;
const TALL = 17;
const SCALE = 0.5;
const GREEN = "#2fdc6c";
const TREASURE = ["#ffbe2e", "#22d8ff", "#b061ff", "#ff4f6d", "#ff7a2b"];
const LOOSE = 54;
/** On wide screens the words end just before the middle of the picture. */
const WORDS_END = 0.02;
/** From the middle of the gate to the outside of its left pillar. */
const PILLAR = (HALF + 3) * SCALE;
/** Pictures narrower than this step back until the whole gate fits. */
const ROOMY = 1.84;
const ANGLE = { ajar: 0.62, near: 1.05, open: 1.75 };

/** GitHub's cat, half on each door. */
const CAT = [
  ".##......##.",
  ".###....###.",
  ".##########.",
  "############",
  "##........##",
  "#..........#",
  "#..##..##..#",
  "#..##..##..#",
  "#..........#",
  "##........##",
  ".##########.",
  "...######...",
];
const isCat = (x: number, y: number) => CAT[14 - y]?.[x + 6] === "#";

/** What's behind the gate: a wall of light. */
function createLight(width: number, height: number, floor: boolean) {
  const uniforms = { power: { value: 0 } };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: floor ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms,
      vertexShader: /* glsl */ `
        varying vec2 u;
        void main() { u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: floor
        ? /* glsl */ `
        varying vec2 u; uniform float power;
        void main() {
          float spread = mix(.5, .16, u.y);
          float beam = smoothstep(spread, spread * .25, abs(u.x - .5));
          gl_FragColor = vec4(vec3(.05, .8, .28) * beam * u.y * u.y * power * .55, 1.);
        }`
        : /* glsl */ `
        varying vec2 u; uniform float power;
        void main() {
          float core = exp(-pow(abs(u.x - .5) * 2.4, 2.) - pow((u.y - .35) * 1.3, 2.));
          vec3 c = mix(vec3(.01, .3, .1), vec3(.75, 1.25, .8), core);
          gl_FragColor = vec4(c * power * 1.2, 1.);
        }`,
    })
  );
  return { mesh, uniforms };
}

/**
 * Two huge doors with GitHub's cat on them, standing ajar with light and
 * treasure pouring out, and Bit in the gap waving you in. They open wider
 * when the sign-in button is pointed at, and all the way when it's pressed.
 */
export const createGate: CreateProp = ({ random, onClick }) => {
  const object = new THREE.Group();
  object.scale.setScalar(SCALE);
  const block = newBlock();

  const doors = [-1, 1].map((side) => {
    const hinge = new THREE.Group();
    const glass = createGlass(HALF * TALL, 0.4);
    hinge.position.set(side * HALF, 0, 0);
    hinge.add(glass.mesh);
    object.add(hinge);
    return { side, hinge, glass };
  });

  // The wall around them, wide enough to run off the screen.
  const wall: Array<{ x: number; y: number; z: number; h: number }> = [];
  for (let x = -22; x <= 21; x++) {
    const out = x < 0 ? -x - 1 : x;
    if (out < HALF) {
      // The arch over the doors.
      for (let y = 0; y < 3; y++) wall.push({ x, y: TALL + y + 1, z: 0, h: 1 });
      continue;
    }
    const pillar = out < HALF + 3;
    for (let z = pillar ? 1 : 0; z >= -1; z--)
      wall.push({
        x,
        y: pillar
          ? TALL + 5 - Math.abs(out - HALF - 1)
          : TALL - 1 - (out - HALF) * 0.55 + (out % 2) * 1.2,
        z,
        h: TALL + 6,
      });
  }
  const stone = createGlass(wall.length, 0.32);
  object.add(stone.mesh);

  const light = createLight(HALF * 2, TALL + 1, false);
  light.mesh.position.set(0, TALL / 2, -3);
  const beam = createLight(38, 26, true);
  beam.mesh.rotation.x = -Math.PI / 2;
  beam.mesh.position.set(0, 0.06, 13);
  const lamp = new THREE.PointLight(GREEN, 0, 22, 1);
  lamp.position.set(0, 5, 3);
  object.add(light.mesh, beam.mesh, lamp);

  const loose = createGlass(LOOSE, 0.2);
  object.add(loose.mesh);

  const bit = createBit(random);
  bit.root.scale.setScalar(8.4 / BIT_HEIGHT);
  object.add(bit.root);

  let clock = 0;
  let cheerAt = -9;
  let angle = 0;
  let wide = true;
  let back = 1;
  const eye = new THREE.Vector3();
  const spot = new THREE.Vector3();
  /** Kept from the last frame, to see where a block lands on the screen. */
  let view: THREE.PerspectiveCamera | null = null;
  const across = new THREE.Vector3();

  /**
   * Turns a loose block that would cross the words back to the right, as if
   * there were a pane of glass between them.
   */
  const keepOffWords = () => {
    if (!view) return;
    object.localToWorld(spot.set(block.x, block.y, block.z));
    spot.applyMatrix4(view.matrixWorldInverse);
    // Half a block, seen from any side.
    const half = block.size * SCALE * 0.75;
    const edge = (WORDS_END * -spot.z) / view.projectionMatrix.elements[0];
    const over = edge + half - spot.x;
    if (over <= 0) return;
    across.setFromMatrixColumn(view.matrixWorld, 0);
    const shift = (over * 1.6) / SCALE;
    block.x += across.x * shift;
    block.y += across.y * shift;
    block.z += across.z * shift;
  };
  onClick(() => (cheerAt = clock));

  return {
    object,
    haze: ["#0c3a22", "#0a2c3a"],
    layout(area) {
      wide = area.wide;
      // The camera looks at x = 0: from there on it's all gate, and before
      // it, all words.
      object.position.set(
        wide ? Math.max(PILLAR + 0.15, area.halfW * 0.5) : 0,
        FLOOR,
        0
      );
      back = wide ? Math.max(1, ROOMY / (area.halfW / HALF_H)) : 1;
    },
    aim(camera, { pointer }) {
      // Walks up to the gate as it opens.
      const near = clamp01((angle - ANGLE.near) / (ANGLE.open - ANGLE.near));
      eye.set(
        (wide ? -2.5 : -2.6) + pointer.x * 0.6,
        2.7 + pointer.y * 0.3,
        (wide ? 17 * back : 18.5) - near * 7
      );
      camera.position.copy(eye);
      camera.lookAt(
        wide ? near * 2.5 : 0,
        FLOOR + (wide ? 4.3 : 4.5) - near * 0.8,
        0
      );
      camera.updateMatrixWorld();
      view = camera;
    },
    update({ t, dt, age }) {
      clock += dt;
      const target =
        age < 0.7 ? 0 : ANGLE[getDoor()] + Math.sin(t * 0.8) * 0.035;
      angle += (target - angle) * (1 - Math.exp(-3.2 * dt));
      if (age > 90) angle = target;
      const power = clamp01(angle / ANGLE.ajar) * (0.8 + angle * 0.25);

      doors.forEach(({ side, hinge, glass }) => {
        hinge.rotation.y = side * angle;
        for (let i = 0; i < HALF * TALL; i++) {
          const column = i % HALF;
          const row = Math.floor(i / HALF);
          block.x = -side * (column + 0.5);
          block.y = row + 1;
          block.z = 0;
          const cat = isCat(side < 0 ? column - HALF : HALF - 1 - column, row);
          const wave = Math.exp(-(((row - ((t * 7) % 30)) / 1.6) ** 2));
          const twinkle = hash(
            i * 1.3 + side + Math.floor(t * 0.5 + hash(i) * 9)
          );
          block.color.set(cat ? "#f1f4ff" : GREEN);
          block.glow = cat
            ? 0.62 + twinkle * 0.3
            : 0.06 + (twinkle > 0.86 ? 0.3 : 0) + wave * 0.28;
          block.glow *= easeOut((age - row * 0.03) / 0.6);
          glass.set(i, block);
        }
        glass.commit();
      });

      wall.forEach((cell, i) => {
        const rise = easeOut((age - Math.abs(cell.x) * 0.02) / 0.8);
        block.x = cell.x + 0.5;
        block.y = cell.y - (1 - rise) * 20;
        block.z = cell.z;
        block.h = cell.h;
        // Nothing behind the words beside it.
        block.size = wide && cell.x < -HALF - 3 ? 0 : 1;
        block.color.set(GREEN);
        const lit = hash(i * 2.7 + Math.floor(t * 0.3 + hash(i) * 12));
        const close = Math.exp(-((Math.abs(cell.x + 0.5) - HALF) ** 2) / 14);
        block.glow = 0.05 + (lit > 0.66 ? 0.5 : 0) + close * 0.35;
        stone.set(i, block);
      });
      stone.commit();
      block.h = 1;
      block.size = 1;

      light.uniforms.power.value = power;
      beam.uniforms.power.value = power;
      lamp.intensity = power * 60;

      // Treasure drifts out through the gap.
      for (let i = 0; i < LOOSE; i++) {
        const way = (t * (0.07 + hash(i) * 0.05) + hash(i * 3)) % 1;
        const spread = 0.8 + way * 9;
        // Past Bit on either side, never over his face or the words.
        const side = wide ? hash(i * 7) * 1.3 - 0.3 : hash(i * 7) * 2 - 1;
        block.x = side * spread + Math.sign(side) * way * 5;
        block.y = 1.5 + hash(i * 5) * 9 + Math.sin(t * 1.2 + i) * 0.4 + way * 3;
        block.z = -2.5 + way * 18;
        block.size =
          (0.35 + hash(i * 11) * 0.45) *
          Math.sin(Math.min(1, way * 1.02) * Math.PI) *
          clamp01(age - 1);
        if (wide) keepOffWords();
        block.color.set(TREASURE[i % TREASURE.length]);
        block.glow = 0.95;
        loose.set(i, block);
      }
      loose.commit();
      block.size = 1;

      const cheer = Math.sin(clamp01((clock - cheerAt) / 0.6) * Math.PI);
      const out = easeOut((age - 1.4) / 0.9);
      const open = getDoor() === "open";
      const wag = Math.sin(t * 8) * 0.3;
      bit.root.position.set(
        0.3,
        cheer * 1.6 + Math.abs(Math.sin(out * Math.PI * 3)) * (1 - out) * 1.4,
        -2.4 + out * 5.4
      );
      bit.root.rotation.y = -0.22;
      bit.root.visible = age > 1.1;
      bit.armR.rotation.z = open ? 2.6 : 2.4 + wag;
      bit.armL.rotation.z = open ? -2.6 : -0.12 - cheer * 2.4;
      bit.head.rotation.set(-0.08, Math.sin(t * 0.7) * 0.16, 0);
      const shut = t > 0 && t % 3.7 < 0.12;
      bit.eyes.forEach((lid) => (lid.scale.y = shut ? 0.1 : 1));
    },
  };
};
