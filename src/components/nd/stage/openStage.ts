import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { releaseRenderer } from "./releaseRenderer";

/** A renderer with the light every scene shares, before the scene itself. */
export interface OpenStage {
  renderer: THREE.WebGLRenderer;
  environment: THREE.WebGLRenderTarget | THREE.WebGLCubeRenderTarget;
  /** Integrated and phone GPUs: fewer blocks, smaller shadows. */
  light: boolean;
  /** Only for a stage that no scene took over. */
  close(): void;
}

/** Lets clicks, scrolling and painting go first. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve));

/**
 * Opens a canvas for a scene, in steps short enough that the page keeps
 * answering. Throws without WebGL 2 (or with only software rendering).
 */
export async function openStage(canvas: HTMLCanvasElement): Promise<OpenStage> {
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
  await breathe();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  await breathe();

  return {
    renderer,
    environment,
    light,
    close() {
      environment.dispose();
      releaseRenderer(renderer);
    },
  };
}
