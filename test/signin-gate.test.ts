import * as THREE from "three";
import { afterEach, describe, expect, it } from "vitest";
import { HALF_H } from "@/components/nd/stage/mountProp";
import { createGate } from "@/components/signin/gate";
import { setDoor } from "@/components/signin/door";

const LOOSE = 54;

type Look = (blocks: THREE.Vector3[][], loose: boolean) => void;

/** Plays the scene for `seconds`; `look` gets every visible block's corners. */
function play(
  width: number,
  height: number,
  seconds: number,
  pointer: { x: number; y: number },
  look: Look
) {
  let seed = 7;
  const gate = createGate(
    {
      canvas: null as unknown as HTMLCanvasElement,
      random: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
      reduced: false,
      light: false,
      onClick: () => {},
    },
    undefined
  );
  const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 160);
  camera.updateProjectionMatrix();
  const halfW = HALF_H * camera.aspect;
  gate.layout({ x: 0, y: 0, width: 0, height: 0, wide: width >= 900, halfW });
  const meshes: THREE.InstancedMesh[] = [];
  const doors: THREE.InstancedMesh[] = [];
  gate.object.children.forEach((child) => {
    if (child instanceof THREE.InstancedMesh) meshes.push(child);
    child.children.forEach((inner) => {
      if (inner instanceof THREE.InstancedMesh && inner.count > 100)
        doors.push(inner);
    });
  });
  const matrix = new THREE.Matrix4();

  for (let frame = 0; frame < seconds * 15; frame++) {
    const t = frame / 15;
    const state = { t, dt: 1 / 15, age: t, pointer, scroll: 0 };
    gate.update(state);
    gate.aim!(camera, state);
    gate.object.updateMatrixWorld(true);
    // The first second is the entrance: everything drops in.
    if (t < 1) continue;
    for (const mesh of [...meshes, ...doors]) {
      const blocks: THREE.Vector3[][] = [];
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        if (matrix.elements[0] < 0.01) continue;
        const corners: THREE.Vector3[] = [];
        for (const x of [-0.465, 0.465])
          for (const y of [-1, 0])
            for (const z of [-0.465, 0.465])
              corners.push(
                new THREE.Vector3(x, y, z)
                  .applyMatrix4(matrix)
                  .applyMatrix4(mesh.matrixWorld)
                  .project(camera)
              );
        blocks.push(corners);
      }
      look(blocks, mesh.count === LOOSE);
    }
  }
}

const leftmost = (blocks: THREE.Vector3[][]) =>
  blocks
    .flat()
    .filter(({ z }) => z <= 1)
    .reduce((left, { x }) => Math.min(left, x), 1);
const percent = (x: number) => (x + 1) * 50;

afterEach(() => setDoor("ajar"));

describe("the gate on the sign-in page", () => {
  // The words end by 49% of the hero at every width.
  it.each([
    [900, 860],
    [1024, 860],
    [1280, 860],
    [1440, 782],
    [1920, 860],
  ])("keeps every block off the words at %ix%i", (width, height) => {
    let left = 1;
    let most = 0;
    for (const x of [-1, 1])
      play(width, height, 14, { x, y: 0 }, (blocks, loose) => {
        left = Math.min(left, leftmost(blocks));
        if (loose) most = Math.max(most, blocks.length);
      });
    expect(percent(left)).toBeGreaterThan(49);
    // Moved aside, not removed.
    expect(most).toBeGreaterThan(48);
  });

  it("keeps loose blocks off them while the gate opens too", () => {
    setDoor("open");
    let left = 1;
    play(1440, 782, 8, { x: 0, y: 0 }, (blocks, loose) => {
      if (loose) left = Math.min(left, leftmost(blocks));
    });
    expect(percent(left)).toBeGreaterThan(49);
  });
});
