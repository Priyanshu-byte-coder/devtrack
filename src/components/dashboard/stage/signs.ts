import * as THREE from "three";
import "./stage.css";

const at = new THREE.Vector3();

/**
 * Names over a scene as real text, so they stay sharp however low the canvas
 * resolution goes. The stage is hidden from assistive technology: whatever a
 * sign says is also on the page.
 */
export function createSigns(canvas: HTMLCanvasElement) {
  const layer = document.createElement("div");
  layer.className = "dash-signs";
  canvas.parentElement!.append(layer);

  return {
    add() {
      const sign = document.createElement("div");
      const plate = document.createElement("span");
      const name = document.createElement("span");
      const value = document.createElement("b");
      plate.append(name, value);
      sign.append(plate);
      layer.append(sign);
      sign.hidden = true;
      return {
        write(text: string, number: string, tone: string) {
          name.textContent = text;
          name.hidden = !text;
          value.textContent = number;
          sign.style.setProperty("--tone", tone);
        },
        /** Points at `up` above the object's origin. */
        follow(
          object: THREE.Object3D,
          up: number,
          camera: THREE.Camera,
          shown: boolean
        ) {
          sign.hidden = !shown;
          if (!shown) return;
          object.localToWorld(at.set(0, up, 0)).project(camera);
          const half = plate.offsetWidth / 2 + 8;
          const width = layer.clientWidth;
          const x = Math.min(
            width - half,
            Math.max(half, ((at.x + 1) / 2) * width)
          );
          const y = Math.max(44, ((1 - at.y) / 2) * layer.clientHeight);
          sign.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        },
      };
    },
    dispose: () => layer.remove(),
  };
}

export type Sign = ReturnType<ReturnType<typeof createSigns>["add"]>;
