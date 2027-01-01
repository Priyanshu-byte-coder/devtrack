import * as THREE from "three";
import type { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { RoomLight } from "./roomLight";

/**
 * Builds a scene's shaders, and those of the effects on top of it, in the
 * background where the browser can (KHR_parallel_shader_compile). Resolves
 * when it's safe to draw.
 */
export async function compileScene(
  renderer: THREE.WebGLRenderer,
  composer: EffectComposer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  room: RoomLight,
  signal: AbortSignal
): Promise<void> {
  const effects = passMaterials(renderer, composer);
  const screen = effects.pop();
  // Shaders differ by target, and only the last effect draws to the screen.
  const target = renderer.getRenderTarget();
  const jobs: Promise<unknown>[] = [];
  // Like the effects' own triangle, which has no normals: shaders differ by that.
  const quad = new THREE.PlaneGeometry(2, 2).deleteAttribute("normal");
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const compile = (material: THREE.Material) =>
    jobs.push(renderer.compileAsync(new THREE.Mesh(quad, material), flat));
  try {
    renderer.setRenderTarget(composer.renderTarget2);
    jobs.push(renderer.compileAsync(scene, camera));
    effects.forEach(compile);
    jobs.push(room.prepare(renderer));
    renderer.setRenderTarget(null);
    if (screen) compile(screen);
    await Promise.all(jobs);
  } catch (error) {
    if (process.env.NODE_ENV !== "production") console.warn(error);
    // Then the first frame builds them, as it would have anyway.
  } finally {
    renderer.setRenderTarget(target);
    // Without its light the scene can't be drawn at all.
    if (!signal.aborted) room.build(renderer);
    quad.dispose();
  }
}

/** Every effect's materials, in drawing order. */
function passMaterials(
  renderer: THREE.WebGLRenderer,
  composer: EffectComposer
): THREE.Material[] {
  return composer.passes.flatMap((pass): THREE.Material[] => {
    if (pass instanceof UnrealBloomPass)
      return [
        pass.materialHighPassFilter,
        ...pass.separableBlurMaterials,
        pass.compositeMaterial,
        pass.blendMaterial,
      ];
    if (pass instanceof OutputPass) {
      // What the pass itself sets before its first picture.
      if (renderer.toneMapping === THREE.NeutralToneMapping)
        pass.material.defines = { SRGB_TRANSFER: "", NEUTRAL_TONE_MAPPING: "" };
      return [pass.material];
    }
    return pass instanceof ShaderPass ? [pass.material] : [];
  });
}
