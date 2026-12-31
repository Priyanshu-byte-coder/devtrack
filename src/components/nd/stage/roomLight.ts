import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** The soft light of a room, which every scene's blocks reflect a little. */
export interface RoomLight {
  /** Starts building the shaders the room is drawn with, in the background. */
  prepare(renderer: THREE.WebGLRenderer): Promise<void>;
  /** Draws the room. Quick once `prepare` is done. */
  build(renderer: THREE.WebGLRenderer): void;
  dispose(): void;
}

/** Edge of the room's picture, in pixels, and of its smallest, blurriest copy. */
const SIZE = 256;
const SMALLEST = 8;

/** Blur of the room, and how near and far it's seen. */
const VIEW = [0.04, 0.1, 100, { size: SIZE }] as const;

/**
 * Gives the scene its room light in two steps. An empty stand-in comes first,
 * so the scene's shaders can be built before the room is drawn: they only
 * depend on there being such a light.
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

  const room = new RoomEnvironment();
  let rehearsal: THREE.PMREMGenerator | undefined;
  let built = false;
  const clean = () => {
    // Shaders live as long as something uses them, so not any earlier.
    rehearsal?.dispose();
    rehearsal = undefined;
    room.dispose();
  };
  return {
    async prepare(renderer) {
      const jobs: Promise<unknown>[] = [];
      rehearsal = new THREE.PMREMGenerator(rehearse(renderer, jobs));
      rehearsal.fromScene(room, ...VIEW).dispose();
      await Promise.all(jobs);
    },
    build(renderer) {
      if (built) return;
      built = true;
      const pmrem = new THREE.PMREMGenerator(renderer);
      const drawn = pmrem.fromScene(room, ...VIEW);
      pmrem.dispose();
      clean();
      target.dispose();
      target = drawn;
      scene.environment = target.texture;
    },
    dispose() {
      clean();
      target.dispose();
    },
  };
}

/**
 * A renderer that draws nothing: it builds the shaders of whatever it's asked
 * to draw, for the render target that is set now.
 */
function rehearse(
  renderer: THREE.WebGLRenderer,
  jobs: Promise<unknown>[]
): THREE.WebGLRenderer {
  const seen = new Set<unknown>();
  let target: THREE.WebGLRenderTarget | null = null;
  return Object.assign(Object.create(renderer) as THREE.WebGLRenderer, {
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) =>
      void (target = next),
    getRenderTarget: () => target,
    clear() {},
    clearDepth() {},
    render(object: THREE.Object3D, camera: THREE.Camera) {
      const what = object instanceof THREE.Mesh ? object.material : object;
      if (seen.has(what)) return;
      seen.add(what);
      jobs.push(renderer.compileAsync(object, camera));
    },
  });
}
