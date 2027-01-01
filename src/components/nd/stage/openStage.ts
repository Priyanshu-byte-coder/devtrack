import * as THREE from "three";

/** A renderer set up the way every scene needs it. */
export interface OpenStage {
  renderer: THREE.WebGLRenderer;
  /** Integrated and phone GPUs: fewer blocks, smaller shadows. */
  light: boolean;
  /**
   * Drawn by the CPU, because the browser won't use the GPU (common on
   * Linux, where drivers are often blocklisted): smallest picture, no shadows.
   */
  software: boolean;
  /** The pixel ratio to start at. */
  ratio: number;
  /** The lowest pixel ratio the scene may drop to when frames are slow. */
  minRatio: number;
  /**
   * Call when frames stay too slow at `minRatio`. On a software renderer this
   * gives the scene up for the flat page, here and on later visits; with a GPU
   * it does nothing.
   */
  tooSlow: () => void;
}

/** Average seconds per frame that counts as too slow at the lowest ratio. */
export const SLOW_FRAME = 1 / 20;

/** Remembers that this browser's software renderer couldn't keep up. */
const SLOW_KEY = "devtrack:stage-software-slow";

const SOFTWARE_GPU = /SwiftShader|llvmpipe|softpipe|Software/i;

function remembered(): boolean {
  try {
    return localStorage.getItem(SLOW_KEY) === "1";
  } catch {
    return false;
  }
}

function remember() {
  try {
    localStorage.setItem(SLOW_KEY, "1");
  } catch {
    // Private mode: it's tested again next visit.
  }
}

function create(canvas: HTMLCanvasElement, gpuOnly: boolean) {
  return new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    failIfMajorPerformanceCaveat: gpuOnly,
    powerPreference: "high-performance",
  });
}

/**
 * Opens a canvas for a scene. Throws without WebGL 2, and on a software
 * renderer that was already found too slow in this browser.
 *
 * A GPU is asked for first. Without one, the browser may still draw WebGL on
 * the CPU; the scene then runs at its lightest, and `tooSlow` hands the page
 * back to its flat version if even that can't keep up.
 */
export function openStage(
  canvas: HTMLCanvasElement,
  onTooSlow: () => void = () => {}
): OpenStage {
  let renderer: THREE.WebGLRenderer;
  let caveat = false;
  try {
    renderer = create(canvas, true);
  } catch {
    // A failed request leaves the canvas without a context, so it can ask again.
    if (remembered()) throw new Error("Software rendering was too slow here");
    renderer = create(canvas, false);
    caveat = true;
  }
  // Asking for a shader's error log makes the browser wait for the driver.
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  const software = caveat || SOFTWARE_GPU.test(gpu);
  if (software && !caveat && remembered()) {
    renderer.dispose();
    throw new Error("Software rendering was too slow here");
  }
  const light =
    software ||
    /Intel|Iris|Mali|Adreno|PowerVR|Apple GPU|Vega|Basic/i.test(gpu);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  // Shadows cost a second pass over every block: too much for a CPU.
  renderer.shadowMap.enabled = !software;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  let gaveUp = false;
  return {
    renderer,
    light,
    software,
    // Software starts at its floor, so a slow one is found out in a second.
    ratio: Math.min(devicePixelRatio || 1, software ? 0.5 : light ? 1 : 1.5),
    minRatio: software ? 0.5 : 0.65,
    tooSlow: () => {
      if (!software || gaveUp) return;
      gaveUp = true;
      remember();
      // Not from inside the frame that noticed: it is still drawing.
      setTimeout(onTooSlow);
    },
  };
}
