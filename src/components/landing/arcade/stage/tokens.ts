import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { TOKENS } from "./pixels";

/** Block size next to Bit's, and how far out the symbols circle. */
const VOXEL = 0.44;
const RADIUS = 11.8;
const SPEED = -0.2;
const DEPTH = 2;

/**
 * GitHub's symbols (the mark, commit, pull request, merge, fork, issue and
 * star) built from blocks. They circle Bit in the last section, always
 * turned toward the reader. Units are Bit's own blocks.
 */
export function createTokens() {
  const geometry = new RoundedBoxGeometry(1, 1, 1, 1, 0.08);
  const group = new THREE.Group();
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();

  const tokens = TOKENS.map(({ px, pal }) => {
    const cells = px.flatMap((row, y) =>
      [...row].flatMap((ch, x) => (ch === "." ? [] : [{ x, y, ch }]))
    );
    const mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshStandardMaterial({ roughness: 0.42 }),
      cells.length * DEPTH
    );
    cells.forEach(({ x, y, ch }, i) => {
      for (let z = 0; z < DEPTH; z++) {
        const n = i * DEPTH + z;
        matrix.makeTranslation(
          x - (px[0].length - 1) / 2,
          (px.length - 1) / 2 - y,
          z - (DEPTH - 1) / 2
        );
        mesh.setMatrixAt(n, matrix);
        mesh.setColorAt(n, color.set(pal[ch]));
      }
    });
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    // The GitHub mark has more blocks; it still ends up about as wide.
    return { mesh, shown: 0, size: (VOXEL * 13.5) / px[0].length };
  });

  return {
    group,
    /** `on` brings them in one after another; `t` is the idle clock. */
    update(on: boolean, since: number, t: number, dt: number) {
      tokens.forEach((token, i) => {
        const target = on && since > 0.35 + i * 0.12 ? 1 : 0;
        token.shown += (target - token.shown) * (1 - Math.exp(-6 * dt));
        const { mesh, shown, size } = token;
        mesh.visible = shown > 0.01;
        if (!mesh.visible) return;
        const angle = (i / tokens.length) * Math.PI * 2 + 0.9 + t * SPEED;
        const radius = RADIUS * (1.5 - 0.5 * shown);
        mesh.position.set(
          Math.cos(angle) * radius,
          // Low in front and high behind, so none ever covers his face, and
          // clear of the ring at the sides.
          -Math.sin(angle) * 6 +
            Math.cos(angle) * 4 +
            Math.sin(t * 0.8 + i * 2) * 0.8,
          Math.sin(angle) * radius
        );
        mesh.rotation.set(0, Math.sin(t * 0.7 + i) * 0.4, 0);
        mesh.scale.setScalar(size * shown);
      });
      group.visible = tokens.some((token) => token.mesh.visible);
    },
  };
}
