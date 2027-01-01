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
import { getSaid } from "./said";

/** Blocks. Two lines of the game font, whose capitals are 10 pixels high. */
const WIDTH = 62;
const HEIGHT = 32;
const LINE = 13;
const MARGIN = 4;
/** Font size at which one of its pixels is one block. */
const EM = 1000 / 53.6;
/** Each block is read from this many canvas pixels, for clean edges. */
const FINE = 4;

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

/** Turns text into lit blocks: the last two lines of it, in any script. */
function createPrinter(fontFamily: string) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * FINE;
  canvas.height = HEIGHT * FINE;
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  const font = `${EM * FINE}px ${fontFamily}`;
  const room = (WIDTH - MARGIN * 2) * FINE;

  return (text: string) => {
    pen.font = font;
    pen.fillStyle = "#fff";
    const fits = (line: string) => pen.measureText(line).width <= room;
    const lines = [""];
    for (const word of text.slice(-80).split(/(?<=\s)/)) {
      const last = lines.length - 1;
      if (fits(lines[last] + word.trimEnd())) lines[last] += word;
      else if (fits(word.trimEnd())) lines.push(word);
      else
        // A word longer than the bubble breaks where it has to.
        for (const letter of word) {
          if (fits(lines[lines.length - 1] + letter))
            lines[lines.length - 1] += letter;
          else lines.push(letter);
        }
      if (word.endsWith("\n")) lines.push("");
    }
    pen.clearRect(0, 0, canvas.width, canvas.height);
    lines.slice(-2).forEach((line, i) => {
      pen.fillText(line, MARGIN * FINE, (MARGIN + 11 + i * LINE) * FINE);
    });
    const { data } = pen.getImageData(0, 0, canvas.width, canvas.height);
    return (x: number, row: number) =>
      data[
        ((row * FINE + FINE / 2) * canvas.width + x * FINE + FINE / 2) * 4 + 3
      ] > 110;
  };
}

const heart = (x: number, row: number) =>
  HEART[Math.floor((row - 5) / 2)]?.[Math.floor((x - 18) / 2)] === "#";

/**
 * A speech bubble as big as a billboard. Everything typed into the form
 * lights up in it, and when the message is sent it shows a heart.
 */
export const createBubble: CreateProp = ({ canvas, random, onClick }) => {
  const object = new THREE.Group();
  const block = newBlock();
  const print = createPrinter(
    getComputedStyle(canvas).getPropertyValue("--font-game").trim() ||
      "monospace"
  );

  // The bubble's shape: stepped corners and a tail pointing at Bit.
  const cells: Array<{ x: number; row: number; edge: boolean }> = [];
  const inside = (x: number, row: number) => {
    if (row >= HEIGHT) return x >= 8 && x < 16 - (row - HEIGHT) * 1.2;
    const side = Math.min(x, WIDTH - 1 - x);
    const end = Math.min(row, HEIGHT - 1 - row);
    return side >= 0 && end >= 0 && side + end >= 3;
  };
  for (let row = 0; row < HEIGHT + 7; row++)
    for (let x = 0; x < WIDTH; x++) {
      if (!inside(x, row)) continue;
      const edge = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([a, b]) => !inside(x + a, row + b));
      cells.push({ x, row, edge });
    }
  const lit = new Float32Array(cells.length);
  const bubble = new THREE.Group();
  const glass = createGlass(cells.length, 0);
  bubble.add(glass.mesh);
  // By day the sky would shine through the gaps between the blocks.
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(WIDTH - 3, HEIGHT - 3),
    new THREE.MeshBasicMaterial({ color: "#2a2568" })
  );
  back.position.set((WIDTH - 1) / 2, (1 - HEIGHT) / 2, -1);
  bubble.add(back);
  object.add(bubble);

  const lamp = new THREE.PointLight("#ff5fa2", 16, 16, 1);
  lamp.position.set(0, 1, 5);
  object.add(lamp);

  const bit = createBit(random);
  object.add(bit.root);

  let clock = 0;
  let shown = "";
  let sent = getSaid().sent;
  let sentAt = -99;
  let typedAt = -99;
  let cheerAt = -99;
  let on = print("");
  let side = 0;
  let wide = true;
  onClick(() => (cheerAt = clock));

  return {
    object,
    haze: ["#5a1140", "#132a6b"],
    layout(area) {
      wide = area.wide;
      side = wide ? area.halfW * 0.52 : 0;
      const size = wide ? 0.128 : 0.24;
      bubble.scale.setScalar(size);
      bubble.rotation.y = wide ? -0.3 : -0.16;
      bubble.position.set(
        wide ? -3.6 : -4.6,
        FLOOR + (wide ? 8.7 : 9.6),
        wide ? -0.6 : -1.5
      );
      bit.root.scale.setScalar((wide ? 3.9 : 6.2) / BIT_HEIGHT);
      bit.root.position.set(wide ? -2.9 : -6.7, FLOOR, wide ? 1.2 : 0.5);
    },
    aim(camera, { pointer }) {
      camera.position.set(
        -side + pointer.x * 0.7,
        2.2 + pointer.y * 0.4,
        wide ? 17.5 : 19
      );
      camera.lookAt(-side, FLOOR + 4.6, 0);
    },
    update({ t, dt, age }) {
      clock += dt;
      const said = getSaid();
      if (said.sent !== sent) {
        sent = said.sent;
        sentAt = clock;
      }
      if (said.text !== shown) {
        shown = said.text;
        typedAt = clock;
        on = print(shown);
      }
      const hearted = clock - sentAt < 5;
      back.visible = document.documentElement.dataset.theme === "light";

      cells.forEach((cell, i) => {
        const { x, row, edge } = cell;
        const dot = Math.floor((x - 16) / 11);
        const waiting =
          !shown &&
          x >= 16 &&
          x < 46 &&
          (x - 16) % 11 < 7 &&
          Math.abs(row - 15 + Math.max(0, Math.sin(t * 3.4 - dot * 0.8)) * 4) <
            3.5;
        const ink = hearted ? heart(x, row) : shown ? on(x, row) : waiting;
        lit[i] += ((ink ? 1 : 0) - lit[i]) * (1 - Math.exp(-14 * dt));
        const pop = lit[i];
        const wave = Math.sin(t * 1.3 - x * 0.12 - row * 0.09) * 0.4;
        block.x = x;
        block.y = -row;
        block.z = wave + pop * 1.1 + (edge ? 0.8 : 0);
        block.size = easeOut((age - 0.2 - hash(i) * 0.6) / 0.5);
        if (edge) {
          block.color.set("#f1f4ff");
          block.glow = 0.95;
        } else if (pop > 0.04) {
          block.color.set(
            hearted
              ? "#ff4f6d"
              : shown && row >= MARGIN + LINE
                ? "#ffbe2e"
                : "#22d8ff"
          );
          block.glow = pop;
        } else {
          block.color.set("#4b4fd8");
          block.glow = 0.1 + hash(i * 3.3) * 0.12;
        }
        glass.set(i, block);
      });
      glass.commit();

      const cheer = Math.max(
        clamp01(1 - (clock - sentAt) / 2.4),
        clamp01(1 - (clock - cheerAt) / 0.8)
      );
      const listening = clamp01(1 - (clock - typedAt) / 1.2);
      bit.root.position.y =
        FLOOR + Math.abs(Math.sin(clock * 8)) * Math.min(1, cheer * 2) * 0.9;
      bit.root.rotation.y = 0.35;
      // A hand to his ear while you type.
      bit.armR.rotation.z = 0.12 + listening * 2.5 + cheer * 2.4;
      bit.armL.rotation.z = -0.12 - cheer * 2.6;
      bit.head.rotation.set(
        -0.1 + Math.abs(Math.sin(t * 5)) * listening * 0.14,
        0.2 + Math.sin(t * 0.7) * 0.12,
        listening * 0.12
      );
      const shut = t > 0 && t % 3.7 < 0.12;
      bit.eyes.forEach((lid) => (lid.scale.y = shut ? 0.1 : 1));
    },
  };
};
