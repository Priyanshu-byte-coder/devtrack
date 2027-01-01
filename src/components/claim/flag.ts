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
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { getFlag } from "./raise";

export interface FlagData {
  login: string;
  githubId: string;
}

/** The avatar is FACE x FACE blocks, then stripes run to the flag's end. */
const FACE = 18;
const STRIPES = [
  "#ffbe2e",
  "#ff7a2b",
  "#ff4f6d",
  "#b061ff",
  "#4b86ff",
  "#22d8ff",
];
const COLUMNS = FACE + 2 + STRIPES.length * 2;
const SCALE = 0.28;
const HILL = 5;
const CONFETTI = 110;
const HEIGHT = { low: -1.5, near: 0.5, raised: 1.8 };

/** Until the picture arrives (or if it can't): a pattern made from the name. */
function pattern(login: string) {
  let seed = 7;
  for (const letter of login) seed = (seed * 31 + letter.charCodeAt(0)) % 99991;
  const ink = new THREE.Color(STRIPES[seed % STRIPES.length]);
  const paper = new THREE.Color("#1a2140");
  return Array.from({ length: FACE * FACE }, (_, i) => {
    const x = Math.floor((i % FACE) / 3);
    const y = Math.floor(i / FACE / 3);
    return hash(seed + Math.min(x, 5 - x) * 7 + y * 13) > 0.5 ? ink : paper;
  });
}

/** The player's GitHub picture, one colour per block. */
async function readAvatar(githubId: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = `https://avatars.githubusercontent.com/u/${githubId}?s=72`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = FACE;
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.imageSmoothingQuality = "high";
  // Some pictures have a clear background.
  pen.fillStyle = "#f1f4ff";
  pen.fillRect(0, 0, FACE, FACE);
  pen.drawImage(image, 0, 0, FACE, FACE);
  const { data } = pen.getImageData(0, 0, FACE, FACE);
  return Array.from({ length: FACE * FACE }, (_, i) =>
    new THREE.Color().setRGB(
      data[i * 4] / 255,
      data[i * 4 + 1] / 255,
      data[i * 4 + 2] / 255,
      THREE.SRGBColorSpace
    )
  );
}

/**
 * A flag as tall as a house with the player's own face on it, in blocks. It
 * waits half way up the pole; publishing the profile sends it to the top.
 */
export const createFlag: CreateProp<FlagData> = (
  { random, onClick },
  { login, githubId }
) => {
  const object = new THREE.Group();
  object.scale.setScalar(SCALE);
  const block = newBlock();

  let face = pattern(login);
  let faceAt = 0;
  let clock = 0;
  readAvatar(githubId)
    .then((colors) => {
      face = colors;
      faceAt = clock;
    })
    .catch(() => {});

  const cloth = createGlass(COLUMNS * FACE, 0);
  const hill = createGlass(23 * 9, 0.5);
  const confetti = createGlass(CONFETTI, 0.2);
  const pole = new THREE.Mesh(
    new THREE.BoxGeometry(1, 46, 1),
    new THREE.MeshStandardMaterial({
      color: "#dfe5ff",
      emissive: "#8fa0e8",
      emissiveIntensity: 0.12,
      roughness: 0.4,
    })
  );
  pole.position.set(0, 23, 0);
  const lamp = new THREE.PointLight("#9db4ff", 9, 16, 1);
  lamp.position.set(-2, 16, 16);
  object.add(cloth.mesh, hill.mesh, confetti.mesh, pole, lamp);

  const bit = createBit(random);
  bit.root.scale.setScalar(12 / BIT_HEIGHT);
  bit.root.position.set(-5, HILL, 1.6);
  bit.root.rotation.y = 0.3;
  object.add(bit.root);

  let height = -6;
  let raisedAt = -1;
  let cheerAt = -9;
  let wide = true;
  onClick(() => (cheerAt = clock));

  return {
    object,
    haze: ["#1c2a6e", "#4a1c5c"],
    layout(area) {
      wide = area.wide;
      object.position.set(
        wide ? area.halfW * 0.27 : -area.halfW * 0.36,
        FLOOR - (wide ? 0.4 : 0.9),
        0
      );
    },
    aim(camera, { pointer }) {
      camera.position.set(
        (wide ? -1 : -1.5) + pointer.x * 0.7,
        3 + pointer.y * 0.4,
        wide ? 18 : 20
      );
      camera.lookAt(0, FLOOR + (wide ? 4.9 : 5.1), 0);
    },
    update({ t, dt, age }) {
      clock += dt;
      const state = getFlag();
      if (state === "raised" && raisedAt < 0) raisedAt = clock;
      if (state !== "raised") raisedAt = -1;
      height += (HEIGHT[state] - height) * (1 - Math.exp(-2.6 * dt));
      if (age > 90) height = HEIGHT[state];

      const flip = (clock - faceAt) * 26;
      for (let i = 0; i < COLUMNS * FACE; i++) {
        const x = i % COLUMNS;
        const row = Math.floor(i / COLUMNS);
        const slack = x / COLUMNS;
        const phase = x * 0.34 - t * 2.6 - row * 0.05;
        const wave = Math.sin(phase);
        block.x = x + 1.1 - slack * 1.2;
        block.y =
          HILL + 10 + FACE - row + height + Math.sin(phase * 0.8) * slack;
        block.z = wave * (0.25 + slack * 2.4);
        const edge =
          x === 0 ||
          x === FACE + 1 ||
          (x <= FACE && (row === 0 || row === FACE - 1));
        if (edge && x <= FACE + 1) block.color.set("#f1f4ff");
        else if (x <= FACE) block.color.copy(face[row * FACE + x - 1]);
        else block.color.set(STRIPES[Math.floor((x - FACE - 2) / 2)]);
        // Folds facing away are darker, and the picture arrives as a wipe.
        const arriving = Math.exp(-(((x + row * 0.4 - flip) / 2) ** 2));
        block.glow =
          0.86 + Math.cos(phase) * 0.24 * (0.3 + slack) + arriving * 0.5;
        block.size = easeOut((age - 0.3 - x * 0.02) / 0.5);
        cloth.set(i, block);
      }
      cloth.commit();
      block.size = 1;

      for (let i = 0; i < 23 * 9; i++) {
        const x = (i % 23) - 11;
        const z = Math.floor(i / 23) - 4;
        const far = Math.max(Math.abs(x + 2.5) * 0.55, Math.abs(z));
        const rise = easeOut((age - far * 0.05) / 0.7);
        block.x = x;
        block.z = z;
        block.y = (HILL - Math.floor(Math.max(0, far - 2) * 1.1)) * rise;
        block.h = 14;
        block.color.set("#4b86ff");
        const lit = hash(i * 2.3 + Math.floor(t * 0.4 + hash(i) * 9));
        block.glow = 0.12 + (lit > 0.7 ? 0.55 : 0);
        block.size = block.y > 0.2 ? 1 : 0;
        hill.set(i, block);
      }
      hill.commit();
      block.h = 1;

      const party = raisedAt < 0 ? 99 : clock - raisedAt - 0.5;
      for (let i = 0; i < CONFETTI; i++) {
        const fly = party - hash(i) * 0.4;
        const live = fly > 0 && fly < 4;
        const angle = hash(i * 3) * Math.PI * 2;
        const speed = 5 + hash(i * 5) * 13;
        block.x = 2 + Math.cos(angle) * speed * Math.min(fly, 1.6);
        block.y = HILL + 14 + (12 + hash(i * 7) * 14) * fly - 11 * fly * fly;
        block.z = 5 + Math.sin(angle) * speed * 0.4 * fly;
        block.size = live ? 0.75 : 0;
        block.color.set(STRIPES[i % STRIPES.length]);
        block.glow = 1;
        confetti.set(i, block);
      }
      confetti.commit();
      block.size = 1;

      const up = state === "raised" || clock - cheerAt < 0.7;
      const hop = up ? Math.abs(Math.sin(clock * 8)) * 1.4 : 0;
      bit.root.position.y = HILL + hop;
      // One hand on the rope, the other waving.
      bit.armL.rotation.z = up ? -2.7 : -0.25 + Math.sin(t * 1.4) * 0.08;
      bit.armR.rotation.z = 2.5 + Math.sin(t * 3) * 0.12;
      bit.head.rotation.set(-0.22, 0.25 + Math.sin(t * 0.6) * 0.15, 0);
      const shut = t > 0 && t % 4.1 < 0.12;
      bit.eyes.forEach((lid) => (lid.scale.y = shut ? 0.1 : 1));
    },
  };
};
