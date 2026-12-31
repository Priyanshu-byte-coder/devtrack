import * as THREE from "three";

const at = new THREE.Vector3();

/**
 * A name over the scene as real text, so it stays sharp however low the
 * canvas resolution goes.
 */
export function createLabel(canvas: HTMLCanvasElement) {
  const label = document.createElement("span");
  label.className = "tp-label";
  label.hidden = true;
  canvas.parentElement!.append(label);
  return {
    hide: () => void (label.hidden = true),
    /** At a point in `object`'s own units. */
    show(
      text: string,
      color: string,
      point: [number, number, number],
      object: THREE.Object3D,
      camera: THREE.Camera
    ) {
      label.hidden = false;
      if (label.textContent !== text) label.textContent = text;
      label.style.background = color;
      object.localToWorld(at.set(...point)).project(camera);
      const x = ((at.x + 1) / 2) * canvas.clientWidth;
      const y = ((1 - at.y) / 2) * canvas.clientHeight;
      label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    },
    remove: () => label.remove(),
  };
}
