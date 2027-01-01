import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { describe, expect, it, vi } from "vitest";
import { createBlockGeometry } from "@/components/landing/arcade/stage/blockGeometry";
import { createHeadGeometry } from "@/components/leaderboard/stage/headGeometry";
import { pickPillar } from "@/components/leaderboard/stage/pickPillar";
import { createPillars } from "@/components/leaderboard/stage/pyramid";
import { createComposer } from "@/components/nd/stage/composer";
import { releaseRenderer } from "@/components/nd/stage/releaseRenderer";

/** One attribute, corner by corner in the order the triangles are drawn. */
function corners(geometry: THREE.BufferGeometry, name: string) {
  const attribute = geometry.getAttribute(name);
  const count = geometry.index?.count ?? attribute.count;
  return Array.from({ length: count }, (_, i) => {
    const vertex = geometry.index ? geometry.index.getX(i) : i;
    return Array.from({ length: attribute.itemSize }, (_, k) =>
      attribute.getComponent(vertex, k)
    );
  });
}

describe("createBlockGeometry", () => {
  it.each([
    { size: [1, 1, 1, 1, 0.08], from: 324, to: 56 },
    { size: [1, 1, 1, 1, 0.07], from: 324, to: 56 },
    { size: [1.1, 1.5, 0.5, 2, 0.12], from: 900, to: 152 },
    { size: [1.5, 0.5, 0.4, 2, 0.1], from: 900, to: 152 },
  ] as const)("draws the same triangles for $size", ({ size, from, to }) => {
    const original = new RoundedBoxGeometry(...size);
    const merged = createBlockGeometry(...size);
    expect(original.getAttribute("position").count).toBe(from);
    expect(merged.getAttribute("position").count).toBe(to);
    for (const name of ["position", "normal"])
      expect(corners(merged, name)).toEqual(corners(original, name));
  });
});

describe("createHeadGeometry", () => {
  it("keeps every triangle and its material, in two draws", () => {
    const original = new THREE.BoxGeometry(2.3, 2.3, 2.3);
    const head = createHeadGeometry(2.3);
    expect(head.groups).toHaveLength(2);
    // BoxGeometry's sides: right, left, top, bottom, front, back.
    const wanted = [
      [0, 1, 4, 5],
      [2, 3],
    ];
    for (const name of ["position", "normal", "uv"]) {
      const before = corners(original, name);
      const after = corners(head, name);
      head.groups.forEach(({ start, count, materialIndex }) => {
        const sides = original.groups.filter((side) =>
          wanted[materialIndex!].includes(side.materialIndex!)
        );
        expect(after.slice(start, start + count)).toEqual(
          sides.flatMap((side) =>
            before.slice(side.start, side.start + side.count)
          )
        );
      });
    }
  });
});

describe("pickPillar", () => {
  it("finds the pillar three.js finds", () => {
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const { mesh } = createPillars(21 * 21);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < mesh.count; i++) {
      const [x, z] = [(i % 21) - 10, Math.floor(i / 21) - 10];
      const y = 12 - Math.max(Math.abs(x), Math.abs(z)) + random();
      mesh.setMatrixAt(i, matrix.makeTranslation(x, y, z));
    }
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 6, 0), 18);
    const object = new THREE.Group();
    object.add(mesh);
    object.scale.setScalar(0.45);
    object.position.set(2, -3.4, 0);
    object.rotation.y = 0.7;
    object.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(32, 1.6, 0.1, 160);
    camera.position.set(0, 11, 24);
    camera.lookAt(0, 1.85, 0);
    camera.updateMatrixWorld();

    const raycaster = new THREE.Raycaster();
    let hits = 0;
    for (let n = 0; n < 600; n++) {
      const point = new THREE.Vector2(random() * 2 - 1, random() * 2 - 1);
      raycaster.setFromCamera(point, camera);
      const expected = raycaster.intersectObject(mesh)[0]?.instanceId ?? -1;
      expect(pickPillar(raycaster.ray, mesh)).toBe(expected);
      if (expected >= 0) hits++;
    }
    expect(hits).toBeGreaterThan(100);
    expect(hits).toBeLessThan(600);
  });
});

describe("the scenes' buffers", () => {
  it("multisamples only the buffer the scene is drawn into", () => {
    const renderer = { getPixelRatio: () => 1 } as THREE.WebGLRenderer;
    const composer = createComposer(renderer, 4);
    // RenderPass and the bloom draw into the read buffer.
    expect(composer.readBuffer).toBe(composer.renderTarget2);
    expect(composer.renderTarget2).toMatchObject({
      samples: 4,
      depthBuffer: true,
      resolveDepthBuffer: false,
    });
    expect(composer.renderTarget1).toMatchObject({
      samples: 0,
      depthBuffer: false,
    });
  });

  it("gives the WebGL context back once the canvas has left the page", () => {
    const domElement = document.createElement("canvas");
    const renderer = {
      domElement,
      dispose: vi.fn(),
      forceContextLoss: vi.fn(),
    };
    document.body.append(domElement);
    releaseRenderer(renderer as unknown as THREE.WebGLRenderer);
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(renderer.forceContextLoss).not.toHaveBeenCalled();
    domElement.remove();
    releaseRenderer(renderer as unknown as THREE.WebGLRenderer);
    expect(renderer.forceContextLoss).toHaveBeenCalledTimes(1);
  });
});
