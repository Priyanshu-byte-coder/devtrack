import * as THREE from "three";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { FLOOR } from "@/components/landing/arcade/stage/world";
import type { DuelRound, Side } from "@/lib/duel";
import { createDawn } from "@/components/leaderboard/stage/dawn";
import { corners } from "../corners";
import { createBand } from "./band";

/** A finished duel, as the towers show it. */
export interface Fight {
  names: Record<Side, string>;
  rounds: Array<DuelRound["winner"]>;
  winner: Side | null;
}

const SIDES: Side[] = ["left", "right"];
const COLORS: Record<Side, string> = { left: "#22d8ff", right: "#ff6a1a" };

/** One floor per round. */
const FLOORS = 8;
/** Tiles from the centre to the edge of the roof; each floor is one wider. */
const ROOF = 4;
const FLOOR_H = 2.7;
const TOP = FLOORS * FLOOR_H;
const BAND_H = 2.6;

/** Seconds: when round one lights up, and the time between two rounds. */
const FIRST = 0.9;
const BEAT = 0.26;
const VERDICT = FIRST + FLOORS * BEAT + 0.15;

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

/** Dark glass pillars: `glow` lights the top, `spill` runs up from the foot. */
function createPillars(count: number, day: THREE.IUniform) {
  const geometry = new THREE.BoxGeometry(0.93, FLOOR_H + 1, 0.93);
  geometry.translate(0, -(FLOOR_H + 1) / 2, 0);
  const attribute = () =>
    new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(
      THREE.DynamicDrawUsage
    );
  const glow = attribute();
  const spill = attribute();
  geometry.setAttribute("glow", glow);
  geometry.setAttribute("spill", spill);
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.28,
    metalness: 0.2,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.day = day;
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
        diffuseColor.rgb *= mix(.035, .38, day);`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float side = .012 + vGlow * .55 * exp(-vDown * 1.1)
          + vSpill * .34 * exp(-max(0., ${FLOOR_H.toFixed(1)} - vDown) * 1.6);
        totalEmissiveRadiance += vColor.rgb * mix(side, .05 + vGlow * 1.5, vTop)
          + vec3(1.) * vTop * vGlow * vGlow * .03;`
      );
  };
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  return { mesh, glow, spill };
}

function createTower(
  side: Side,
  random: () => number,
  font: string,
  day: THREE.IUniform
) {
  const group = new THREE.Group();
  const cells: Array<{ x: number; z: number; ring: number }> = [];
  const base = ROOF + FLOORS - 1;
  for (let x = -base; x <= base; x++)
    for (let z = -base; z <= base; z++)
      cells.push({ x, z, ring: Math.max(Math.abs(x), Math.abs(z)) });
  const index = new Map(cells.map(({ x, z }, i) => [`${x},${z}`, i]));
  const pillars = createPillars(cells.length, day);
  const color = new THREE.Color(COLORS[side]);
  const tiles = cells.map(({ x, z, ring }, i) => {
    pillars.mesh.setColorAt(i, color);
    // Floor 0 is round one, at the bottom.
    const floor = Math.min(FLOORS - 1, base - ring);
    const outX = Math.abs(x) === ring ? Math.sign(x) : 0;
    const outZ = Math.abs(z) === ring ? Math.sign(z) : 0;
    return {
      x,
      z,
      floor,
      y: (floor + 1) * FLOOR_H + random() * 0.3,
      /** The tile at its foot, whose light falls on its side. */
      foot: index.get(`${x + outX},${z + outZ}`) ?? i,
      /** Order in which a floor's tiles come on: a sweep round the tower. */
      turn: (Math.atan2(z, x) / Math.PI + 1) / 2,
      seed: random() * 90,
      glow: 0,
    };
  });
  group.add(pillars.mesh);

  // The fighter's name, wrapped round the top.
  const band = createBand(ROOF * 2 + 0.2, BAND_H, COLORS[side], font);
  band.mesh.position.y = TOP + BAND_H / 2 + 0.3;
  group.add(band.mesh);
  return { group, pillars, tiles, band, power: Array<number>(FLOORS).fill(0) };
}

/**
 * Two colossal towers, one floor per round. After a duel each round lights a
 * floor of whoever won it, then the winner's tower blazes and the loser's goes
 * out. Before one they stand dark, and every letter typed into a player's
 * field lights a floor. Bit is the referee.
 */
export const createTowers: CreateProp<Fight | undefined> = (
  { random, onClick },
  fight
) => {
  const object = new THREE.Group();
  const font = getComputedStyle(document.body).getPropertyValue("--font-game");
  const dawn = createDawn();
  const towers = SIDES.map((side) => createTower(side, random, font, dawn.day));
  const lamps = SIDES.map((side) => {
    const lamp = new THREE.PointLight(COLORS[side], 0, 9, 1);
    object.add(lamp);
    return lamp;
  });
  towers.forEach(({ group }) => object.add(group));

  const bit = createBit(random);
  object.add(bit.root);

  let bitScale = 1;
  let clock = 0;
  let pulseAt = -9;
  let wide = true;
  onClick(() => (pulseAt = clock));

  /** Seconds until the last tile has risen into place. */
  const settledAt = 0.25 + 0.25 + 0.7;
  let settled = false;

  const matrix = new THREE.Matrix4();
  const target = new THREE.Vector3();
  const arm = { left: 0, right: 0 };
  let look = 0;

  return {
    object,
    haze: ["#14408a", "#3a1450"],
    layout(area) {
      wide = area.wide;
      const scale = wide ? (fight ? 0.5 : 0.45) : 0.32;
      SIDES.forEach((_, i) => {
        const out = i ? 1 : -1;
        // Never so close that they reach the copy in between.
        const x =
          out *
          (wide
            ? Math.max(area.halfW * (fight ? 1.7 : 1.5), fight ? 11.8 : 10.8)
            : area.halfW * 1.9);
        towers[i].group.position.set(x, FLOOR, wide ? -3 : -2);
        towers[i].group.scale.setScalar(scale);
        // The bars across the top would cover it.
        towers[i].band.mesh.visible = !(wide && fight);
        lamps[i].position.set(
          out * Math.min(3, area.halfW * 0.35),
          0,
          wide && !fight ? -7 : 3
        );
      });
      bitScale = (wide ? (fight ? 2.9 : 3.4) : 3.6) / BIT_HEIGHT;
      bit.root.position.set(0, FLOOR, !wide ? 1 : fight ? 2 : -8);
    },
    aim(camera, { pointer }) {
      camera.position.set(pointer.x * 0.7, 14.5 + pointer.y * 0.5, 22);
      camera.lookAt(target.set(0, 1.6, 0));
    },
    update({ t, dt, age, pointer }) {
      clock += dt;
      dawn.update(dt);
      const ease = 1 - Math.exp(-9 * dt);
      const over = age > VERDICT;
      const round = Math.floor((age - FIRST) / BEAT);

      towers.forEach((tower, s) => {
        const side = SIDES[s];
        const won = fight?.winner === side;
        const lost = Boolean(fight?.winner) && !won;
        const name = corners[side].trim();
        tower.band.write(fight?.names[side] ?? (name || `Player ${s + 1}`));

        for (let floor = 0; floor < FLOORS; floor++) {
          let power = 0;
          if (!fight) power = floor < name.length ? 0.9 : 0;
          else if (round >= floor) {
            const mine = fight.rounds[floor] === side;
            const tie = fight.rounds[floor] === "tie";
            power = mine ? 0.9 : tie ? 0.4 : 0;
            if (over && won) power = mine ? 1.3 : 0.85;
            if (over && lost) power = mine ? 0.3 : 0;
            // The hit: a floor flares as its round is decided.
            const since = age - FIRST - floor * BEAT;
            if (mine) power += Math.exp(-since * 5) * 0.8;
          }
          tower.power[floor] += (power - tower.power[floor]) * ease;
        }

        // A ring of light runs down a tower now and then, and on a click.
        const calm = ((t + s * 3.4) % 6.8) * 4 - 2;
        const front = FLOORS - calm;
        const hit = FLOORS - (clock - pulseAt) * 11;
        const out = s ? 1 : -1;
        tower.group.rotation.y =
          out * -0.62 + Math.sin(t * 0.13 + s) * 0.05 + pointer.x * 0.05;

        const share = over && won ? 0.45 : 0.2;
        tower.tiles.forEach((tile, i) => {
          const power = tower.power[tile.floor];
          const beat = Math.floor(t * 0.25 + tile.seed);
          const on = hash(beat + i * 3.7);
          let glow = on < share + power * 0.42 ? power : power * share * 0.7;
          // A few tiles stay lit in the dark, so the tower is there.
          if (on > 0.965) glow = Math.max(glow, over && lost ? 0.12 : 0.7);
          if (!lost || !over) {
            const wave = t > 0 ? Math.exp(-((tile.floor - front) ** 2) * 2) : 0;
            const shock = Math.exp(-((tile.floor - hit) ** 2) * 1.2);
            glow = Math.max(glow, on < 0.45 ? wave * 0.45 : 0, shock);
          }
          tile.glow += (glow - tile.glow) * ease;
          tower.pillars.glow.setX(i, tile.glow);
          if (settled) return;
          const start = (1 - tile.floor / FLOORS) * 0.25 + tile.turn * 0.25;
          const rise = easeOut(clamp01((age - start) / 0.7));
          matrix.makeTranslation(tile.x, tile.y - (1 - rise) * TOP, tile.z);
          tower.pillars.mesh.setMatrixAt(i, matrix);
        });
        tower.tiles.forEach((tile, i) =>
          tower.pillars.spill.setX(i, tower.tiles[tile.foot].glow)
        );
        tower.pillars.mesh.instanceMatrix.needsUpdate = !settled;
        tower.pillars.glow.needsUpdate = true;
        tower.pillars.spill.needsUpdate = true;

        const total = tower.power.reduce((sum, p) => sum + p, 0) / FLOORS;
        lamps[s].intensity = 2 + total * 8;
        const bright = over && lost ? 0.12 : 0.45 + total * 0.8;
        const sunlit = over && lost ? 0.5 : 0.95;
        tower.band.update(
          t,
          dt,
          Math.max(bright, sunlit * dawn.day.value),
          age
        );
      });

      settled = age > settledAt;

      /* The referee: points at each round's winner, then lifts their arm. */
      const lifted = { left: 0.1, right: 0.1 };
      let toward = Math.sin(t * 0.5) * 0.35 + pointer.x * 0.3;
      let hop = Math.sin(clamp01((clock - pulseAt) / 0.5) * Math.PI);
      if (fight) {
        const call = over ? fight.winner : fight.rounds[round];
        SIDES.forEach((side, i) => {
          if (over && (call === side || !call)) lifted[side] = 1.95;
          else if (call === side) lifted[side] = 1.5;
          if (call === side) toward = (i ? 1 : -1) * 0.3;
        });
        hop += Math.sin(clamp01((age - VERDICT) / 0.55) * Math.PI);
      } else {
        const lead = corners.right.length - corners.left.length;
        if (lead) toward = Math.sign(lead) * 0.6;
      }
      look += (toward - look) * (1 - Math.exp(-6 * dt));
      SIDES.forEach((side) => {
        arm[side] += (lifted[side] - arm[side]) * (1 - Math.exp(-14 * dt));
      });
      const landed = easeOut(clamp01((age - 0.35) / 0.5));
      bit.root.scale.setScalar(bitScale * Math.max(0.001, landed));
      bit.root.position.y = FLOOR + (1 - landed) * 6 + hop * 0.8;
      bit.body.rotation.y = look * 0.6;
      // Leaning back a little: the camera looks down on him.
      bit.body.rotation.x = -0.24;
      bit.head.rotation.set(-0.12 - pointer.y * 0.15, look * 0.7, 0);
      const wag = over ? Math.sin(t * 5) * 0.08 : 0;
      bit.armL.rotation.z = -arm.left + wag;
      bit.armR.rotation.z = arm.right + wag;
      const shut = t > 0 && t % 3.7 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    },
    dispose() {
      towers.forEach(({ band }) => band.dispose());
    },
  };
};
