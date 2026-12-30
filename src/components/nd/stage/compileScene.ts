import type * as THREE from "three";
import type { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";

/**
 * Builds a scene's shaders in the background where the browser can
 * (KHR_parallel_shader_compile). Resolves when it's safe to draw.
 */
export async function compileScene(
  renderer: THREE.WebGLRenderer,
  composer: EffectComposer,
  scene: THREE.Scene,
  camera: THREE.Camera
): Promise<void> {
  // Shaders differ by target, and the composer never draws to the screen.
  const target = renderer.getRenderTarget();
  renderer.setRenderTarget(composer.renderTarget2);
  try {
    const compiled = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(target);
    await compiled;
  } catch {
    // Then the first frame builds them, as it would have anyway.
  }
}
