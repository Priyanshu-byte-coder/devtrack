import * as THREE from "three";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { createBlocks, FLOOR } from "@/components/landing/arcade/stage/world";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { drawScreen, SCREEN_H, SCREEN_W } from "./screen";

const BLUE = "#2348ee";
const GOLD = "#ffbe2e";
const DARK = "#141a33";
const BUTTONS = ["#ff4f6d", "#2fdc6c", "#22d8ff", "#ffbe2e"];

/** Half the width; the side panels are the outermost blocks. */
const HALF = 7;
const HEIGHT = 27;
const DECK = 9;
const BACK = -6;

/** How far forward the side panel reaches at each height. */
function reach(y: number) {
  if (y === 0) return 3;
  if (y < DECK - 1) return 2;
  if (y <= DECK) return 6;
  if (y < DECK + 3) return 4;
  if (y < HEIGHT - 5) return 1;
  return 4;
}

/** How far forward the front between the panels is. */
function front(y: number) {
  if (y > DECK && y < HEIGHT - 5) return -2;
  return reach(y) - 1;
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

interface Cell {
  x: number;
  y: number;
  z: number;
  color: string;
  glow: number;
}

function cabinetCells(): Cell[] {
  const cells = new Map<string, Cell>();
  for (let y = 0; y < HEIGHT; y++)
    for (let x = -HALF; x <= HALF; x++) {
      const side = Math.abs(x) === HALF;
      const end = side ? reach(y) : front(y);
      for (let z = BACK; z <= end; z++) {
        // Gold edging down the front of both side panels.
        const edge = side && z === end;
        const screen = !side && y > DECK && y < HEIGHT - 5;
        cells.set(`${x},${y},${z}`, {
          x,
          y,
          z,
          color: edge ? GOLD : screen || y === 0 ? DARK : BLUE,
          glow: edge ? 0.55 : 0,
        });
      }
    }
  const exposed = ({ x, y, z }: Cell) =>
    [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ].some(([a, b, c]) => !cells.has(`${x + a},${y + b},${z + c}`));
  return [...cells.values()].filter(exposed);
}

function canvasTexture(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, ctx: canvas.getContext("2d")! };
}

/**
 * The dashboard's machine: a big arcade cabinet that builds itself from the
 * floor up and switches on, with Bit at the controls and the player's own
 * streak, score and tier on its screen. A click makes him jump and scores.
 */
export const createCabinet: CreateProp = ({ random, onClick }) => {
  const object = new THREE.Group();
  const machine = new THREE.Group();
  object.add(machine);
  const font =
    getComputedStyle(document.body).getPropertyValue("--font-game") ||
    "monospace";

  const cells = cabinetCells();
  const blocks = createBlocks(cells.length);
  const color = new THREE.Color();
  const units = cells.map((cell, i) => {
    blocks.mesh.setColorAt(
      i,
      color.set(cell.color).multiplyScalar(0.88 + random() * 0.18)
    );
    return { ...cell, delay: (cell.y / HEIGHT) * 0.9 + random() * 0.3 };
  });
  machine.add(blocks.mesh);

  const screen = canvasTexture(SCREEN_W, SCREEN_H);
  const screenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(12.6, 10.6),
    new THREE.MeshBasicMaterial({ map: screen.texture })
  );
  screenMesh.position.set(0, DECK + 6.6, -1.42);
  machine.add(screenMesh);

  const sign = canvasTexture(512, 170);
  sign.ctx.fillStyle = GOLD;
  sign.ctx.fillRect(0, 0, 512, 170);
  sign.ctx.fillStyle = "#0a0f22";
  sign.ctx.textAlign = "center";
  sign.ctx.font = `400 146px ${font}`;
  sign.ctx.fillText("DEVTRACK", 256, 130);
  const signMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(12.8, 4.2),
    new THREE.MeshBasicMaterial({ map: sign.texture })
  );
  signMesh.position.set(0, HEIGHT - 3, 3.56);
  machine.add(signMesh);

  const stick = new THREE.Group();
  const stickParts = createBlocks(5);
  const place = new THREE.Matrix4();
  for (let i = 0; i < 5; i++) {
    const ball = i > 2;
    place.makeScale(ball ? 1.7 : 0.7, ball ? 0.85 : 1, ball ? 1.7 : 0.7);
    place.setPosition(0, ball ? 2.4 + (i - 3) * 0.8 : i * 0.9, 0);
    stickParts.mesh.setMatrixAt(i, place);
    stickParts.mesh.setColorAt(i, color.set(ball ? "#ff4f6d" : "#c9d2e4"));
    stickParts.glow.setX(i, ball ? 0.35 : 0);
  }
  stick.add(stickParts.mesh);
  stick.position.set(-3.6, DECK + 0.7, 3.2);
  machine.add(stick);

  const buttons = createBlocks(BUTTONS.length);
  BUTTONS.forEach((hex, i) => buttons.mesh.setColorAt(i, color.set(hex)));
  machine.add(buttons.mesh);

  // A crate, so he can reach.
  const crate = createBlocks(5 * 5 * 3);
  for (let i = 0; i < 75; i++) {
    const [x, y, z] = [i % 5, Math.floor(i / 25), Math.floor(i / 5) % 5];
    crate.mesh.setMatrixAt(i, place.makeTranslation(x - 2, y + 0.5, z - 2));
    const rim = y !== 1 || x % 4 === 0 || z % 4 === 0;
    crate.mesh.setColorAt(
      i,
      color
        .set(rim ? "#ff7a2b" : "#a63f0c")
        .multiplyScalar(0.9 + random() * 0.15)
    );
  }
  crate.mesh.position.set(-8.6, 0, 9.5);
  machine.add(crate.mesh);

  const bit = createBit(random);
  machine.add(bit.root);

  let clock = 0;
  let hopAt = -9;
  let beat = -1;
  onClick(() => (hopAt = clock));

  /** Seconds until the last block has dropped into place. */
  const settledAt = Math.max(...units.map((u) => u.delay)) + 0.6;
  let settled = false;

  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const size = new THREE.Vector3();

  return {
    object,
    haze: ["#1b2f9e", "#4a2a08"],
    layout(area) {
      const scale = Math.min(area.width / 27, area.height / 30);
      object.scale.setScalar(scale);
      object.position.set(area.x + scale * 2.4, FLOOR + scale * 0.6, 0);
      object.rotation.x = 0.1;
    },
    update({ t, dt, age, pointer }) {
      clock += dt;
      machine.rotation.y = -0.42 + pointer.x * 0.22 + Math.sin(t * 0.35) * 0.05;
      const since = clock - hopAt;
      const hop = Math.sin(clamp01(since / 0.55) * Math.PI);

      units.forEach((u, i) => {
        if (u.glow) {
          // The gold edging chases upwards, faster after a hit.
          const chase = Math.max(0, Math.sin(u.y * 0.5 - t * 2.4)) ** 6;
          blocks.glow.setX(i, u.glow + chase * 0.7 + hop);
        }
        if (settled) return;
        const rise = easeOut(clamp01((age - u.delay) / 0.6));
        position.set(u.x, u.y + 0.5 + (1 - rise) * 10, u.z);
        blocks.mesh.setMatrixAt(
          i,
          matrix.compose(position, rotation, size.setScalar(0.96 * rise))
        );
      });
      blocks.mesh.instanceMatrix.needsUpdate = !settled;
      settled = age > settledAt;
      blocks.glow.needsUpdate = true;

      // Switches on like an old tube: a line, then the picture.
      const on = clamp01((age - 1.3) / 0.35);
      screenMesh.scale.set(1, Math.max(0.001, on ** 3), 1);
      signMesh.visible =
        age > 1.1 && (age > 1.7 || Math.floor(age * 14) % 2 > 0);
      const nextBeat = Math.floor(t * 12);
      if (nextBeat !== beat) {
        beat = nextBeat;
        drawScreen(screen.ctx, font, beat);
        screen.texture.needsUpdate = true;
      }
      screenMesh.material.color.setScalar(1 + hop * 0.8);

      // He hits a button about twice a second.
      const tap = t
        ? Math.max(0, Math.sin(t * 7.5)) * (t % 5 < 3.6 ? 1 : 0)
        : 0;
      const pressed = Math.floor((t * 7.5) / (Math.PI * 2)) % BUTTONS.length;
      BUTTONS.forEach((_, i) => {
        const down = i === pressed ? tap : 0;
        position.set(0.6 + i * 1.6, DECK + 1 - down * 0.35, 3 + (i % 2) * 1.2);
        size.set(1.25, 0.8, 1.25);
        buttons.mesh.setMatrixAt(i, matrix.compose(position, rotation, size));
        buttons.glow.setX(i, 0.35 + down * 1.4 + hop);
      });
      buttons.mesh.instanceMatrix.needsUpdate = true;
      buttons.glow.needsUpdate = true;
      const lean = Math.sin(t * 2.1) * 0.22 + pointer.x * 0.2;
      stick.rotation.set(pointer.y * -0.2, 0, -lean);

      const landed = easeOut(clamp01((age - 1.5) / 0.6));
      bit.root.scale.setScalar((14.5 / BIT_HEIGHT) * Math.min(1, landed * 4));
      bit.root.position.set(-8.6, 3 + (1 - landed) * 14 + hop * 4, 9.5);
      bit.root.rotation.y = 0.95;
      bit.body.rotation.z = lean * 0.35;
      bit.armR.rotation.set(-1.25 + tap * 0.3 - hop * 1.7, 0, 0.1);
      bit.armL.rotation.set(-1.35 - hop * 1.6, 0, 0.35 + lean * 0.4);
      // Mostly at the game, now and then at you.
      const glance = t % 6 > 4.4 ? -0.8 : 0.35;
      bit.head.rotation.y +=
        (glance - bit.head.rotation.y) * (1 - Math.exp(-9 * dt));
      bit.head.rotation.x = -0.06 + Math.sin(t * 4.2) * 0.03;
      const shut = t > 0 && t % 3.7 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    },
    dispose() {
      screen.texture.dispose();
      sign.texture.dispose();
    },
  };
};
