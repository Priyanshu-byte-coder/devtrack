import * as THREE from "three";
import type { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

/** What changes in a scene when the sun comes up. */
interface Sky {
  canvas: HTMLCanvasElement;
  scene: THREE.Scene;
  key: THREE.Light;
  rims: THREE.Light[];
  bloom: UnrealBloomPass;
  /** Uniforms of the backdrop, floor and last pass, which all have `day`. */
  shaders: Array<Record<string, THREE.IUniform>>;
}

/** Seconds from night to day. */
const DAWN = 1.5;

/**
 * Lights a scene for the page's theme, and lets the sun rise or set when that
 * changes. Call the result every frame. Scenes inside `.night` stay dark.
 */
export function createDaylight({
  canvas,
  scene,
  key,
  rims,
  bloom,
  shaders,
}: Sky): (dt: number) => void {
  const night = canvas.closest(".night") !== null;
  const root = document.documentElement;
  const dark = {
    key: key.intensity,
    rims: rims.map((light) => light.intensity),
    room: scene.environmentIntensity,
    bloom: bloom.strength,
  };
  const { lerp, smootherstep } = THREE.MathUtils;
  const target = () => (!night && root.dataset.theme === "light" ? 1 : 0);
  let at = target();
  let drawn = -1;

  return (dt) => {
    const step = target() - at;
    at += THREE.MathUtils.clamp(step, -dt / DAWN, dt / DAWN);
    if (at === drawn) return;
    drawn = at;
    const day = smootherstep(at, 0, 1);
    key.intensity = lerp(dark.key, 2.7, day);
    rims.forEach((light, i) => {
      light.intensity = lerp(dark.rims[i], dark.rims[i] * 0.3, day);
    });
    scene.environmentIntensity = lerp(dark.room, 0.42, day);
    bloom.strength = lerp(dark.bloom, 0.04, day);
    for (const uniforms of shaders) uniforms.day.value = day;
  };
}
