import * as THREE from "three";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { createBlocks, FLOOR } from "@/components/landing/arcade/stage/world";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { clamp01, easeOut, follow } from "@/components/dashboard/stage/ease";
import { createGlass, createGround } from "@/components/dashboard/stage/glass";
import { createSigns } from "@/components/dashboard/stage/signs";
import { languageColor } from "@/lib/language-colors";
import { repoScene, type PortRepo } from "./repoScene";

/** Where the stacks stand: the repository with the most commits first. */
const PLACES: Array<[x: number, z: number, turn: number]> = [
  [0, 0, 0],
  [4, -13, 0.05],
  [-15, -8, -0.04],
  [21, -8, 0.06],
];
/** The busiest repository's stack; the others stand lower in proportion. */
const TALLEST = 3;
const LONG = 7;
const TALL = 6;
const DEEP = 3;
/** How high the hook waits over the first stack. */
const HOOK = 15;
const LIFT = 3.4;

const GOLD = "#ffbe2e";

function containerCells() {
  const cells: Array<[x: number, y: number, z: number]> = [];
  for (let x = -LONG; x <= LONG; x++)
    for (let y = 0; y < TALL; y++)
      for (let z = -DEEP; z <= DEEP; z++)
        if (
          Math.abs(x) === LONG ||
          Math.abs(z) === DEEP ||
          y === 0 ||
          y === TALL - 1
        )
          cells.push([x, y, z]);
  return cells;
}

/** GitHub's language colours, bright enough to glow on black. */
function lit(language: string | null) {
  const color = new THREE.Color(languageColor(language));
  const hsl = color.getHSL({ h: 0, s: 0, l: 0 });
  if (hsl.s < 0.2) return color.set("#8fa0d8");
  return color.setHSL(hsl.h, Math.max(0.9, hsl.s), 0.52);
}

/**
 * A container port with a stack for every busy repository: taller with more
 * commits, in the colour of its language. A container's seven panels are the
 * last seven days, lit when there were commits. A click makes the crane lift
 * the top container and set it down again.
 */
export const createPort: CreateProp = ({ canvas, random, onClick }) => {
  const object = new THREE.Group();
  const color = new THREE.Color();
  const matrix = new THREE.Matrix4();
  const signs = createSigns(canvas);
  const cells = containerCells();

  const ground = createGround(96, 56, "#2f7bff", random);
  ground.mesh.position.set(-8, -0.2, -6);
  object.add(ground.mesh);

  const stacks = PLACES.map(([x, z, turn], place) => {
    const root = new THREE.Group();
    root.position.set(x, 0, z);
    root.rotation.y = turn;
    root.visible = false;
    const containers = Array.from({ length: TALLEST }, (_, level) => {
      const box = createGlass(cells.length);
      cells.forEach((cell, i) =>
        box.mesh.setMatrixAt(i, matrix.makeTranslation(...cell))
      );
      box.mesh.position.x = (random() - 0.5) * (level ? 0.9 : 0);
      root.add(box.mesh);
      return box;
    });
    object.add(root);
    return {
      root,
      containers,
      place,
      sign: signs.add(),
      repo: null as PortRepo | null,
      levels: 0,
      peak: 1,
    };
  });

  let seen: PortRepo[] | null | undefined;
  const load = (repos: PortRepo[] | null) => {
    seen = repos;
    const most = Math.max(1, repos?.[0]?.commits ?? 1);
    stacks.forEach((stack, place) => {
      const repo = repos?.[place] ?? null;
      stack.repo = repo;
      // An empty port still has one dark container.
      stack.root.visible = !!repo || place === 0;
      stack.levels = repo
        ? Math.max(1, Math.round((repo.commits / most) * TALLEST))
        : 1;
      stack.peak = Math.max(1, ...(repo?.week ?? []));
      const tone = lit(repo?.language ?? null);
      stack.containers.forEach(({ mesh }, level) => {
        mesh.visible = level < stack.levels;
        cells.forEach(([x], i) =>
          mesh.setColorAt(
            i,
            color
              .copy(tone)
              .multiplyScalar((x % 2 ? 0.8 : 1) * (0.86 + random() * 0.2))
          )
        );
        mesh.instanceColor!.needsUpdate = true;
      });
      if (repo)
        stack.sign.write(
          repo.name,
          String(repo.commits),
          `#${tone.getHexString()}`
        );
    });
  };

  // The crane's hook: a gold frame on four cables that leave the picture.
  const hookCells: Array<[number, number, number, string]> = [];
  for (let x = -LONG; x <= LONG; x++)
    for (let z = -DEEP; z <= DEEP; z++)
      if (Math.abs(x) === LONG || Math.abs(z) === DEEP || x === 0)
        hookCells.push([x, 0, z, (x + z) % 4 < 2 ? GOLD : "#20222e"]);
  for (const x of [-LONG, LONG])
    for (const z of [-DEEP, DEEP]) hookCells.push([x, -1, z, "#c9d2f5"]);
  const hook = new THREE.Group();
  const frame = createBlocks(hookCells.length);
  hookCells.forEach(([x, y, z, hex], i) => {
    frame.mesh.setMatrixAt(i, matrix.makeTranslation(x, y, z));
    frame.mesh.setColorAt(i, color.set(hex));
    frame.glow.setX(i, hex === GOLD ? 0.35 : 0);
  });
  const cables = createBlocks(4);
  [-1, 1].forEach((x, a) =>
    [-1, 1].forEach((z, b) => {
      matrix.makeScale(0.35, 60, 0.35).setPosition(x * 5, 30, z * 2);
      cables.mesh.setMatrixAt(a * 2 + b, matrix);
      cables.mesh.setColorAt(a * 2 + b, color.set("#8f9bc4"));
    })
  );
  hook.add(frame.mesh, cables.mesh);
  object.add(hook);

  const bit = createBit(random);
  object.add(bit.root);

  let clock = 0;
  let liftedAt = -9;
  let wide = true;
  let age = 0;
  onClick(() => {
    if (clock - liftedAt > LIFT) liftedAt = clock;
  });
  const target = new THREE.Vector3();

  return {
    object,
    haze: ["#123a9e", "#3a1c08"],
    layout(area) {
      wide = area.wide;
      object.scale.setScalar(wide ? 0.44 : 0.32);
      object.position.set(wide ? area.halfW * 0.94 : 0.6, FLOOR, 0);
    },
    aim(camera, { pointer }) {
      camera.position.set(pointer.x * 0.6, 9 + pointer.y * 0.5, 25);
      camera.lookAt(target.set(0, wide ? 1.4 : 0.9, 0));
      camera.updateMatrixWorld();
      object.updateWorldMatrix(true, true);
      stacks.forEach(({ sign, root, repo, levels, place }) =>
        sign.follow(
          root,
          levels * TALL - 1,
          camera,
          // A phone only has room for the busiest one.
          !!repo && place < (wide ? 3 : 1) && age > 1.6 + place * 0.15
        )
      );
    },
    update({ t, dt, age: now, pointer }) {
      clock += dt;
      age = now;
      const repos = repoScene.get();
      if (repos !== seen) load(repos);
      object.rotation.y = -0.62 + pointer.x * 0.1 + Math.sin(t * 0.2) * 0.03;

      const since = (clock - liftedAt) / LIFT;
      // Down to grab, up with the container, and back.
      const lift =
        since < 1 ? Math.sin(clamp01((since - 0.2) / 0.8) * Math.PI) : 0;
      const grab =
        since < 1 ? clamp01(since / 0.2) * clamp01((1 - since) / 0.1) : 0;
      const sway = Math.sin(t * 0.9) * 0.05 + Math.sin(since * 9) * lift * 0.06;

      const front = stacks[0];
      const top = front.levels * TALL;
      const raised = lift * 6;
      stacks.forEach(({ root, containers, repo, levels, peak, place }) => {
        if (!root.visible) return;
        containers.forEach(({ mesh, glow }, level) => {
          if (level >= levels) return;
          const drop = clamp01(
            (age - 0.1 - place * 0.12 - level * 0.22) / 0.55
          );
          const up = place === 0 && level === levels - 1 ? raised : 0;
          mesh.position.y = 0.4 + level * TALL + (1 - drop * drop) * 34 + up;
          mesh.rotation.z = up ? sway * lift : 0;
          const thud = drop >= 1 ? Math.exp(-(age - level * 0.22) * 2) : 0;
          const run = (t * 7 + place * 9) % 60;
          cells.forEach(([x, y, z], i) => {
            const edge = y === 0 || y === TALL - 1 || Math.abs(x) === LONG;
            // Seven panels along the side, one per day.
            const day = x % 2 === 0 ? (x + 6) / 2 : -1;
            const share =
              repo && Math.abs(z) === DEEP && !edge && day >= 0
                ? (repo.week[day] ?? 0) / peak
                : 0;
            const sweep = Math.max(0, 1 - Math.abs(run - x - LONG - level * 3));
            glow.setX(
              i,
              (edge ? 0.55 : 0.1) +
                (share ? 0.6 + share * 0.9 : 0) +
                (y === TALL - 1 && level === levels - 1 ? 0.25 : 0) +
                sweep * 0.5 +
                thud
            );
          });
          glow.needsUpdate = true;
        });
      });

      const rest = HOOK + Math.sin(t * 0.6) * 0.8;
      const arrive = easeOut(clamp01((age - 1) / 1.2));
      hook.position.set(
        front.containers[front.levels - 1]?.mesh.position.x ?? 0,
        top +
          1.6 +
          (1 - arrive) * 30 +
          (lift > 0 ? raised : (1 - grab) * (rest - 9)),
        0
      );
      hook.rotation.z = sway * (lift || 1);

      // Light rolls in like the tide.
      ground.light((x, z, seed) => {
        const from = Math.hypot(x - 8, z - 6);
        const tide = Math.max(0, Math.sin(from * 0.32 - t * 1.3)) ** 10;
        const near = Math.exp(-from / 17);
        const spark = Math.sin(t * 0.5 + seed * 70) > 0.93 ? 0.8 * near : 0;
        return (
          (Math.max(tide * near * 1.1, spark) +
            near * 0.1 +
            grab * near * 0.4) *
          clamp01(age - 0.3)
        );
      });

      // Bit waves the crane in from the quay.
      const arrived = easeOut(clamp01((age - 1.1) / 0.6));
      bit.root.scale.setScalar((9.4 / BIT_HEIGHT) * Math.min(1, arrived * 4));
      bit.root.position.set(
        -11,
        0.4 + (1 - arrived) * 12 + Math.abs(Math.sin(lift * 6)) * 0.8,
        9
      );
      bit.root.rotation.y = 0.35 - object.rotation.y;
      const signal = Math.sin(t * 5) * 0.35;
      bit.armR.rotation.set(0, 0, 2.3 + signal);
      bit.armL.rotation.set(0, 0, lift > 0 ? -2.3 - signal : -0.2);
      const glance = t % 6 > 3 ? 0.55 : -0.2;
      bit.head.rotation.y += (glance - bit.head.rotation.y) * follow(8, dt);
      bit.head.rotation.x = -0.15 - lift * 0.3;
      const shut = t > 0 && t % 3.9 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    },
    dispose: () => signs.dispose(),
  };
};
