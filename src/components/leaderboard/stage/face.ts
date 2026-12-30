import * as THREE from "three";

/** Avatars are redrawn this many pixels wide, so faces look built of blocks. */
const FACE = 32;

/** A player's avatar as a block texture, plain `color` until it has loaded. */
export function createFace(avatarUrl: string, color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = FACE;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, FACE, FACE);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.onload = () => {
    ctx.drawImage(image, 0, 0, FACE, FACE);
    map.needsUpdate = true;
  };
  image.src = avatarUrl;
  // Lit from inside a little, so a face is never in the dark.
  const material = new THREE.MeshStandardMaterial({
    map,
    emissive: "#ffffff",
    emissiveMap: map,
    emissiveIntensity: 0.22,
    roughness: 0.6,
  });
  return {
    material,
    dispose() {
      image.onload = null;
      map.dispose();
      material.dispose();
    },
  };
}
