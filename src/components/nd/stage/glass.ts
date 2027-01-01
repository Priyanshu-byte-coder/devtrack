import * as THREE from "three";

/** One block, in the units of the mesh it belongs to. */
export interface GlassBlock {
  x: number;
  /** Height of its top. */
  y: number;
  z: number;
  /** How far it reaches down from the top. */
  h: number;
  /** Width and depth. Zero hides it. */
  size: number;
  glow: number;
  color: THREE.Color;
}

export const newBlock = (): GlassBlock => ({
  x: 0,
  y: 0,
  z: 0,
  h: 1,
  size: 1,
  glow: 0,
  color: new THREE.Color(),
});

/**
 * Blocks of dark glass, any height each. `glow` lights the top like a lamp
 * and runs down the sides. `fade` says how fast it dies on the way down: low
 * for walls, which are seen from the front, higher for things seen from above.
 */
export function createGlass(count: number, fade = 1.1) {
  const geometry = new THREE.BoxGeometry(0.93, 1, 0.93);
  geometry.translate(0, -0.5, 0);
  const glow = new THREE.InstancedBufferAttribute(
    new Float32Array(count),
    1
  ).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("glow", glow);
  const fall = { value: fade };
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.45,
    metalness: 0.2,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fall = fall;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float glow; varying float vGlow, vTop, vDown;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vGlow = glow; vTop = step(.5, normal.y);
        vDown = -position.y * length(instanceMatrix[1].xyz);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vGlow, vTop, vDown; uniform float fall;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb *= .07;`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float side = .018 + vGlow * .62 * exp(-vDown * fall);
        totalEmissiveRadiance += vColor.rgb * mix(side, .05 + vGlow * 1.5, vTop)
          + vec3(1.) * vTop * vGlow * vGlow * .08;`
      );
  };
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const matrix = new THREE.Matrix4();

  return {
    mesh,
    fall,
    set(i: number, block: GlassBlock) {
      const size = Math.max(block.size, 0.0001);
      matrix.makeScale(
        size,
        Math.max(block.h, 0.0001) * Math.min(1, size),
        size
      );
      matrix.setPosition(block.x, block.y, block.z);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, block.color);
      glow.setX(i, block.glow);
    },
    /** Call once a frame, after the last `set`. */
    commit() {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      glow.needsUpdate = true;
    },
  };
}

export const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
export const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 4);
/** The same number from 0 to 1 every time for the same input. */
export const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
