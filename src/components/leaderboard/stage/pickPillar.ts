import * as THREE from "three";

/** A pillar: `WIDTH` square, `DEPTH` down from the point it's placed at. */
export const PILLAR_WIDTH = 0.93;
export const PILLAR_DEPTH = 3;

const HALF = PILLAR_WIDTH / 2;
const inverse = new THREE.Matrix4();
const local = new THREE.Ray();
const sphere = new THREE.Sphere();

/**
 * The pillar a ray hits first, or -1. Gives what Raycaster.intersectObject
 * would, without testing the triangles of all thousand of them: pillars that
 * only ever move up and down are plain boxes in the mesh's own space.
 */
export function pickPillar(ray: THREE.Ray, mesh: THREE.InstancedMesh) {
  if (mesh.boundingSphere) {
    sphere.copy(mesh.boundingSphere).applyMatrix4(mesh.matrixWorld);
    if (!ray.intersectsSphere(sphere)) return -1;
  }
  local.copy(ray).applyMatrix4(inverse.copy(mesh.matrixWorld).invert());
  const { origin, direction } = local;
  const at = mesh.instanceMatrix.array;
  let nearest = Infinity;
  let hit = -1;
  for (let i = 0; i < mesh.count; i++) {
    const x = at[i * 16 + 12] - origin.x;
    const y = at[i * 16 + 13] - origin.y;
    const z = at[i * 16 + 14] - origin.z;
    // Seen from above, does the ray pass this pillar at all?
    const across = Math.abs(x * direction.z - z * direction.x);
    if (across > HALF * (Math.abs(direction.x) + Math.abs(direction.z)))
      continue;
    let enter = -Infinity;
    let leave = Infinity;
    const slab = (low: number, high: number, along: number) => {
      const a = low / along;
      const b = high / along;
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
    };
    slab(x - HALF, x + HALF, direction.x);
    slab(y - PILLAR_DEPTH, y, direction.y);
    slab(z - HALF, z + HALF, direction.z);
    if (enter > leave || enter < 0 || enter >= nearest) continue;
    nearest = enter;
    hit = i;
  }
  return hit;
}
