import * as THREE from "three";
import { bitIsOut, hostBit } from "@/components/buddy/flight";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import {
  createTapeMaker,
  type Tape,
} from "@/components/landing/arcade/stage/tape";
import { FLOOR } from "@/components/landing/arcade/stage/world";
import { createPlayer } from "@/components/leaderboard/stage/player";
import { createTags } from "@/components/leaderboard/stage/tags";
import { createPillars } from "@/components/leaderboard/stage/pyramid";
import type { StagePlayer } from "@/components/leaderboard/stagePlayers";
import { FLAG_ICONS } from "@/components/pixel/top-icons";
import type { TopCountry, TopLanguage } from "@/lib/top-developers";
import { flagColors } from "../flags";
import { LANGUAGE_LOOKS } from "../glyphs";
import { sightOf } from "./sight";

export type MonumentData = {
  /** The list's best, most followed first. The top three stand on it. */
  players: StagePlayer[];
} & (
  | { kind: "language"; slug: TopLanguage["slug"] }
  | { kind: "country"; slug: TopCountry["slug"] }
);

/** Terraces around the summit, and the drop from one to the next. */
const RINGS = 7;
const DROP = 0.75;
/** Bit's speed on his laps, in blocks a second. */
const PACE = 5;
const MEDALS = ["#ffc52e", "#cdd8ee", "#f0883e"];
/** Where the champions stand on the summit, from its back left corner. */
const SPOTS: Record<MonumentData["kind"], Array<[number, number]>> = {
  language: [
    [0.72, 0],
    [0, 0.55],
    [0.62, 0.9],
  ],
  country: [
    [0.6, 0.12],
    [0.12, 0.5],
    [0.9, 0.62],
  ],
};

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

/** The summit's pixels, drawn deeper than wide: it's seen from above. */
function readSummit(data: MonumentData) {
  if (data.kind === "country") {
    const { rows, palette } = FLAG_ICONS[data.slug];
    return {
      width: rows[0].length * 2,
      depth: rows.length * 3,
      pixel: (x: number, z: number) =>
        (palette as Record<string, string>)[
          rows[Math.floor(z / 3)]?.[Math.floor(x / 2)]
        ],
    };
  }
  const { glyph, color } = LANGUAGE_LOOKS[data.slug];
  const across = Math.min(4, Math.max(3, Math.round(34 / glyph[0].length)));
  const deep = Math.min(5, Math.round(34 / glyph.length));
  return {
    width: glyph[0].length * across,
    depth: glyph.length * deep,
    pixel: (x: number, z: number) => {
      const at = (cx: number, cz: number) => glyph[cz]?.[cx] === "#";
      const cx = Math.floor(x / across);
      const cz = Math.floor(z / deep);
      // Fills the inner corner of a diagonal, so its strokes join up.
      const sideX = (x + 0.5) / across - cx < 0.5 ? -1 : 1;
      const sideZ = (z + 0.5) / deep - cz < 0.5 ? -1 : 1;
      return at(cx, cz) || (at(cx + sideX, cz) && at(cx, cz + sideZ))
        ? color
        : undefined;
    },
  };
}

/**
 * A list's object: a terraced hill of dark glass pillars whose lit summit is
 * the language's own syntax, or the country's flag rippling in the wind. The
 * three most followed developers stand on it with their faces, the next ones
 * run past on a ticker, and Bit jogs laps around them. A click sends a wave
 * through the blocks.
 */
export const createMonument: CreateProp<MonumentData> = (
  { canvas, random, reduced, onClick },
  data
) => {
  const root = new THREE.Group();
  const object = new THREE.Group();
  root.add(object);

  const summit = readSummit(data);
  const isFlag = data.kind === "country";
  const tint = isFlag
    ? flagColors(data.slug)[0]
    : LANGUAGE_LOOKS[data.slug].color;

  // How far each block is from the summit's edge: out (> 0) or in (< 0).
  const lit = (x: number, z: number) =>
    x >= 0 && z >= 0 ? summit.pixel(x, z) : undefined;
  const reach = (x: number, z: number, filled: boolean) => {
    for (let r = 1; r <= RINGS; r++)
      for (let a = -r; a <= r; a++)
        if (
          !!lit(x + a, z - r) === filled ||
          !!lit(x + a, z + r) === filled ||
          !!lit(x - r, z + a) === filled ||
          !!lit(x + r, z + a) === filled
        )
          return r;
    return RINGS + 1;
  };

  const base = new THREE.Color(tint);
  const deep = new THREE.Color("#3346b8");
  const color = new THREE.Color();
  const midX = (summit.width - 1) / 2;
  const midZ = (summit.depth - 1) / 2;
  const cells: Array<{
    x: number;
    z: number;
    y: number;
    level: number;
    pixel: boolean;
    /** Brightest it gets; less for light colours, which would glare. */
    power: number;
    color: THREE.Color;
  }> = [];
  for (let x = -RINGS; x < summit.width + RINGS; x++)
    for (let z = -RINGS; z < summit.depth + RINGS; z++) {
      const pixel = lit(x, z);
      const level = pixel ? -reach(x, z, false) : reach(x, z, true);
      if (level > RINGS) continue;
      if (pixel) {
        color.set(pixel);
        const { h, s, l } = color.getHSL({ h: 0, s: 0, l: 0 });
        color.setHSL(h, s, Math.max(l, 0.16));
      } else color.copy(base).lerp(deep, clamp01(level / RINGS + 0.12));
      const light = 0.21 * color.r + 0.72 * color.g + 0.07 * color.b;
      cells.push({
        x: x - midX,
        z: z - midZ,
        level,
        pixel: !!pixel,
        y: pixel
          ? isFlag
            ? 2.2
            : 2 + Math.min(2, -level) * 0.55
          : -level * DROP + random() * 0.14,
        power: (isFlag ? 0.62 : 0.86) - light * (isFlag ? 0.38 : 0.55),
        color: color.clone(),
      });
    }

  // A medal-coloured plinth under each champion, on the summit's blocks.
  const champions = data.players.slice(0, 3);
  const ground = cells.filter((c) => c.pixel);
  const summitY = Math.max(...ground.map((c) => c.y));
  const stands = SPOTS[data.kind]
    .slice(0, champions.length)
    .map(([u, v], i) => {
      const wantX = u * (summit.width - 5) + 2 - midX;
      const wantZ = v * (summit.depth - 5) + 2 - midZ;
      const near = ground.reduce((best, cell) => {
        const cost = (c: typeof cell) =>
          Math.hypot(c.x - wantX, c.z - wantZ) + c.level * 1.5;
        return cost(cell) < cost(best) ? cell : best;
      });
      const y = summitY + [2.6, 1.7, 1][i];
      cells.forEach((cell) => {
        if (Math.abs(cell.x - near.x) > 1 || Math.abs(cell.z - near.z) > 1)
          return;
        Object.assign(cell, { y, pixel: true, power: 0.6 });
        cell.color.set(MEDALS[i]);
      });
      return near;
    });

  const pillars = createPillars(cells.length);
  // Matt: from this high up, glossy tops would mirror the light at the camera.
  Object.assign(pillars.mesh.material, { roughness: 0.85, metalness: 0 });
  const units = cells.map((cell, i) => {
    pillars.mesh.setColorAt(i, cell.color);
    return {
      ...cell,
      delay: clamp01((cell.level + 3) / (RINGS + 3)) * 0.2 + random() * 0.5,
      phase: random() * 90,
      share: cell.pixel ? 0.76 : 0.2 - cell.level * 0.012,
      glow: 0,
      top: cell.y,
    };
  });
  const index = new Map(units.map((u) => [`${u.x},${u.z}`, u]));
  object.add(pillars.mesh);

  const tags = createTags(canvas);
  const figures = champions.map((player, i) => {
    const figure = createPlayer(player, i + 1);
    object.add(figure.root);
    return { ...figure, tag: tags.add(player, String(i + 1)) };
  });
  const bit = createBit(random);
  object.add(bit.root);
  // He may still be on his way here from the list of lists (guide.ts).
  const leaveHill = hostBit({
    sight: () => view && sightOf(bit.root, view, canvas),
    // On the side of the hill that's in the picture, whatever its width.
    expect: (seconds) =>
      void (ahead = lapX * 0.45 - (performance.now() / 1000 + seconds) * PACE),
  });

  const font = getComputedStyle(document.body).getPropertyValue("--font-game");
  const tapes = createTapeMaker(font.trim() || "monospace", 8);
  let ticker: Tape | null = null;
  /** The ticker follows world coordinates, so it's remade with the layout. */
  const makeTicker = () => {
    ticker?.geometry.dispose();
    ticker?.material.dispose();
    ticker?.removeFromParent();
    if (!data.players.length) return;
    const { x, y, z } = object.position;
    const scale = object.scale.x;
    ticker = tapes.make({
      points: Array.from({ length: 41 }, (_, i) => {
        const angle = Math.PI / 2 + (i / 40) * Math.PI * 2;
        return [
          x - Math.cos(angle) * (summit.width / 2 + 9) * scale,
          y + (1.6 + Math.sin(angle + 0.5) * 1.3) * scale,
          z - Math.sin(angle) * (summit.depth / 2 + 8) * scale,
        ];
      }),
      width: 3.4 * scale,
      text: data.players
        .slice(0, 9)
        .map((p) => `#${p.rank} ${p.username.toUpperCase()} ${p.value}   `)
        .join(""),
      background: tint,
      ink: "#05060c",
      speed: 0.6,
      wave: 0,
    });
    ticker.material.uniforms.base.value = 0.95;
    root.add(ticker);
  };

  let wide = true;
  let view: THREE.PerspectiveCamera | null = null;
  let clock = 0;
  const shock = { x: 0, z: 0, at: -9 };
  const raycaster = new THREE.Raycaster();
  const spot = new THREE.Vector2();
  const plane = new THREE.Plane();
  const up = new THREE.Vector3(0, 1, 0);
  const hit = new THREE.Vector3();
  const target = new THREE.Vector3();
  const lastPointer = new THREE.Vector2();
  let near: THREE.Vector3 | null = null;
  const pointAt = (x: number, y: number) => {
    if (!view) return null;
    raycaster.setFromCamera(spot.set(x, y), view);
    plane.setFromNormalAndCoplanarPoint(up, object.position);
    const at = raycaster.ray.intersectPlane(plane, hit);
    return at && object.worldToLocal(at.clone());
  };
  onClick((x, y) => {
    const at = pointAt(x, y);
    if (at) Object.assign(shock, { x: at.x, z: at.z, at: clock });
  });

  // Bit's lap: a rectangle one terrace below the summit.
  let ahead = 0;
  /** He came on his own feet, so he doesn't grow out of the ground as well. */
  let met = false;
  const lapX = midX + 3;
  const lapZ = midZ + 3;
  const lap = 4 * (lapX + lapZ);
  const lapAt = (distance: number) => {
    let d = ((distance % lap) + lap) % lap;
    if (d < 2 * lapX) return { x: d - lapX, z: lapZ, yaw: Math.PI / 2 };
    d -= 2 * lapX;
    if (d < 2 * lapZ) return { x: lapX, z: lapZ - d, yaw: Math.PI };
    d -= 2 * lapZ;
    if (d < 2 * lapX) return { x: lapX - d, z: -lapZ, yaw: -Math.PI / 2 };
    return { x: -lapX, z: d - 2 * lapX - lapZ, yaw: 0 };
  };
  const heightAt = (x: number, z: number) =>
    index.get(`${Math.round(x + midX) - midX},${Math.round(z + midZ) - midZ}`)
      ?.top ?? -4;

  const matrix = new THREE.Matrix4();
  const first = fogColor(tint);
  return {
    object: root,
    haze: [first, first],
    layout(area) {
      wide = area.wide;
      const scale = wide
        ? Math.min(0.32, area.halfW * 0.046)
        : Math.min(0.26, (area.halfW * 3) / 46);
      object.scale.setScalar(scale);
      object.position.set(
        wide ? area.halfW * 0.96 : area.halfW * 0.08,
        FLOOR + (RINGS * DROP + 1.4) * scale,
        wide ? -1 : -0.6
      );
      makeTicker();
    },
    aim(camera, { pointer }) {
      view = camera;
      camera.position.set(pointer.x * 0.5, 15.5 + pointer.y * 0.4, 20);
      camera.lookAt(target.set(0, FLOOR + (wide ? 3 : 2.6), 0));
    },
    update({ t, dt, age, pointer }) {
      clock += dt;
      pillars.dawn.update(dt);
      object.rotation.y =
        (wide ? 0.44 : 0.3) + Math.sin(t * 0.16) * 0.07 + pointer.x * 0.08;
      if (lastPointer.distanceTo(pointer as THREE.Vector2) > 0.002) {
        lastPointer.copy(pointer);
        near = pointAt(pointer.x, pointer.y);
      }
      const ease = 1 - Math.exp(-7 * dt);
      const flown = clock - shock.at;
      const sweep = ((t * 16) % 150) - 60;
      units.forEach((u, i) => {
        const beat = Math.floor(t * 0.22 + u.phase);
        const on = hash(beat + i * 3.7) < u.share;
        const started = age > u.delay + 0.6;
        let glow = !started ? 0 : on ? u.power : u.pixel ? u.power * 0.35 : 0;
        if (t > 0)
          glow += Math.exp(-((u.x + u.z - sweep) ** 2) / 14) * u.power * 0.5;
        let lift = 0;
        if (flown < 2.4) {
          const away = Math.hypot(u.x - shock.x, u.z - shock.z) - flown * 24;
          const crest = Math.exp(-(away ** 2) / 9) * (1 - flown / 2.4);
          glow += crest * 0.7;
          lift += crest * 2;
        }
        if (near) {
          const close = Math.exp(
            -((u.x - near.x) ** 2 + (u.z - near.z) ** 2) / 7
          );
          glow += close * 0.4;
          lift += close * 0.6;
        }
        if (isFlag && u.pixel) {
          const along = (u.x + midX) / summit.width;
          lift +=
            Math.sin(u.x * 0.3 + u.z * 0.08 - t * 1.7) * (0.35 + along * 0.95);
        }
        u.glow += (glow - u.glow) * ease;
        const rise = easeOut(clamp01((age - u.delay) / 0.9));
        u.top = u.y + lift - (1 - rise) * 9;
        pillars.mesh.setMatrixAt(i, matrix.makeTranslation(u.x, u.top, u.z));
        pillars.glow.setX(i, u.glow);
      });
      pillars.mesh.instanceMatrix.needsUpdate = true;
      pillars.glow.needsUpdate = true;

      const facing = -object.rotation.y - (wide ? 0.2 : 0);
      const cheer = Math.sin(clamp01(flown / 0.7) * Math.PI);
      const size = wide ? 1.5 : 1.75;
      figures.forEach((figure, i) => {
        const landed = easeOut(clamp01((age - 1.3 - i * 0.25) / 0.6));
        const { x, z } = stands[i];
        figure.root.visible = landed > 0;
        figure.root.scale.setScalar(size * (i ? 0.88 : 1.08));
        figure.root.position.set(x, heightAt(x, z) + (1 - landed) * 16, z);
        figure.update(t, facing, cheer);
      });
      object.updateWorldMatrix(true, true);
      tags.measure();
      if (view)
        for (const { tag, root: feet, height } of figures)
          tag.follow(feet, height, view, feet.visible && age > 2.2);

      if (ticker) {
        const u = ticker.material.uniforms;
        ticker.userData.travel += t > 0 ? dt * ticker.userData.speed : 0;
        u.offset.value = ticker.userData.travel;
        u.to.value = easeOut(clamp01((age - 1.8) / 1.4));
      }

      const run = lapAt(reduced ? lapX * 0.5 : t * PACE + ahead);
      const stride = Math.sin(t * 9) * 0.8;
      const away = bitIsOut();
      met ||= away;
      const born = met ? 1 : clamp01((age - 1.4) / 0.4);
      bit.root.visible = !away;
      bit.root.scale.setScalar(
        ((wide ? 6.4 : 7.6) / BIT_HEIGHT) * born || 0.001
      );
      bit.root.position.set(
        run.x,
        heightAt(run.x, run.z) + Math.abs(Math.cos(t * 9)) * 0.4 + cheer * 3,
        run.z
      );
      bit.root.rotation.y = reduced ? facing : run.yaw;
      bit.legL.rotation.x = stride;
      bit.legR.rotation.x = -stride;
      bit.armL.rotation.set(-stride, 0, -0.12 - cheer * 2.4);
      bit.armR.rotation.set(stride, 0, 0.12 + cheer * 2.4);
      const shut = t > 0 && t % 3.7 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    },
    dispose() {
      leaveHill();
      figures.forEach((figure) => figure.dispose());
      tags.dispose();
      tapes.dispose();
    },
  };
};

/** The list's own colour, dark enough to be fog. */
const fogColor = (hex: string) =>
  `#${new THREE.Color(hex).multiplyScalar(0.35).getHexString()}`;
