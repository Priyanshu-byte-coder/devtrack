import * as THREE from "three";

/** A renderer set up the way every scene needs it. */
export interface OpenStage {
  renderer: THREE.WebGLRenderer;
  /** Integrated and phone GPUs: fewer blocks, smaller shadows. */
  light: boolean;
}

/**
 * Opens a canvas for a scene. Throws without WebGL 2 (or with only software rendering).
 */
export function openStage(canvas: HTMLCanvasElement): OpenStage {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    // Software rendering would crawl: the page shows its flat version then.
    failIfMajorPerformanceCaveat: true,
    powerPreference: "high-performance",
  });
  // Asking for a shader's error log makes the browser wait for the driver.
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  const light = /Intel|Iris|Mali|Adreno|PowerVR|Apple GPU|Vega|Basic/i.test(
    gpu
  );
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  return {
    renderer,
    light,
  };
}
