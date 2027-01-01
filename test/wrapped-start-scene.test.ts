import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { HALF_H } from "@/components/nd/stage/mountProp";
import { blankYear } from "@/components/wrapped/show/blankYear";
import { createScenes } from "@/components/wrapped/show/scenes";
import { setShow } from "@/components/wrapped/show/showState";
import { createShow } from "@/components/wrapped/show/stage";

const START_ROW = 92;

/** Where Bit and the year's figures end up, in pixels of the stage. */
function startScene(width: number, height: number, foot: number) {
  setShow({
    id: "intro",
    scenes: createScenes(blankYear(2026), {
      month: String,
      weekday: String,
      hour: String,
      number: String,
    }),
    foot,
  });
  const box = document.createElement("div");
  const canvas = document.createElement("canvas");
  box.append(canvas);
  Object.defineProperties(canvas, {
    clientWidth: { value: width },
    clientHeight: { value: height },
  });
  let seed = 7;
  const show = createShow(
    {
      canvas,
      random: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
      reduced: false,
      light: false,
      onClick: () => {},
    },
    undefined
  );
  const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 160);
  camera.updateProjectionMatrix();
  show.layout({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    wide: false,
    halfW: HALF_H * camera.aspect,
  });
  for (let frame = 0; frame < 120; frame++) {
    const t = frame / 30;
    const state = { t, dt: 1 / 30, age: t, pointer: { x: 0, y: 0 }, scroll: 0 };
    show.update(state);
    show.aim!(camera, state);
  }
  show.object.updateMatrixWorld(true);

  const bounds = (object: THREE.Object3D) => {
    const out = { left: Infinity, right: -Infinity, top: Infinity, bottom: 0 };
    const add = (point: THREE.Vector3) => {
      point.project(camera);
      const x = ((point.x + 1) / 2) * width;
      const y = ((1 - point.y) / 2) * height;
      out.left = Math.min(out.left, x);
      out.right = Math.max(out.right, x);
      out.top = Math.min(out.top, y);
      out.bottom = Math.max(out.bottom, y);
    };
    const corner = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    object.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.computeBoundingBox();
      const { min, max } = child.geometry.boundingBox!;
      const count = child instanceof THREE.InstancedMesh ? child.count : 1;
      for (let i = 0; i < count; i++) {
        matrix.identity();
        if (child instanceof THREE.InstancedMesh) child.getMatrixAt(i, matrix);
        for (const x of [min.x, max.x])
          for (const y of [min.y, max.y])
            for (const z of [min.z, max.z])
              add(
                corner
                  .set(x, y, z)
                  .applyMatrix4(matrix)
                  .applyMatrix4(child.matrixWorld)
              );
      }
    });
    return out;
  };
  const bit = show.object.children
    .flatMap((child) => child.children)
    .find((child) => child instanceof THREE.Group)!;
  return bounds(bit);
}

describe("the start screen of Year in Code on a phone", () => {
  // The stage under the title: 48% of the screen, 344px from its top at least.
  it.each([
    [360, 296],
    [390, 439],
    [412, 476],
  ])("has all of Bit above the buttons on a %ix%i stage", (width, height) => {
    const bit = startScene(width, height, START_ROW);
    expect(bit.bottom).toBeLessThan(height - START_ROW + 12);
    expect(bit.top).toBeGreaterThan(0);
    expect(bit.left).toBeGreaterThan(0);
    expect(bit.right).toBeLessThan(width);
  });

  it("had him behind them before", () => {
    expect(startScene(390, 439, 0).bottom).toBeGreaterThan(439 - START_ROW);
  });
});
