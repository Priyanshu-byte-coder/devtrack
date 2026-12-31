import * as THREE from "three";
import {
  CAMERA_Z,
  HALF_H,
  type CreateProp,
  type PropArea,
} from "@/components/nd/stage/mountProp";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { createBlocks, FLOOR } from "@/components/landing/arcade/stage/world";
import { WHEEL_ROWS, type WheelArt } from "../wheelArt";

export interface WheelData {
  /** 0 to 4 per block of the rim: WHEEL_ROWS for a week, then the next. */
  levels: number[];
  color: string;
  /** Pixel art on the hub. */
  art: WheelArt;
  /** Bit runs and the wheel turns under him; otherwise both stand still. */
  running: boolean;
  /** The block pointed at or tapped, as an index into `levels`. */
  onPoint?: (index: number | null) => void;
}

/** Blocks stacked on the rim for each level. */
const STACK = [0, 1, 1, 2, 3];
/** How brightly each level is lit from inside. */
const GLOW = [0, 0, 0.12, 0.35, 0.8];
/** How far the tallest stack stands out from the rim. */
const REACH = 3.5;
/** How much of the wheel's own colour each level has, at night and by day. */
const INK = [
  [0.05, 0.3, 0.6, 1, 1],
  [0.45, 0.62, 0.8, 1, 1],
];
/** Seconds from one to the other, like the sky's (nd/stage/daylight.ts). */
const DAWN = 1.5;
const BIT_SIZE = 7.4;
const YAW = 0.56;
const TOP = Math.PI / 2;
/** Seconds until the last block has flown in. */
const LANDED = 2.5;

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/**
 * A year as a wheel: a week to a column, a block to a day, stacked higher
 * the more that day held. Bit runs on top of it, and the hub carries the
 * tier's emblem.
 */
export const createWheel: CreateProp<WheelData> = (
  { random, onClick },
  { levels, color, art, running, onPoint }
) => {
  const columns = levels.length / WHEEL_ROWS;
  const radius = columns / (Math.PI * 2);
  const hubRadius = radius - 0.55;
  const angleOf = (index: number) =>
    (Math.floor(index / WHEEL_ROWS) / columns) * Math.PI * 2;

  const object = new THREE.Group();
  const stand = new THREE.Group();
  const rim = new THREE.Group();
  stand.add(rim);
  object.add(stand);

  const lit = new THREE.Color(color);
  const dark = new THREE.Color("#0e1220");
  const tint = new THREE.Color();
  const peak = lit.clone().lerp(new THREE.Color("#ffffff"), 0.2);
  const { lerp } = THREE.MathUtils;
  const shade = (level: number, day: number) =>
    level === 4
      ? tint.copy(peak)
      : tint.copy(dark).lerp(lit, lerp(INK[0][level], INK[1][level], day));

  const cells = levels.flatMap((level, index) =>
    Array.from({ length: STACK[level] + 1 }, (_, layer) => ({
      index,
      level,
      layer,
    }))
  );
  const blocks = createBlocks(cells.length);
  const units = cells.map((cell, i) => {
    const tone = 0.88 + random() * 0.18;
    const angle = angleOf(cell.index);
    return {
      ...cell,
      tone,
      angle,
      z: (cell.index % WHEEL_ROWS) - (WHEEL_ROWS - 1) / 2,
      turn: new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 0, 1),
        angle
      ),
      delay: (cell.index / levels.length) * 1.3 + cell.layer * 0.09,
      base: GLOW[cell.level] * (cell.layer === STACK[cell.level] ? 1 : 0.35),
      phase: random() * 40,
      glow: 0,
    };
  });
  // Raycasting would otherwise measure it once, before the blocks land.
  blocks.mesh.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(),
    radius + REACH + 4
  );
  rim.add(blocks.mesh);

  // The hub doesn't turn, so its emblem stays upright.
  const hubCells: Array<[x: number, y: number, z: number, color: string]> = [];
  const h = art.px.length;
  const w = art.px[0].length;
  const reach = Math.ceil(hubRadius);
  // Art with an odd side sits on a block, art with an even one between two.
  const [ox, oy] = [(w - 1) / 2, (h - 1) / 2];
  for (let x = -reach - (ox % 1); x <= reach; x++)
    for (let y = -reach - (oy % 1); y <= reach; y++) {
      const ink = art.pal[art.px[oy - y]?.[x + ox] ?? "."];
      if (ink) hubCells.push([x, y, 1, ink]);
      else if (Math.hypot(x, y) < hubRadius) hubCells.push([x, y, 0, art.back]);
    }
  const hub = createBlocks(hubCells.length);
  const matrix = new THREE.Matrix4();
  const hubTones = hubCells.map(([x, y, z], i) => {
    hub.mesh.setMatrixAt(i, matrix.makeTranslation(x, y, z + 2.4));
    hub.glow.setX(i, z ? 0.38 : 0);
    return z ? 1 : 0.4 + random() * 0.25;
  });
  hub.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 14);
  stand.add(hub.mesh);

  /** Night's dark wheel would be a black hole in a bright sky. */
  const paint = (day: number) => {
    units.forEach((u, i) =>
      blocks.mesh.setColorAt(i, shade(u.level, day).multiplyScalar(u.tone))
    );
    hubCells.forEach(([, , z, c], i) =>
      hub.mesh.setColorAt(
        i,
        tint.set(c).multiplyScalar(hubTones[i] * (z ? 1 : lerp(1, 1.7, day)))
      )
    );
    blocks.mesh.instanceColor!.needsUpdate = true;
    hub.mesh.instanceColor!.needsUpdate = true;
  };
  const sunUp = () =>
    document.documentElement.dataset.theme === "light" ? 1 : 0;
  let day = sunUp();
  paint(day);

  const bit = createBit(random);
  const bitScale = BIT_SIZE / BIT_HEIGHT;
  stand.add(bit.root);

  let area: PropArea;
  let clock = 0;
  let jumpAt = -9;
  let speed = 0;
  let kick = 0;
  let stride = 0;
  /** Every block is in place, so only their glow still changes. */
  let landed = false;
  let ground = radius + 1;
  let pointed: number | null = null;
  let tapped: { index: number; until: number } | null = null;

  const camera = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  /** The day under a point of the canvas, or null. */
  const dayAt = (x: number, y: number) => {
    camera.set(0, 0.05, CAMERA_Z);
    ray.set(
      camera,
      new THREE.Vector3(x * area.halfW, y * HALF_H, 0).sub(camera).normalize()
    );
    const hit = ray.intersectObjects([blocks.mesh, hub.mesh], false)[0];
    return hit?.object === blocks.mesh && hit.instanceId !== undefined
      ? units[hit.instanceId].index
      : null;
  };
  onClick((x, y) => {
    const index = onPoint ? dayAt(x, y) : null;
    if (index !== null) {
      tapped = { index, until: clock + 5 };
      return;
    }
    tapped = null;
    jumpAt = clock;
    if (running) kick = 2.6;
  });

  /** How high Bit's feet are: the tallest stack under them. */
  const surface = () => {
    let layers = 0;
    const under = ((TOP - rim.rotation.z) / (Math.PI * 2)) * columns;
    for (let c = -1; c <= 2; c++) {
      const column = (((Math.round(under) + c) % columns) + columns) % columns;
      for (let row = 1; row <= 5; row++)
        layers = Math.max(layers, STACK[levels[column * WHEEL_ROWS + row]]);
    }
    return radius + 0.5 + layers;
  };

  const position = new THREE.Vector3();
  const size = new THREE.Vector3();
  const seen = { x: 0, y: 0 };

  return {
    object,
    haze: [color, "#142a66"],
    layout(next) {
      area = next;
      const across = (radius + REACH) * 2;
      const scale = Math.min(
        area.width / (across * 1.02),
        area.height / (across + BIT_SIZE)
      );
      if (area.wide) {
        // Too big for the page: it stands sunk into the floor.
        const big = scale * 1.38;
        object.scale.setScalar(big);
        const y = HALF_H * 0.84 - big * (radius + STACK[4] + BIT_SIZE);
        object.position.set(area.x + 0.5, y, 0);
      } else {
        object.scale.setScalar(scale);
        const y = FLOOR + scale * (radius + REACH - 0.6) + 0.35;
        object.position.set(area.x, y, 0);
      }
      object.rotation.x = 0.2;
    },
    update({ t, dt, age, pointer }) {
      clock += dt;
      const dawn = sunUp() - day;
      if (dawn) {
        day += THREE.MathUtils.clamp(dawn, -dt / DAWN, dt / DAWN);
        paint(day);
      }
      stand.rotation.y = YAW + pointer.x * 0.16 + Math.sin(t * 0.25) * 0.05;

      // Only once the pointer has moved: it starts at the centre.
      if (
        onPoint &&
        Math.abs(pointer.x - seen.x) + Math.abs(pointer.y - seen.y) > 0.004
      )
        pointed = dayAt(pointer.x, pointer.y);
      seen.x = pointer.x;
      seen.y = pointer.y;
      if (tapped && clock > tapped.until) tapped = null;
      const chosen = tapped?.index ?? pointed;
      onPoint?.(chosen);

      // It stops turning under a finger, so the day can be read.
      const cruise = running && t > 0 && chosen === null ? 0.3 : 0;
      speed += (cruise - speed) * (1 - Math.exp(-3 * dt));
      kick *= Math.exp(-1.6 * dt);
      const spin = speed + (chosen === null ? kick : 0);
      rim.rotation.z -= spin * dt;

      units.forEach((u, i) => {
        const land = easeOut(clamp01((age - u.delay) / 0.6));
        const twinkle =
          u.level > 1 ? Math.max(0, Math.sin(t * 0.8 + u.phase)) ** 24 : 0;
        const target = u.index === chosen ? 1.5 : u.base + twinkle * 0.5;
        u.glow += (target - u.glow) * (1 - Math.exp(-12 * dt));
        blocks.glow.setX(i, u.glow);
        if (landed) return;
        const out = radius + u.layer + (1 - land) * 7;
        position.set(Math.cos(u.angle) * out, Math.sin(u.angle) * out, u.z);
        blocks.mesh.setMatrixAt(
          i,
          matrix.compose(position, u.turn, size.setScalar(0.92 * land))
        );
      });
      blocks.mesh.instanceMatrix.needsUpdate = !landed;
      landed = age > LANDED;
      blocks.glow.needsUpdate = true;

      const drop = easeOut(clamp01((age - 1.2) / 0.6));
      const jump = Math.sin(clamp01((clock - jumpAt) / 0.7) * Math.PI);
      ground += (surface() - ground) * (1 - Math.exp(-14 * dt));
      stride += Math.min(spin, 1.2) * dt * 22;
      const run = clamp01(spin / 0.25);
      const swing = Math.sin(stride) * 0.95 * run;
      bit.root.scale.setScalar(bitScale * Math.min(1, drop * 4));
      bit.root.position.set(
        0,
        ground +
          (1 - drop) * 12 +
          jump * 3.6 +
          Math.abs(Math.cos(stride)) * 0.5 * run,
        0
      );
      // Running he faces along the wheel; standing he faces the reader.
      bit.body.rotation.y =
        (-1.05 - YAW * 0.35) * run + (-YAW + pointer.x * 0.5) * (1 - run);
      bit.body.rotation.x = 0;
      bit.legL.rotation.x = swing;
      bit.legR.rotation.x = -swing;
      bit.armL.rotation.x = -swing * 1.1;
      bit.armR.rotation.x = swing * 1.1;
      bit.armL.rotation.z = -0.1 - jump * 2.4;
      bit.armR.rotation.z = 0.1 + jump * 2.4;
      bit.head.rotation.set(
        -pointer.y * 0.2,
        0.4 * run + pointer.x * 0.2 + Math.sin(t * 0.7) * 0.12,
        0
      );
      const shut = t > 0 && t % 3.7 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    },
  };
};
