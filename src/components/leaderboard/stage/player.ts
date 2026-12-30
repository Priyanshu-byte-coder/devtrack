import * as THREE from "three";
import type { StagePlayer } from "../stagePlayers";
import { createFace } from "./face";
import { createHeadGeometry } from "./headGeometry";

const MEDALS = ["#ffc52e", "#cdd8ee", "#f0883e"];

function box(
  parent: THREE.Object3D,
  size: [number, number, number],
  at: [number, number, number],
  material: THREE.Material
) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...at);
  parent.add(mesh);
  return mesh;
}

/** One of the top three: a block figure in medal colour with their avatar. */
export function createPlayer(player: StagePlayer, place: number) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const suit = new THREE.MeshStandardMaterial({
    color: MEDALS[place - 1],
    roughness: 0.45,
  });
  const dark = new THREE.MeshStandardMaterial({ color: "#1a2036" });
  box(body, [0.62, 0.7, 0.62], [-0.42, 0.35, 0], dark);
  box(body, [0.62, 0.7, 0.62], [0.42, 0.35, 0], dark);
  box(body, [1.5, 1.3, 0.9], [0, 1.35, 0], suit);
  const arm = (side: number) => {
    const joint = new THREE.Group();
    joint.position.set(side * 1, 1.95, 0);
    box(joint, [0.46, 1.25, 0.6], [0, -0.55, 0], suit);
    body.add(joint);
    return joint;
  };
  const arms = [arm(-1), arm(1)];

  const { material: face, dispose: disposeFace } = createFace(
    player.avatarUrl,
    MEDALS[place - 1]
  );
  const head = new THREE.Mesh(createHeadGeometry(2.3), [face, dark]);
  head.position.set(0, 3.2, 0);
  body.add(head);

  if (place === 1) {
    const gold = new THREE.MeshStandardMaterial({
      color: "#ffd23d",
      emissive: "#ffae00",
      emissiveIntensity: 0.55,
      roughness: 0.3,
    });
    for (let side = 0; side < 4; side++) {
      const wall = new THREE.Group();
      wall.rotation.y = (side * Math.PI) / 2;
      box(wall, [2.5, 0.45, 0.28], [0, 1.4, 1.12], gold);
      for (const x of [-1.11, 0, 1.11])
        box(
          wall,
          [0.34, x ? 0.55 : 0.8, 0.28],
          [x, x ? 1.8 : 1.95, 1.12],
          gold
        );
      head.add(wall);
    }
  }

  return {
    root,
    /** Where the name goes, above the head or the crown. */
    height: place === 1 ? 6.2 : 4.9,
    update(t: number, yaw: number, cheer: number) {
      body.rotation.y = yaw + Math.sin(t * 0.7 + place) * 0.22;
      const bounce = Math.abs(Math.sin(t * 2.2 + place * 1.3));
      body.position.y = bounce * 0.12 + cheer * 1.1;
      arms[0].rotation.z = -0.15 - cheer * 2.5;
      arms[1].rotation.z =
        0.15 + (place === 1 ? 2.3 + Math.sin(t * 5) * 0.3 : cheer * 2.5);
    },
    dispose() {
      root.removeFromParent();
      disposeFace();
      root.traverse((part) => {
        if (!(part instanceof THREE.Mesh)) return;
        part.geometry.dispose();
        [part.material].flat().forEach((m: THREE.Material) => m.dispose());
      });
    },
  };
}
