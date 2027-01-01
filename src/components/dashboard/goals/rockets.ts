import * as THREE from "three";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { createBlocks, FLOOR } from "@/components/landing/arcade/stage/world";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { clamp01, easeOut, follow } from "@/components/dashboard/stage/ease";
import { createGlass, createGround } from "@/components/dashboard/stage/glass";
import { createSigns } from "@/components/dashboard/stage/signs";
import { goalScene, goalTone, type GoalRocket } from "./goalScene";

/** Where the rockets stand: the next goal to finish in front. */
const PADS: Array<[x: number, z: number]> = [
  [0, 0],
  [-10, -12],
  [11, -9],
  [1.5, -26],
  [21, -20],
];
const TANK_FROM = 3;
const TANK_TO = 20;
const TOP = 28;
const FLAMES = 54;
const LAUNCH = 2.4;

/** Half the rocket's width at each height. */
function radius(y: number) {
  if (y < TANK_FROM) return y === 0 ? 2.4 : 1.9;
  if (y <= TANK_TO) return 3.5;
  return 3.5 * Math.sqrt(1 - ((y - TANK_TO) / (TOP - TANK_TO + 0.6)) ** 1.7);
}

function rocketCells() {
  const tank: Array<[number, number, number]> = [];
  const shell: Array<[number, number, number, "trim" | "tone" | "window"]> = [];
  const inside = (x: number, y: number, z: number) =>
    y >= 0 && y <= TOP && Math.hypot(x, z) <= radius(y);
  for (let y = 0; y <= TOP; y++)
    for (let x = -3; x <= 3; x++)
      for (let z = -3; z <= 3; z++) {
        if (!inside(x, y, z)) continue;
        const seen =
          !inside(x + 1, y, z) ||
          !inside(x - 1, y, z) ||
          !inside(x, y, z + 1) ||
          !inside(x, y, z - 1) ||
          !inside(x, y + 1, z);
        if (!seen) continue;
        if (y < TANK_FROM || y === TANK_TO) shell.push([x, y, z, "trim"]);
        else if (y > TANK_TO) shell.push([x, y, z, "tone"]);
        else tank.push([x, y, z]);
      }
  // Four fins, swept back.
  for (let out = 4; out <= 7; out++)
    for (let y = 5 - out; y <= 11 - out; y++)
      for (const [x, z] of [
        [out, 0],
        [-out, 0],
        [0, out],
        [0, -out],
      ])
        shell.push([x, y + 2, z, "tone"]);
  for (const [x, y] of [
    [-1, 22],
    [0, 22],
    [1, 22],
    [-1, 23],
    [0, 23],
    [1, 23],
  ])
    shell.push([x, y, 3.3, "window"]);
  return { tank, shell };
}

/**
 * A launch site with a rocket for every goal. The tank fills with light as
 * the goal gets closer, and a finished goal's rocket has taken off. A click
 * test-fires all the engines.
 */
export const createRockets: CreateProp = ({ canvas, random, onClick }) => {
  const object = new THREE.Group();
  const color = new THREE.Color();
  const matrix = new THREE.Matrix4();
  const still = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const size = new THREE.Vector3();
  const signs = createSigns(canvas);
  const { tank, shell } = rocketCells();

  const ground = createGround(92, 54, "#ff3d5e", random);
  ground.mesh.position.set(-10, -0.2, -8);
  object.add(ground.mesh);

  const rockets = PADS.map(([x, z], pad) => {
    const root = new THREE.Group();
    root.position.set(x, 0, z);
    const body = new THREE.Group();
    root.add(body);

    const fuel = createGlass(tank.length);
    const hull = createBlocks(shell.length);
    tank.forEach((cell, i) =>
      fuel.mesh.setMatrixAt(i, matrix.makeTranslation(...cell))
    );
    shell.forEach(([a, b, c], i) =>
      hull.mesh.setMatrixAt(i, matrix.makeTranslation(a, b, c))
    );
    const flame = createBlocks(FLAMES);
    flame.mesh.castShadow = false;
    body.add(fuel.mesh, hull.mesh, flame.mesh);
    body.rotation.y = 0.5;
    object.add(root);
    root.visible = false;
    const sparks = Array.from({ length: FLAMES }, () => ({
      angle: random() * Math.PI * 2,
      reach: random(),
      offset: random(),
    }));
    return {
      root,
      body,
      fuel,
      hull,
      flame,
      sparks,
      sign: signs.add(),
      pad,
      goal: null as GoalRocket | null,
      level: 0,
      up: 0,
    };
  });

  const paint = (rocket: (typeof rockets)[number], tone: string) => {
    tank.forEach((_, i) =>
      rocket.fuel.mesh.setColorAt(
        i,
        color.set(tone).multiplyScalar(0.85 + random() * 0.25)
      )
    );
    shell.forEach(([, , , kind], i) => {
      color.set(
        kind === "tone" ? tone : kind === "window" ? "#22d8ff" : "#8f9bc4"
      );
      rocket.hull.mesh.setColorAt(
        i,
        color.multiplyScalar(0.85 + random() * 0.2)
      );
      rocket.hull.glow.setX(i, kind === "window" ? 1.2 : 0.06);
    });
    rocket.fuel.mesh.instanceColor!.needsUpdate = true;
    rocket.hull.mesh.instanceColor!.needsUpdate = true;
    rocket.hull.glow.needsUpdate = true;
  };

  let seen: GoalRocket[] | null | undefined;
  const done = (goal: GoalRocket) => goal.current >= goal.target;
  const seat = (goals: GoalRocket[] | null) => {
    seen = goals;
    const all = (goals ?? []).map((goal, index) => ({
      goal,
      tone: done(goal) ? "#2fdc6c" : goalTone(index),
    }));
    const flying = all.filter(({ goal }) => done(goal));
    const order = all
      .filter(({ goal }) => !done(goal))
      .sort(
        (a, b) =>
          b.goal.current / b.goal.target - a.goal.current / a.goal.target
      );
    // One that has taken off is worth seeing: right behind the first.
    order.splice(1, 0, ...flying.slice(0, 1));
    order.push(...flying.slice(1));
    rockets.forEach((rocket, i) => {
      const next = order[i];
      rocket.goal = next?.goal ?? null;
      // Without goals one empty rocket waits for the first.
      rocket.root.visible = !!next || i === 0;
      paint(rocket, next?.tone ?? "#ff4f6d");
      if (next)
        rocket.sign.write(
          // Only the front one has room for its name.
          i ? "" : next.goal.title,
          `${next.goal.current}/${next.goal.target}`,
          next.tone
        );
    });
  };

  const bit = createBit(random);
  object.add(bit.root);

  let clock = 0;
  let firedAt = -9;
  let wide = true;
  let age = 0;
  onClick(() => (firedAt = clock));
  const target = new THREE.Vector3();

  return {
    object,
    haze: ["#7a1236", "#5a1808"],
    layout(area) {
      wide = area.wide;
      object.scale.setScalar(wide ? 0.43 : 0.33);
      object.position.set(wide ? area.halfW * 0.98 : 0, FLOOR, 0);
    },
    aim(camera, { pointer }) {
      camera.position.set(pointer.x * 0.6, 8 + pointer.y * 0.5, 25);
      camera.lookAt(target.set(0, wide ? 1.7 : 1.2, 0));
      camera.updateMatrixWorld();
      object.updateWorldMatrix(true, true);
      // Each sign rides on top of the fuel.
      rockets.forEach(({ sign, goal, body, pad, level }) =>
        sign.follow(
          body,
          TANK_FROM + level * (TANK_TO - TANK_FROM),
          camera,
          // A phone only has room for the front one.
          !!goal && pad < (wide ? 3 : 1) && age > 1.4 + pad * 0.15
        )
      );
    },
    update({ t, dt, age: now, pointer }) {
      clock += dt;
      age = now;
      const goals = goalScene.get();
      if (goals !== seen) seat(goals);
      object.rotation.y = -0.18 + pointer.x * 0.1 + Math.sin(t * 0.2) * 0.04;

      const since = clock - firedAt;
      const test = since < LAUNCH ? Math.sin((since / LAUNCH) * Math.PI) : 0;

      rockets.forEach((rocket, i) => {
        if (!rocket.root.visible) return;
        const { goal, fuel, flame, body, sparks } = rocket;
        const share = goal ? clamp01(goal.current / goal.target) : 0;
        const landed = easeOut(clamp01((age - 0.15 - i * 0.18) / 0.9));
        const ready = age > 1.1 + i * 0.18;
        rocket.level += ((ready ? share : 0) - rocket.level) * follow(2.4, dt);
        const flying = !!goal && done(goal) && rocket.level > 0.97;
        rocket.up += (Number(flying) - rocket.up) * follow(1.1, dt);
        const burn = Math.max(rocket.up, test);

        body.position.set(
          Math.sin(t * 38 + i) * 0.05 * test,
          1 +
            (1 - landed) * 22 +
            rocket.up * (9 + Math.sin(t * 0.9 + i) * 1.1) +
            test * 5.5,
          0
        );
        body.rotation.y = 0.5 + Math.sin(t * 0.25 + i) * 0.12;

        const surface = TANK_FROM + rocket.level * (TANK_TO - TANK_FROM);
        tank.forEach(([x, y, z], n) => {
          const wave = Math.sin(t * 2 + x * 0.8 + z * 0.9) * 0.35;
          const full = clamp01(surface - y + wave);
          const rise = Math.max(0, Math.sin(y * 0.55 - t * 2.6)) ** 8;
          fuel.glow.setX(n, full * (0.72 + rise * 0.5) + test * 0.2);
        });
        fuel.glow.needsUpdate = true;

        flame.mesh.visible = burn > 0.03;
        if (!flame.mesh.visible) return;
        sparks.forEach((spark, n) => {
          const life = (t * 1.5 + spark.offset) % 1;
          const out = spark.reach * (1.9 - life * 1.4);
          position.set(
            Math.cos(spark.angle) * out,
            -life * 9 * burn,
            Math.sin(spark.angle) * out
          );
          size.setScalar((1.35 - life) * burn);
          flame.mesh.setMatrixAt(n, matrix.compose(position, still, size));
          flame.mesh.setColorAt(
            n,
            color.set(
              life < 0.3 ? "#ffd75e" : life < 0.65 ? "#ff8412" : "#ff3d1f"
            )
          );
          flame.glow.setX(n, 0.9);
        });
        flame.mesh.instanceMatrix.needsUpdate = true;
        flame.mesh.instanceColor!.needsUpdate = true;
        flame.glow.needsUpdate = true;
      });

      // Light runs over the site from the front pad; engines flood it.
      ground.light((x, z, seed) => {
        const from = Math.hypot(x - 10, z - 8);
        const ring = Math.exp(-((from - ((t * 6) % 46)) ** 2) / 3);
        const near = Math.exp(-from / 16);
        const lamp = Math.sin(t * 0.4 + seed * 60) > 0.9 ? 0.9 * near : 0;
        const pool = Math.exp(-(from ** 2) / 70) * (0.12 + test * 1.1);
        return (Math.max(ring * near * 1.3, lamp) + pool) * clamp01(age - 0.4);
      });

      const arrived = easeOut(clamp01((age - 0.9) / 0.6));
      bit.root.scale.setScalar((9.4 / BIT_HEIGHT) * Math.min(1, arrived * 4));
      bit.root.position.set(
        wide ? -8.6 : -9.5,
        (1 - arrived) * 12 + Math.abs(Math.sin(test * 9)) * 1.6,
        6.5
      );
      bit.root.rotation.y = 0.3 - object.rotation.y;
      const wave = Math.sin(t * 5) * 0.3;
      bit.armR.rotation.set(0, 0, 2.5 + wave);
      bit.armL.rotation.set(0, 0, -0.15 - test * 2.4);
      const glance = t % 6 > 3.6 ? 0.7 : -0.35;
      bit.head.rotation.y += (glance - bit.head.rotation.y) * follow(8, dt);
      bit.head.rotation.x = -0.12 - test * 0.3;
      const shut = t > 0 && t % 3.9 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    },
    dispose: () => signs.dispose(),
  };
};
