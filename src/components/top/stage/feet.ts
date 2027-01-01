import * as THREE from "three";
import type { Sight } from "@/components/buddy/flight";

/** The soft shadow at his feet. */
export function createShade() {
  const picture = document.createElement("canvas");
  picture.width = picture.height = 64;
  const brush = picture.getContext("2d")!;
  const fade = brush.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, "rgb(0 0 0 / 0.75)");
  fade.addColorStop(0.55, "rgb(0 0 0 / 0.42)");
  fade.addColorStop(1, "rgb(0 0 0 / 0)");
  brush.fillStyle = fade;
  brush.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(picture);
  const material = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(13, 9), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = -1;
  return {
    mesh,
    /** Beside and above him, in blocks. */
    set(x: number, y: number, strength: number) {
      mesh.position.set(x, y, 0);
      material.opacity = strength;
      mesh.visible = strength > 0.01;
    },
    dispose: () => map.dispose(),
  };
}

const CRUMBS = 14;

/** Blocks that fly up where he lands. */
export function createDust(random: () => number) {
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ roughness: 0.6 }),
    CRUMBS
  );
  mesh.frustumCulled = false;
  const tint = new THREE.Color();
  mesh.setColorAt(0, tint);
  const crumbs = Array.from({ length: CRUMBS }, (_, i) => {
    const angle = (i / CRUMBS) * Math.PI * 2;
    return {
      x: Math.cos(angle) * (16 + random() * 12),
      y: 14 + random() * 16,
      z: Math.sin(angle) * 9 + 5,
      size: 0.9 + random() * 0.9,
      spin: 4 + random() * 9,
    };
  });
  const dummy = new THREE.Object3D();
  let begun = -9;
  let origin: Sight | null = null;
  return {
    mesh,
    puff(color: string, at: Sight, clock: number) {
      begun = clock;
      origin = { ...at };
      crumbs.forEach((_, i) =>
        mesh.setColorAt(i, tint.set(color).multiplyScalar(0.8 + random() * 0.5))
      );
      mesh.instanceColor!.needsUpdate = true;
    },
    /** Stays where it was while he moves on. */
    update(clock: number, sight: Sight, scale: number) {
      const age = clock - begun;
      mesh.visible = age < 0.6 && origin !== null;
      if (!mesh.visible || !origin) return;
      mesh.position.set(
        (origin.x - sight.x) / scale,
        (sight.y - origin.y) / scale,
        0
      );
      mesh.scale.setScalar(origin.height / sight.height);
      crumbs.forEach((crumb, i) => {
        dummy.position.set(
          crumb.x * age,
          Math.max(0.4, crumb.y * age - 46 * age * age),
          crumb.z * age
        );
        dummy.rotation.set(age * crumb.spin, age * crumb.spin * 0.7, 0);
        dummy.scale.setScalar(
          crumb.size * (1 - THREE.MathUtils.smoothstep(age, 0, 0.6))
        );
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose: () => mesh.dispose(),
  };
}
