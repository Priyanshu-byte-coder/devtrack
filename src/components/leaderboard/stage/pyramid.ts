import * as THREE from "three";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { TIER_COLORS } from "@/components/landing/arcade/stage/formations";
import {
  createTapeMaker,
  type Tape,
} from "@/components/landing/arcade/stage/tape";
import { FLOOR } from "@/components/landing/arcade/stage/world";
import { bringBuddyHome, getTrip } from "@/components/buddy/flight";
import {
  getStageCast,
  type StageCast,
  type StagePlayer,
} from "../stagePlayers";
import { createDawn } from "./dawn";
import { createFaceMaterial } from "./face";
import { createFan } from "./fan";
import { PILLAR_DEPTH, PILLAR_WIDTH, pickPillar } from "./pickPillar";
import { createPlayer } from "./player";
import { createTags, type Tag } from "./tags";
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
/** Bit climbs the front edge once, from this step to that one, hop by hop. */
const BIT_FROM = 13;
const BIT_TO = 5;
const HOP = 0.5;
/** Seconds: when he sets off, and how long he cheers before he jumps off. */
const SET_OFF = 1.6;
const CHEER = 1.3;
/** Cells between two faces in the crowd. */
const ELBOW_ROOM = 3.2;
const SPARKS = 70;

type Fan = ReturnType<typeof createFan> & {
  tag: Tag;
  x: number;
  z: number;
  /** The pillar they stand on. */
  cell: [x: number, z: number];
  /** The visitor, or whoever they looked up. */
  big: boolean;
  since: number;
  phase: number;
};

/** Kept free in every tier for the visitor. */
function guestSpot(tier: Tier): [x: number, z: number] {
  // Near the top, #1 and #2 have the left side; lower down Bit has the right.
  if (tier === "legend") return [2, 2];
  if (tier === "diamond") return [0, 4];
  const step = STEPS.lastIndexOf(tier) - (tier === "bronze" ? 0 : 1);
  return [-step, Math.round(step * 0.55)];
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

/** Dark glass pillars: `glow` lights the top, `spill` runs down the sides. */
export function createPillars(count: number) {
  const geometry = new THREE.BoxGeometry(
    PILLAR_WIDTH,
    PILLAR_DEPTH,
    PILLAR_WIDTH
  );
  geometry.translate(0, -PILLAR_DEPTH / 2, 0);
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
  const dawn = createDawn();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.day = dawn.day;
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
        uniform float day; varying float vGlow, vSpill, vTop, vDown;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb *= mix(.07, .34, day);`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float side = .016 + vGlow * .3 * exp(-max(vDown, 0.) * 2.6) + vSpill * .22 * exp(-abs(vDown - 1.15) * 2.2);
        totalEmissiveRadiance += vColor.rgb * mix(side, .055 + vGlow * 1.7, vTop)
          + vec3(1.) * vTop * vGlow * vGlow * .12;`
      );
  };
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  return { mesh, glow, spill, dawn };
}

/**
 * The leaderboard's monument: a wide stepped pyramid of dark glass pillars
 * with lit tops, after the one Kuldeep drew for the duel page. Each band is a
 * tier. The board's top three stand on it with their own faces, #1 crowned in
 * a square halo, with the best of every tier on the steps below and a ticker
 * around it. Whoever the visitor looks up drops onto their tier. Bit climbs
 * it once, then somersaults down to the corner of the page and stays there.
 * Point at a band and the whole tier lights up; click it to see only that
 * tier on the board.
 */
export const createPyramid: CreateProp = ({ canvas, random, onClick }) => {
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
  const matrix = new THREE.Matrix4();
  const units = cells.map(({ x, z, step }, i) => {
    // Only their height changes from here on.
    pillars.mesh.setMatrixAt(i, matrix.makeTranslation(x, 0, z));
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
  // The players and the ticker come later, when the board has loaded. Hidden
  // stand-ins get their shaders built with the scene's, not halfway through its
  // entrance. (Bodies use the same shader as Bit's eyes.)
  const standIns = [
    new THREE.Mesh(
      new THREE.BoxGeometry(),
      createFaceMaterial(new THREE.Texture())
    ),
    tapes.make({
      points: [
        [0, 0, 0],
        [1, 0, 0],
      ],
      width: 1,
      text: " ",
      background: "#000000",
      ink: "#000000",
    }),
  ];
  standIns.forEach((mesh) => {
    mesh.visible = false;
    root.add(mesh);
  });
  const tags = createTags(canvas);
  let players: Array<
    ReturnType<typeof createPlayer> & { tag: Tag; slot: number }
  > = [];
  let fans: Fan[] = [];
  let guest: Fan | null = null;
  let ticker: Tape | null = null;
  let cast: StageCast = { top: [], crowd: [], guest: null };
  let arrived = 0;

  /**
   * The crowd's places, from the top of each tier down: the two faces the
   * camera sees, clear of Bit's path up the edge and of the top three.
   */
  const seats = new Map<Tier, Array<[x: number, z: number]>>();
  const taken: Array<[x: number, z: number, room: number]> = [
    ...SPOTS.map(([x, z]) => [x, z, 4.4] as [number, number, number]),
    ...TIER_STEPS.map(
      ([tier]) => [...guestSpot(tier), ELBOW_ROOM] as const
    ).map(([x, z, room]) => [x, z, room] as [number, number, number]),
  ];
  units
    .filter(
      ({ x, z, step }) =>
        step > 1 && (x === -step) !== (z === step) && x < step && z > -step
    )
    .sort((a, b) => a.step - b.step || a.phase - b.phase)
    .forEach(({ x, z, step, tier }) => {
      if (step - Math.min(-x, z) < 2) return;
      if (taken.some(([a, b, room]) => Math.hypot(a - x, b - z) < room)) return;
      taken.push([x, z, ELBOW_ROOM]);
      seats.set(tier, [...(seats.get(tier) ?? []), [x, z]]);
    });

  const placeFan = (
    player: StagePlayer,
    [x, z]: [number, number],
    kind: "fan" | "guest"
  ): Fan => {
    const fan = createFan(player);
    object.add(fan.root);
    return {
      ...fan,
      tag: tags.add(player, kind),
      // Their feet hang over the step's edge a little.
      x: x - (z === -x || -x > z ? 0.45 : 0),
      z: z + (-x > z ? 0 : 0.45),
      cell: [x, z],
      big: kind === "guest",
      since: age,
      phase: random() * 60,
    };
  };
  const removeFan = (fan: Fan) => {
    fan.tag.remove();
    fan.dispose();
  };

  /** The ticker follows world coordinates, so it's remade with the layout. */
  const makeTicker = () => {
    ticker?.geometry.dispose();
    ticker?.material.dispose();
    ticker?.removeFromParent();
    ticker = null;
    if (!cast.top.length) return;
    const { x, z } = object.position;
    const scale = object.scale.x;
    const radius = 16.2 * scale;
    const middle = FLOOR + HEIGHT * 0.41 * scale;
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
      width: (wide ? 3 : 3.4) * scale,
      text: cast.top
        .map((p) => `#${p.rank} ${p.username.toUpperCase()} ${p.value}   `)
        .join(""),
      background: "#ff3d6e",
      ink: "#05060c",
      speed: wide ? 0.7 : 0.5,
      wave: 0,
    });
    ticker.material.uniforms.base.value = 0.95;
    root.add(ticker);
  };
  const clear = () => {
    players.forEach((player) => {
      player.tag.remove();
      player.dispose();
    });
    fans.forEach(removeFan);
  };
  const seat = () => {
    clear();
    players = cast.top.map((player) => {
      const figure = createPlayer(player, player.rank);
      object.add(figure.root);
      return {
        ...figure,
        tag: tags.add(player, String(player.rank)),
        slot: player.rank - 1,
      };
    });
    const free = new Map([...seats].map(([tier, spots]) => [tier, [...spots]]));
    fans = cast.crowd.flatMap((player) => {
      if (!player.tier) return [];
      const spot = player.isYou
        ? guestSpot(player.tier)
        : free.get(player.tier)?.shift();
      return spot
        ? [placeFan(player, spot, player.isYou ? "guest" : "fan")]
        : [];
    });
    makeTicker();
  };

  let view: THREE.PerspectiveCamera | null = null;
  let wide = true;
  let hopAt = -9;
  let clock = 0;
  let climbs = 0;
  let age = 0;
  /** Bit's step on the way up, counted down. */
  let landedAt = BIT_FROM;

  const raycaster = new THREE.Raycaster();
  const spot = new THREE.Vector2();
  /** The pillar under a point on the canvas. */
  const pillarAt = (x: number, y: number) => {
    if (!view) return null;
    raycaster.setFromCamera(spot.set(x, y), view);
    return units[pickPillar(raycaster.ray, pillars.mesh)] ?? null;
  };
  onClick((x, y) => {
    hopAt = clock;
    const pillar = pillarAt(x, y);
    if (pillar) pickTier(pillar.tier);
  });
  const lastPointer = new THREE.Vector2();
  let under: (typeof units)[number] | null = null;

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
      camera.lookAt(target.set(0, wide ? 1.85 : 1.7, 0));
      camera.updateMatrixWorld();
      object.updateWorldMatrix(true, true);
      tags.measure();
      players.forEach((player) =>
        player.tag.follow(
          player.root,
          player.height,
          camera,
          player.root.visible && age > arrived + 1
        )
      );
      [...fans, ...(guest ? [guest] : [])].forEach((fan) =>
        fan.tag.follow(
          fan.root,
          fan.big ? 2.7 : 1.4,
          camera,
          age > fan.since + (fan.big ? 0.7 : 2)
        )
      );
    },
    update({ t, dt, age: now, pointer }) {
      clock += dt;
      pillars.dawn.update(dt);
      age = now;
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

      const placed = pillars.mesh.instanceMatrix;
      let moved = false;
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
        const y = Math.fround(u.y + u.lift - (1 - rise) * 6);
        if (placed.array[i * 16 + 13] !== y) {
          placed.array[i * 16 + 13] = y;
          moved = true;
        }
        pillars.glow.setX(i, u.glow);
      });
      units.forEach((u, i) => pillars.spill.setX(i, units[u.foot].glow));
      if (moved) placed.needsUpdate = true;
      pillars.glow.needsUpdate = true;
      pillars.spill.needsUpdate = true;

      const summit = HEIGHT - DROP;
      const cheer = Math.sin(clamp01((clock - hopAt) / 0.7) * Math.PI);
      const facing = -object.rotation.y - (wide ? 0.24 : 0);

      const next = getStageCast();
      if (next !== cast) {
        const sameBoard = next.top === cast.top && next.crowd === cast.crowd;
        const dropped = next.guest !== cast.guest || !sameBoard;
        cast = next;
        if (!sameBoard) {
          arrived = Math.max(age, 1.5);
          seat();
        }
        if (dropped) {
          if (guest) removeFan(guest);
          const tier = cast.guest?.tier;
          guest =
            cast.guest && tier
              ? placeFan(cast.guest, guestSpot(tier), "guest")
              : null;
          if (guest) hopAt = clock;
        }
      }
      const scale = wide ? 1 : 1.25;
      players.forEach((player) => {
        const { slot } = player;
        const landed = easeOut(clamp01((age - arrived - slot * 0.25) / 0.6));
        const [x, z] = SPOTS[slot];
        player.root.visible = landed > 0;
        player.root.scale.setScalar(scale * (slot === 0 ? 1.12 : 0.92));
        player.root.position.set(x, topOf(x, z) + (1 - landed) * 14, z);
        player.update(t, facing, cheer);
      });
      [...fans, ...(guest ? [guest] : [])].forEach((fan, i) => {
        const wait = fan === guest ? 0 : 0.9 + i * 0.07;
        const fall = clamp01((age - Math.max(fan.since, 1.5) - wait) / 0.55);
        const bounce =
          fall < 1
            ? 0
            : Math.exp(-(age - fan.since - wait - 0.55) * 3) *
              Math.abs(Math.sin((age - fan.since) * 9));
        fan.root.visible = fall > 0;
        fan.root.scale.setScalar((fan.big ? 1.45 : 1) * (wide ? 1 : 1.15));
        fan.root.position.set(
          fan.x,
          topOf(...fan.cell) + (1 - fall * fall) * 16 + bounce * 1.2,
          fan.z
        );
        // One hop each, now and then, plus all together when Bit cheers.
        const turn = (t * 0.5 + fan.phase) % (fan.big ? 1.4 : 5);
        const hop = turn < 0.36 ? Math.sin((turn / 0.36) * Math.PI) : 0;
        fan.body.position.y = hop * 0.7 + cheer * 0.9;
        fan.body.rotation.y = facing + Math.sin(t * 0.6 + fan.phase) * 0.35;
      });

      if (ticker) {
        const u = ticker.material.uniforms;
        ticker.userData.travel += t > 0 ? dt * ticker.userData.speed : 0;
        u.offset.value = ticker.userData.travel;
        u.time.value = t;
        u.to.value = easeOut(clamp01((age - arrived - 0.5) / 1.4));
      }

      // Bit: up the front edge, a cheer near the top, then off to the corner.
      bit.root.visible = getTrip().away && age > SET_OFF;
      const hops = BIT_FROM - BIT_TO;
      const lap = Math.max(0, age - SET_OFF);
      const step = Math.min(hops, Math.floor(lap / HOP));
      const f = step < hops ? clamp01(((lap / HOP) % 1) / 0.6) : 0;
      const resting = step === hops;
      const here = BIT_FROM - step;
      const from = topOf(-here, here);
      const over = step < hops ? topOf(1 - here, here - 1) : from;
      if (here !== landedAt) {
        landedAt = here;
        if (resting) hopAt = clock;
      }
      bit.root.position.set(
        -here + f,
        from + (over - from) * f + Math.sin(f * Math.PI) * 1.4,
        here - f
      );
      const wave = resting ? Math.sin(t * 9) * 0.35 : 0;
      const up = Math.sin(f * Math.PI);
      bit.root.scale.setScalar(bitScale * scale * clamp01(lap / 0.3) || 0.001);
      // He looks back at the visitor on every third step.
      const away = !resting && step % 3 !== 2;
      bit.root.rotation.y +=
        (facing + (away ? 2.7 : 0) - bit.root.rotation.y) *
        (1 - Math.exp(-10 * dt));
      const raised = resting ? 2.7 : 0.1 + up * 1.7;
      bit.armL.rotation.z = -raised + wave;
      bit.armR.rotation.z = raised + wave;
      bit.legL.rotation.x = -up * 0.9;
      bit.legR.rotation.x = up * 0.6;
      // Without a Bit in the corner to fly to, he just stays up here.
      if (view && bit.root.visible && lap > hops * HOP + CHEER) {
        const box = canvas.getBoundingClientRect();
        const pixel = (up: number) => {
          bit.root.localToWorld(target.set(0, up, 0)).project(view!);
          return {
            x: box.x + ((target.x + 1) / 2) * box.width,
            y: box.y + ((1 - target.y) / 2) * box.height,
          };
        };
        const feet = pixel(0);
        bringBuddyHome({ ...feet, height: feet.y - pixel(BIT_HEIGHT).y });
      }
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
      clear();
      if (guest) removeFan(guest);
      tags.dispose();
      tapes.dispose();
    },
  };
};
