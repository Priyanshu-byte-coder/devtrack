import * as THREE from "three";

/**
 * A layer for signs. The floor's mirror doesn't see it, so there are no
 * back-to-front copies; a stage turns it on for its own camera.
 */
export const UNREFLECTED = 1;

/** A lettered plate that always faces the camera and is never covered. */
export function createSign(text: string, background: string, font: string) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  ctx.font = `104px ${font}`;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 64;
  canvas.height = 128;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#05060c";
  ctx.font = `104px ${font}`;
  ctx.fillText(text, 32, 98);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map, depthTest: false })
  );
  // Keeps the colour solid after tone mapping.
  sprite.material.color.setScalar(1.35);
  sprite.renderOrder = 5;
  return {
    sprite,
    setHeight(height: number) {
      sprite.scale.set((height * canvas.width) / canvas.height, height, 1);
    },
    dispose() {
      map.dispose();
      sprite.material.dispose();
    },
  };
}

export const gameFont = () =>
  getComputedStyle(document.body).getPropertyValue("--font-game").trim() ||
  "monospace";
