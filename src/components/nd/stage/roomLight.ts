import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** The soft light of a room, which every scene's blocks reflect a little. */
export interface RoomLight {
  /** Draws the room. Blocks the page for a moment. */
  build(renderer: THREE.WebGLRenderer): void;
  dispose(): void;
}

/** Edge of the room's picture, in pixels, and of its smallest, blurriest copy. */
const SIZE = 256;
const SMALLEST = 8;

/**
 * Gives the scene its room light in two steps. An empty stand-in comes first,
 * so the scene's shaders can be built while the room itself is drawn: they
 * only depend on there being such a light.
 */
export function createRoomLight(scene: THREE.Scene): RoomLight {
  let target = new THREE.WebGLCubeRenderTarget(SIZE);
  // The size and number of copies are written into the shaders, so they must
  // match what PMREMGenerator makes (test/room-light.test.ts).
  for (let size = SIZE; size >= SMALLEST; size /= 2)
    target.texture.mipmaps.push({ width: size, height: size } as never);
  target.texture.isPMREMTexture = true;
  scene.environment = target.texture;
  scene.environmentIntensity = 0.2;
  let built = false;
  return {
    build(renderer) {
      if (built) return;
      built = true;
      const pmrem = new THREE.PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      const drawn = pmrem.fromScene(room, 0.04, 0.1, 100, { size: SIZE });
      room.dispose();
      pmrem.dispose();
      target.dispose();
      target = drawn;
      scene.environment = target.texture;
    },
    dispose: () => target.dispose(),
  };
}
