import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";

/**
 * The composer with only the buffers our passes need. The scene and its bloom
 * are drawn into `renderTarget2`. `renderTarget1` just gets one full-screen
 * picture, so it does without multisampling and depth, and nothing reads the
 * depth after a resolve.
 */
export function createComposer(renderer: THREE.WebGLRenderer, samples: number) {
  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples,
      resolveDepthBuffer: false,
    })
  );
  composer.renderTarget1.samples = 0;
  composer.renderTarget1.depthBuffer = false;
  return composer;
}
