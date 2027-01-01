import * as THREE from "three";

/**
 * A cube with a face on its four sides (material 0) and a plain top and
 * bottom (material 1). BoxGeometry has a group for each side, which costs six
 * draws; the same triangles in two groups cost two.
 */
export function createHeadGeometry(size: number) {
  const geometry = new THREE.BoxGeometry(size, size, size);
  const index = [...geometry.index!.array];
  const [sides, ends, front] = [
    index.slice(0, 12),
    index.slice(12, 24),
    index.slice(24),
  ];
  geometry.setIndex([...sides, ...front, ...ends]);
  geometry.clearGroups();
  geometry.addGroup(0, 24, 0);
  geometry.addGroup(24, 12, 1);
  return geometry;
}
