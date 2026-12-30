import * as THREE from "three";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { TIER_COLORS } from "@/components/landing/arcade/stage/formations";
import {
  createTapeMaker,
  type Tape,
} from "@/components/landing/arcade/stage/tape";
import { FLOOR } from "@/components/landing/arcade/stage/world";
import { getStagePlayers } from "../stagePlayers";
import { createPlayer } from "./player";
import { getTierFocus, lightTier, pickTier } from "../tiers";
import type { Tier } from "@/lib/gamification/scoring";

/** How many steps each tier has, from the top down. */
const TIER_STEPS: Array<[Tier, number]> = [
  ["legend", 3],
  ["diamond", 3],
  ["platinum", 4],
  ["gold", 4],
  ["silver", 2],
  ["bronze", 1],
];
const STEPS = TIER_STEPS.flatMap(([tier, count]) =>
  Array<Tier>(count).fill(tier)
);
/** Drop from one step to the next, in blocks. */
const DROP = 1.15;
const HEIGHT = STEPS.length * DROP;
/** Seconds between two lights climbing from the bottom step to the top. */
const CLIMB = 7;

/** Where #1, #2 and #3 stand: a staircase up the left side. */
const SPOTS: Array<[x: number, z: number]> = [
  [0, 0],
  [-5, 0],
  [-10, 3],
];
/** Bit climbs the front edge, from this step to that one, hop by hop. */
const BIT_FROM = 14;
const BIT_TO = 6;
const HOP = 0.7;
const CHEER = 2.4;
const FALL = 1.1;
const SPARKS = 70;

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

/** Dark glass pillars: `glow` lights the top, `spill` runs down the sides. */
export function createPillars(count: number) {
  const geometry = new THREE.BoxGeometry(0.93, 3, 0.93);
  geometry.translate(0, -1.5, 0);
  const attribute = () =>
    new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(
      THREE.DynamicDrawUsage
    );
  const glow = attribute();
  const spill = attribute();
  geometry.setAttribute("glow", glow);
  geometry.setAttribute("spill", spill);
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.3,
    metalness: 0.2,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float glow, spill; varying float vGlow, vSpill, vTop, vDown;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vGlow = glow; vSpill = spill; vTop = step(.5, normal.y); vDown = -position.y;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vGlow, vSpill, vTop, vDown;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb *= .07;`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float side = .016 + vGlow * .3 * exp(-vDown * 2.6) + vSpill * .22 * exp(-abs(vDown - 1.15) * 2.2);
        totalEmissiveRadiance += vColor.rgb * mix(side, .055 + vGlow * 1.7, vTop)
          + vec3(1.) * vTop * vGlow * vGlow * .12;`
      );
  };
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  return { mesh, glow, spill };
}

/**
 * The leaderboard's monument: a wide stepped pyramid of dark glass pillars
 * with lit tops, after the one Kuldeep drew for the duel page. Each band is a
 * tier. The board's top three stand on it with their own faces, #1 crowned in
 * a square halo, while Bit keeps climbing towards them and a ticker with the
 * best scores runs around it. Point at a band and the whole tier lights up,
 * here and in the hero's tier buttons; click it to see only that tier.
 */
export const createPyramid: CreateProp = ({ random, onClick }) => {
  const root = new THREE.Group();
  const object = new THREE.Group();
  root.add(object);

  // Only each step's outer ring: nothing behind it is ever seen.
  const cells: Array<{ x: number; z: number; step: number }> = [];
  STEPS.forEach((_, step) => {
    for (let x = -step; x <= step; x++)
      for (let z = -step; z <= step; z++)
        if (Math.max(Math.abs(x), Math.abs(z)) === step)
          cells.push({ x, z, step });
  });
  const index = new Map(cells.map(({ x, z }, i) => [`${x},${z}`, i]));
  const pillars = createPillars(cells.length);
  const color = new THREE.Color();
  const units = cells.map(({ x, z, step }, i) => {
    pillars.mesh.setColorAt(i, color.set(TIER_COLORS[STEPS[step]]));
    const outX = Math.abs(x) === step ? Math.sign(x) : 0;
    const outZ = Math.abs(z) === step ? Math.sign(z) : 0;
    return {
      x,
      z,
      step,
      tier: STEPS[step],
      // The champion's platform, the top two steps, is level.
      y: HEIGHT - Math.max(1, step) * DROP + (step > 1 ? random() * 0.16 : 0),
      /** The pillar at its foot, whose light falls on its side. */
      foot: index.get(`${x + outX},${z + outZ}`) ?? i,
      /** How often it's lit: nearly always at the top, seldom at the base. */
      share: 0.74 - (step / STEPS.length) * 0.58,
      delay: (1 - step / STEPS.length) * 1.2 + random() * 0.3,
      phase: random() * 90,
      glow: 0,
      lift: 0,
    };
  });
  object.add(pillars.mesh);
  // Set by hand: three.js would measure it once, before the pillars land.
  pillars.mesh.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(0, HEIGHT / 2, 0),
    STEPS.length * 1.6
  );

  const bit = createBit(random);
  const bitScale = 4.6 / BIT_HEIGHT;
  object.add(bit.root);

  const halo = new THREE.Group();
  const haloLight = new THREE.Color("#fff1d8");
  const haloMaterial = new THREE.MeshBasicMaterial();
  const HALO = 3.4;
  for (let side = 0; side < 4; side++) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(HALO * 2 + 0.13, 0.13, 0.13),
      haloMaterial
    );
    const turn = (side * Math.PI) / 2;
    bar.position.set(Math.sin(turn) * HALO, 0, Math.cos(turn) * HALO);
    bar.rotation.y = turn;
    halo.add(bar);
  }
  object.add(halo);

  // Blocks that burst from the top when a light arrives there.
  const sparks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.42, 0.42, 0.42),
    new THREE.MeshBasicMaterial(),
    SPARKS
  );
  sparks.frustumCulled = false;
  const colors = Object.values(TIER_COLORS);
  const flights = Array.from({ length: SPARKS }, (_, i) => {
    sparks.setColorAt(i, color.set(colors[i % colors.length]));
    const angle = random() * Math.PI * 2;
    const out = 3 + random() * 7;
    return new THREE.Vector3(
      Math.cos(angle) * out,
      9 + random() * 9,
      Math.sin(angle) * out
    );
  });
  object.add(sparks);

  const font =
    getComputedStyle(document.body).getPropertyValue("--font-game").trim() ||
    "monospace";
  const tapes = createTapeMaker(font, 8);
  let players: ReturnType<typeof createPlayer>[] = [];
  let ticker: Tape | null = null;
  let shown = getStagePlayers();
  let arrived = 0;

  /** The ticker follows world coordinates, so it's remade with the layout. */
  const makeTicker = () => {
    ticker?.geometry.dispose();
    ticker?.material.dispose();
    ticker?.removeFromParent();
    ticker = null;
    if (!shown.length) return;
    const { x, z } = object.position;
    const scale = object.scale.x;
    const radius = 13.4 * scale;
    const middle = FLOOR + HEIGHT * 0.42 * scale;
    const points = Array.from({ length: 41 }, (_, i) => {
      // It starts and ends behind the pyramid.
      const angle = Math.PI / 2 + (i / 40) * Math.PI * 2;
      return [
        x + Math.cos(angle) * -radius,
        middle + Math.sin(angle + 0.6) * 1.5 * scale,
        z - Math.sin(angle) * radius,
      ] as [number, number, number];
    });
    ticker = tapes.make({
      points,
      width: (wide ? 2.5 : 2.9) * scale,
      text: shown
        .map((p, i) => `#${i + 1} ${p.username.toUpperCase()} ${p.value}   `)
        .join(""),
      background: "#ff3d6e",
      ink: "#05060c",
      speed: wide ? 0.7 : 0.5,
      wave: 0,
    });
    ticker.material.uniforms.base.value = 0.95;
    root.add(ticker);
  };
  const seat = () => {
    players.forEach((player) => player.dispose());
    players = shown.slice(0, 3).map((player, i) => {
      const figure = createPlayer(player, i + 1, font);
      object.add(figure.root);
      return figure;
    });
    makeTicker();
  };

  let view: THREE.PerspectiveCamera | null = null;
  let wide = true;
  let hopAt = -9;
  let clock = 0;
  let climbs = 0;

  const raycaster = new THREE.Raycaster();
  const spot = new THREE.Vector2();
  /** The pillar under a point on the canvas. */
  const pillarAt = (x: number, y: number) => {
    if (!view) return null;
    raycaster.setFromCamera(spot.set(x, y), view);
    const [hit] = raycaster.intersectObject(pillars.mesh);
    return hit?.instanceId === undefined ? null : units[hit.instanceId];
  };
  onClick((x, y) => {
    hopAt = clock;
    const pillar = pillarAt(x, y);
    if (pillar) pickTier(pillar.tier);
  });
  const lastPointer = new THREE.Vector2();
  let under: (typeof units)[number] | null = null;

  const matrix = new THREE.Matrix4();
  const target = new THREE.Vector3();
  const topOf = (x: number, z: number) => {
    const pillar = units[index.get(`${x},${z}`) ?? 0];
    return pillar.y + pillar.lift;
  };

  return {
    object: root,
    haze: ["#1c2f80", "#2a1660"],
    layout(area) {
      wide = area.wide;
      const scale = wide ? 0.45 : 0.38;
      object.scale.setScalar(scale);
      object.position.set(wide ? area.halfW * 1.08 : 0, FLOOR, 0);
      makeTicker();
    },
    aim(camera, { pointer }) {
      view = camera;
      camera.position.set(pointer.x * 0.5, 11 + pointer.y * 0.4, 24);
      camera.lookAt(target.set(0, 1.6, 0));
    },
    update({ t, dt, age, pointer }) {
      clock += dt;
      object.rotation.y = 0.66 + Math.sin(t * 0.16) * 0.16 + pointer.x * 0.1;
      // Only when the pointer moves: a finger leaves no pointer behind.
      if (lastPointer.distanceTo(pointer as THREE.Vector2) > 0.002) {
        lastPointer.copy(pointer);
        under = pillarAt(pointer.x, pointer.y);
        lightTier(under?.tier ?? null);
      }
      const focus = getTierFocus();
      const lit = focus.lit ?? focus.picked;
      const ease = 1 - Math.exp(-7 * dt);
      const front = STEPS.length + 2 - (t % CLIMB) * 5.2;
      if (age > 4 && front < 0 && climbs !== Math.floor(t / CLIMB)) {
        climbs = Math.floor(t / CLIMB);
        hopAt = clock;
      }

      units.forEach((u, i) => {
        const beat = Math.floor(t * 0.22 + u.phase);
        const on = u.step < 2 || hash(beat + i * 3.7) < u.share;
        const climb = t > 0 ? Math.exp(-((u.step - front) ** 2) / 1.4) : 0;
        const near =
          under && lit
            ? Math.exp(-((u.x - under.x) ** 2 + (u.z - under.z) ** 2) / 5)
            : 0;
        const started = age > u.delay + 0.7;
        let glow = started && on ? 0.8 : 0;
        if (lit) glow = u.tier === lit ? 0.9 : glow * 0.12;
        else glow = Math.max(glow, climb);
        u.glow += (glow + near * 0.5 - u.glow) * ease;
        const lift = near * 0.75 + (lit ? 0 : climb * 0.22);
        u.lift += (lift - u.lift) * ease;
        const rise = easeOut(clamp01((age - u.delay) / 0.8));
        matrix.makeTranslation(u.x, u.y + u.lift - (1 - rise) * 6, u.z);
        pillars.mesh.setMatrixAt(i, matrix);
        pillars.glow.setX(i, u.glow);
      });
      units.forEach((u, i) => pillars.spill.setX(i, units[u.foot].glow));
      pillars.mesh.instanceMatrix.needsUpdate = true;
      pillars.glow.needsUpdate = true;
      pillars.spill.needsUpdate = true;

      const summit = HEIGHT - DROP;
      const cheer = Math.sin(clamp01((clock - hopAt) / 0.7) * Math.PI);
      const facing = -object.rotation.y - (wide ? 0.24 : 0);

      if (getStagePlayers() !== shown || (shown.length && !players.length)) {
        shown = getStagePlayers();
        arrived = Math.max(age, 1.5);
        seat();
      }
      const scale = wide ? 1 : 1.25;
      players.forEach((player, i) => {
        const landed = easeOut(clamp01((age - arrived - i * 0.25) / 0.6));
        const [x, z] = SPOTS[i];
        player.root.visible = landed > 0;
        player.root.scale.setScalar(scale * (i ? 0.92 : 1.12));
        player.root.position.set(x, topOf(x, z) + (1 - landed) * 14, z);
        player.update(t, facing, wide ? 1.45 : 1.9, cheer);
      });

      if (ticker) {
        const u = ticker.material.uniforms;
        ticker.userData.travel += t > 0 ? dt * ticker.userData.speed : 0;
        u.offset.value = ticker.userData.travel;
        u.time.value = t;
        u.to.value = easeOut(clamp01((age - arrived - 0.5) / 1.4));
      }

      // Bit: up the front edge, a cheer near the top, then all the way down.
      const hops = BIT_FROM - BIT_TO;
      const lap = t > 0 ? t % (hops * HOP + CHEER + FALL) : hops * HOP;
      const step = Math.min(hops, Math.floor(lap / HOP));
      const f = step < hops ? clamp01(((lap / HOP) % 1) / 0.55) : 0;
      const falling = clamp01((lap - hops * HOP - CHEER) / FALL);
      const resting = step === hops && falling === 0;
      const here = BIT_FROM - step;
      const from = topOf(-here, here);
      if (falling > 0) {
        const r = BIT_TO + (BIT_FROM - BIT_TO) * falling;
        const end = topOf(-BIT_FROM, BIT_FROM);
        const y = from + (end - from) * falling * falling;
        bit.root.position.set(-r, y + Math.sin(falling * Math.PI) * 4, r);
      } else {
        const next = step < hops ? topOf(1 - here, here - 1) : from;
        bit.root.position.set(
          -here + f,
          from + (next - from) * f + Math.sin(f * Math.PI) * 1.4,
          here - f
        );
      }
      const wave = resting ? Math.sin(t * 9) * 0.35 : 0;
      const up = Math.sin(f * Math.PI);
      const born = clamp01((age - 1.4) / 0.4);
      bit.root.scale.setScalar(bitScale * scale * born || 0.001);
      // He looks back at the visitor on every third step.
      const away = !resting && falling === 0 && step % 3 !== 2;
      bit.root.rotation.y +=
        (facing + (away ? 2.7 : 0) - bit.root.rotation.y) *
        (t > 0 ? 1 - Math.exp(-10 * dt) : 1);
      bit.body.rotation.x = falling * Math.PI * 2;
      const raised = resting ? 2.7 : falling ? 2.4 : 0.1 + up * 1.7;
      bit.armL.rotation.z = -raised + wave;
      bit.armR.rotation.z = raised + wave;
      bit.legL.rotation.x = -up * 0.9;
      bit.legR.rotation.x = up * 0.6;
      const shut = t > 0 && t % 3.7 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));

      const open = easeOut(clamp01((age - 2) / 0.5));
      halo.position.y = summit + 0.7 + Math.sin(t * 0.9) * 0.35;
      halo.scale.setScalar(open || 0.001);
      haloMaterial.color.copy(haloLight).multiplyScalar(2.2 + cheer * 2);

      const flown = clock - hopAt;
      sparks.visible = flown < 1.8;
      if (sparks.visible) {
        flights.forEach((v, i) => {
          const size = Math.max(0.001, 1 - flown / 1.8);
          matrix.makeScale(size, size, size);
          matrix.setPosition(
            v.x * flown,
            summit + 4 + v.y * flown - 13 * flown * flown,
            v.z * flown
          );
          sparks.setMatrixAt(i, matrix);
        });
        sparks.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      players.forEach((player) => player.dispose());
      tapes.dispose();
    },
  };
};
