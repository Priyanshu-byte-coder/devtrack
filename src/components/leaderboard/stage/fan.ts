import * as THREE from "three";
import { TIER_COLORS } from "@/components/landing/arcade/stage/formations";
import type { StagePlayer } from "../stagePlayers";
import { createFace } from "./face";

const head = new THREE.BoxGeometry(1.9, 1.9, 1.9);
const foot = new THREE.BoxGeometry(0.55, 0.45, 0.7);

/** Anyone below the top three: a face on two feet, about 2.4 tall. */
export function createFan(player: StagePlayer) {
  const color = TIER_COLORS[player.tier ?? "bronze"];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const face = createFace(player.avatarUrl, color);
  const plain = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
  const cube = new THREE.Mesh(head, [
    face.material,
    face.material,
    plain,
    plain,
    face.material,
    face.material,
  ]);
  cube.position.y = 1.4;
  body.add(cube);
  for (const x of [-0.45, 0.45]) {
    const mesh = new THREE.Mesh(foot, plain);
    mesh.position.set(x, 0.225, 0.1);
    body.add(mesh);
  }

  return {
    root,
    body,
    dispose() {
      root.removeFromParent();
      face.dispose();
      plain.dispose();
    },
  };
}
