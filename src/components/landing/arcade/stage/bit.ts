import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/** Bit is 16 blocks tall with his cap on; scale by size / BIT_HEIGHT. */
export const BIT_HEIGHT = 16;

const COLORS = {
  cap: "#25d366",
  brim: "#0f7a38",
  skin: "#f8c493",
  shade: "#d98f5c",
  hoodie: "#2f7bff",
  hem: "#174fd0",
  zip: "#ffd21a",
  trousers: "#3b4963",
  white: "#c9d2e4",
  hair: "#2a1c1a",
} as const;

type Color = keyof typeof COLORS;
type Cell = [x: number, y: number, z: number, color: Color];

function box(
  [x0, x1]: [number, number],
  [y0, y1]: [number, number],
  [z0, z1]: [number, number],
  color: Color | ((x: number, y: number, z: number) => Color)
): Cell[] {
  const cells: Cell[] = [];
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++)
        cells.push([
          x,
          y,
          z,
          typeof color === "function" ? color(x, y, z) : color,
        ]);
  return cells;
}

const NEIGHBOURS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export interface BitModel {
  /** Placed and scaled on screen; its origin is Bit's feet. */
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  mouth: THREE.Mesh;
  eyes: THREE.Group[];
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}

/** The mascot from buddy/sprites.ts, rebuilt as jointed blocks. */
export function createBit(random: () => number): BitModel {
  const geometry = new RoundedBoxGeometry(1, 1, 1, 1, 0.07);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.4 });

  const part = (cells: Cell[], pivot: [number, number, number]) => {
    const filled = new Map(cells.map((c) => [`${c[0]},${c[1]},${c[2]}`, c]));
    // Blocks boxed in on every side are never seen.
    const visible = [...filled.values()].filter(([x, y, z]) =>
      NEIGHBOURS.some(([a, b, c]) => !filled.has(`${x + a},${y + b},${z + c}`))
    );
    const mesh = new THREE.InstancedMesh(geometry, material, visible.length);
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    visible.forEach(([x, y, z, c], i) => {
      mesh.setMatrixAt(
        i,
        matrix.makeTranslation(x - pivot[0], y - pivot[1], z - pivot[2])
      );
      // A small value shift per block, so flat areas read as built of blocks.
      mesh.setColorAt(
        i,
        color.set(COLORS[c]).multiplyScalar(0.93 + random() * 0.14)
      );
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const group = new THREE.Group();
    group.position.set(...pivot);
    group.add(mesh);
    return group;
  };

  const head = part(
    [
      ...box([-3, 3], [8, 11], [-3, 3], (x, y, z) =>
        (z < -1 && y > 8) || (Math.abs(x) === 3 && z < 1 && y > 9)
          ? "hair"
          : "skin"
      ),
      [0, 8, 3, "shade"],
    ],
    [0, 8, 0]
  );

  const cap = part(
    [
      ...box([-3, 3], [12, 12], [-3, 3], "brim"),
      ...box([-3, 3], [13, 13], [-3, 3], "cap"),
      ...box([-2, 2], [14, 14], [-2, 2], "cap"),
      ...box([-3, 3], [12, 12], [4, 5], "brim"),
      ...box([-2, 2], [12, 12], [6, 6], "brim"),
      [0, 13, 3, "white"],
      [0, 15, 0, "white"],
    ],
    [0, 12, 0]
  );
  cap.position.set(0, 4, 0);
  cap.rotation.y = 0.42; // worn a little sideways, like the sprite
  cap.scale.setScalar(1.03);
  head.add(cap);

  const eyeGeometry = new RoundedBoxGeometry(1.1, 1.5, 0.5, 2, 0.12);
  const eyeMaterial = new THREE.MeshStandardMaterial({
    color: "#0a0d16",
    roughness: 0.55,
  });
  const glintGeometry = new THREE.BoxGeometry(0.34, 0.34, 0.1);
  const glintMaterial = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  const eyes = [-2, 2].map((x) => {
    const eye = new THREE.Group();
    const glint = new THREE.Mesh(glintGeometry, glintMaterial);
    glint.position.set(0.2, 0.36, 0.26);
    eye.add(new THREE.Mesh(eyeGeometry, eyeMaterial), glint);
    eye.position.set(x, 1.9, 3.42);
    head.add(eye);
    return eye;
  });

  const mouth = new THREE.Mesh(
    new RoundedBoxGeometry(1.5, 0.5, 0.4, 2, 0.1),
    new THREE.MeshStandardMaterial({ color: "#6b2a20", roughness: 0.6 })
  );
  mouth.position.set(0, 0.25, 3.42);
  head.add(mouth);

  const torso = part(
    [
      ...box([-2, 2], [4, 7], [-2, 1], (x, y, z) =>
        z === 1 && x === 0 ? "zip" : y === 4 ? "hem" : "hoodie"
      ),
      ...box([-2, 2], [6, 7], [-3, -3], "hem"),
      [-1, 7, 2, "hem"],
      [1, 7, 2, "hem"],
    ],
    [0, 0, 0]
  );
  const arm = (side: 1 | -1) =>
    part(
      box(side > 0 ? [3, 4] : [-4, -3], [3, 7], [-1, 0], (_x, y) =>
        y === 3 ? "skin" : y === 4 ? "hem" : "hoodie"
      ),
      [3 * side, 7, -0.5]
    );
  const leg = (side: 1 | -1) => {
    const x: [number, number] = side > 0 ? [1, 2] : [-2, -1];
    return part(
      [
        ...box(x, [1, 3], [-1, 0], "trousers"),
        ...box(x, [0, 0], [-1, 1], "white"),
      ],
      [1.5 * side, 3.5, -0.5]
    );
  };

  const [armL, armR, legL, legR] = [arm(-1), arm(1), leg(-1), leg(1)];
  const body = new THREE.Group();
  body.add(head, torso, armL, armR, legL, legR);
  body.position.y = 0.5;
  const root = new THREE.Group();
  root.add(body);
  return { root, body, head, mouth, eyes, armL, armR, legL, legR };
}
