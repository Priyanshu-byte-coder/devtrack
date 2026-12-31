import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** The soft light of a room, which every scene's blocks reflect a little. */
export interface RoomLight {
  /** Draws the room. Blocks the page for a moment. */
  build(renderer: THREE.WebGLRenderer): void;
  dispose(): void;
}

/**
 * Gives the scene its room light in two steps. An empty stand-in comes first,
 * so the scene's shaders can be built while the room itself is drawn: they
 * only depend on there being such a light.
 */
export function createRoomLight(scene: THREE.Scene): RoomLight {
  let target = new THREE.WebGLCubeRenderTarget(1, {
    type: THREE.HalfFloatType,
    generateMipmaps: false,
  });
  target.texture.isPMREMTexture = true;
  scene.environment = target.texture;
  scene.environmentIntensity = 0.2;
  return {
    build(renderer) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      const built = pmrem.fromScene(room, 0.04);
      room.dispose();
      pmrem.dispose();
      target.dispose();
      target = built;
      scene.environment = target.texture;
    },
    dispose: () => target.dispose(),
  };
}
