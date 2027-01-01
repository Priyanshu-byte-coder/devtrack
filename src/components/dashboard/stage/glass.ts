import * as THREE from "three";

/**
 * Dark glass blocks that light up: `glow` 0 is nearly black, 1 is lit in the
 * block's own colour. A `depth` above 1 makes pillars whose light runs down
 * from the top, for floors and piles.
 */
export function createGlass(count: number, depth = 1) {
  const geometry = new THREE.BoxGeometry(0.94, depth, 0.94);
  if (depth > 1) geometry.translate(0, -depth / 2, 0);
  const glow = new THREE.InstancedBufferAttribute(
    new Float32Array(count),
    1
  ).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("glow", glow);
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.3,
    metalness: 0.2,
  });
  const sides = depth > 1 ? "exp(-vDown * 2.2) * .4" : ".62";
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float glow; varying float vGlow, vTop, vDown;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vGlow = glow; vTop = step(.5, normal.y); vDown = max(0., -position.y);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vGlow, vTop, vDown;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb *= .1 + min(vGlow, 1.) * .35;`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * mix(.02 + vGlow * ${sides}, .05 + vGlow * 1.25, vTop);`
      );
  };
  // Both depths have the same source text for three.js's program cache.
  material.customProgramCacheKey = () => `glass-${depth}`;
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  return { mesh, glow };
}

/** A wide floor of dark pillars, a little uneven, that light can run across. */
export function createGround(
  columns: number,
  rows: number,
  color: string,
  random: () => number
) {
  const glass = createGlass(columns * rows, 3);
  const matrix = new THREE.Matrix4();
  const tint = new THREE.Color();
  const cells = Array.from({ length: columns * rows }, (_, i) => {
    const x = (i % columns) - (columns - 1) / 2;
    const z = Math.floor(i / columns) - (rows - 1) / 2;
    glass.mesh.setMatrixAt(i, matrix.makeTranslation(x, -random() * 0.35, z));
    glass.mesh.setColorAt(
      i,
      tint.set(color).multiplyScalar(0.8 + random() * 0.4)
    );
    return { x, z, seed: random() };
  });
  return {
    mesh: glass.mesh,
    /** How lit every pillar is, from its place and a random number of its own. */
    light(at: (x: number, z: number, seed: number) => number) {
      cells.forEach((cell, i) =>
        glass.glow.setX(i, at(cell.x, cell.z, cell.seed))
      );
      glass.glow.needsUpdate = true;
    },
  };
}
