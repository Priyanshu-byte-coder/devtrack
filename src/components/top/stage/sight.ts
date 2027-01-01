import * as THREE from "three";
import type { Sight, Tile } from "@/components/buddy/flight";
import { BIT_HEIGHT } from "@/components/landing/arcade/stage/bit";

const feet = new THREE.Vector3();
const middle = new THREE.Vector3();
const head = new THREE.Vector3();
const eye = new THREE.Vector3();
const front = new THREE.Vector3();
const size = new THREE.Vector3();
const corner = new THREE.Vector3();

/** Where a point of the scene is on the page. */
const pixel = (point: THREE.Vector3, camera: THREE.Camera, box: DOMRect) => {
  point.project(camera);
  return {
    x: box.left + ((point.x + 1) / 2) * box.width,
    y: box.top + ((1 - point.y) / 2) * box.height,
  };
};

/**
 * How Bit looks in a scene right now, in the page's own pixels, so another
 * picture can go on with him without a jump. `bit` is his root, or anything
 * else that stands where he would.
 */
export function sightOf(
  bit: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
  canvas: HTMLCanvasElement
): Sight {
  bit.updateWorldMatrix(true, false);
  camera.updateWorldMatrix(true, false);
  bit.getWorldPosition(feet);
  const tall = BIT_HEIGHT * bit.getWorldScale(size).y;
  middle.copy(feet).setY(feet.y + tall / 2);
  head.copy(feet).setY(feet.y + tall);
  bit.getWorldDirection(front);

  const box = canvas.getBoundingClientRect();
  const depth = -eye.copy(middle).applyMatrix4(camera.matrixWorldInverse).z;
  const reach = Math.tan((camera.fov * Math.PI) / 360) * depth;
  camera.getWorldPosition(eye).sub(middle);

  const { x, y } = pixel(feet, camera, box);
  const top = pixel(head, camera, box);
  return {
    x,
    y,
    height: (tall * box.height) / 2 / reach,
    yaw: Math.atan2(front.x, front.z) - Math.atan2(eye.x, eye.z),
    pitch: Math.atan2(eye.y, Math.hypot(eye.x, eye.z)),
    lean: Math.atan2(top.x - x, y - top.y),
  };
}

/** The same for something that lies in the scene, around a point of `object`. */
export function tileOf(
  object: THREE.Object3D,
  [x, y, z]: [number, number, number],
  [width, depth]: [number, number],
  camera: THREE.PerspectiveCamera,
  canvas: HTMLCanvasElement
): Tile {
  object.updateWorldMatrix(true, false);
  camera.updateWorldMatrix(true, false);
  const box = canvas.getBoundingClientRect();
  const at = (dx: number, dz: number) =>
    pixel(object.localToWorld(corner.set(x + dx, y, z + dz)), camera, box);
  const from = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: b.x - a.x,
    y: b.y - a.y,
  });
  return {
    ...at(0, 0),
    right: from(at(-width / 2, 0), at(width / 2, 0)),
    up: from(at(0, depth / 2), at(0, -depth / 2)),
  };
}
