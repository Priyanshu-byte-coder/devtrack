import * as THREE from "three";
import type { StagePlayer } from "../stagePlayers";

const at = new THREE.Vector3();

/**
 * Names over the scene as real text, so they stay sharp however low the
 * canvas resolution goes. They link to profiles; the stage is hidden from
 * assistive technology and the board below has the same links, so they're
 * left out of the tab order.
 */
export function createTags(canvas: HTMLCanvasElement) {
  const layer = document.createElement("div");
  layer.className = "lb-signs";
  canvas.parentElement!.append(layer);

  return {
    /** `kind` sets the look: "1" to "3", "fan" (shows on hover) or "guest". */
    add(player: StagePlayer, kind: string) {
      const link = document.createElement("a");
      link.href = `/u/${encodeURIComponent(player.username.toLowerCase())}`;
      link.tabIndex = -1;
      link.className = "lb-sign";
      link.dataset.kind = kind;
      if (player.tier) link.dataset.tier = player.tier;
      const plate = document.createElement("span");
      const part = (tag: string, text: string) => {
        const element = document.createElement(tag);
        element.textContent = text;
        plate.append(element);
      };
      if (player.rank !== null) part("b", String(player.rank));
      part("span", player.isYou ? "You" : player.username);
      if (player.value && kind !== "fan") part("i", player.value);
      link.append(plate);
      layer.append(link);
      return {
        /** Follows a point `up` above the object's feet. */
        follow(
          object: THREE.Object3D,
          up: number,
          camera: THREE.Camera,
          shown: boolean
        ) {
          link.hidden = !shown;
          if (!shown) return;
          at.set(0, up, 0);
          object.localToWorld(at).project(camera);
          const x = ((at.x + 1) / 2) * layer.clientWidth;
          const y = ((1 - at.y) / 2) * layer.clientHeight;
          link.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        },
        remove: () => link.remove(),
      };
    },
    dispose: () => layer.remove(),
  };
}

export type Tag = ReturnType<ReturnType<typeof createTags>["add"]>;
