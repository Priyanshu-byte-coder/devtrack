import type * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * A rounded block with its shared corners stored once: the same triangles as
 * RoundedBoxGeometry, from about a sixth of the vertices. It has no `uv`, so
 * it can't carry a texture.
 */
export function createBlockGeometry(
  ...size: ConstructorParameters<typeof RoundedBoxGeometry>
): THREE.BufferGeometry {
  const geometry = new RoundedBoxGeometry(...size);
  geometry.deleteAttribute("uv");
  return mergeVertices(geometry);
}
